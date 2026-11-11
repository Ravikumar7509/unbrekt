import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import {
  buildAccessibleProjectFilter,
  isValidObjectId,
  resolveProjectCallerRole,
  safeErrorMessage,
  verifyProjectOwnership
} from '../lib/security.js';
import { Project } from '../models/Project.js';
import { ChangeEvent } from '../models/ChangeEvent.js';
import { Snapshot } from '../models/Snapshot.js';
import { changeEventsToSarif, rowsToCsv } from '../lib/exportFormatters.js';

const changesRouter = Router();

changesRouter.use(requireAuth);

const VALID_RISKS = new Set(['critical', 'high', 'medium', 'low', 'none']);
const VALID_STATUSES = new Set(['open', 'acknowledged', 'resolved', 'muted']);
const VALID_CATEGORIES = new Set(['schema', 'security', 'mixed']);

const updateStatusSchema = z.object({
  status: z.enum(['open', 'acknowledged', 'resolved', 'muted']),
  resolutionNote: z.string().max(2000).optional()
});

async function buildChangesFilterQuery(
  rawQuery: Request['query'],
  userId: string
): Promise<{ ok: true; query: Record<string, any> } | { ok: false; status: number; error: string }> {
  const { projectId, risk, status, category } = rawQuery;
  const query: Record<string, any> = {};

  if (projectId !== undefined) {
    if (typeof projectId !== 'string') {
      return { ok: false, status: 404, error: 'Project not found.' };
    }
    const cleanProjectId = projectId.trim();
    if (cleanProjectId && cleanProjectId !== 'all') {
      const access = await verifyProjectOwnership(cleanProjectId, userId, 'viewer');
      if (!access.ok) {
        return { ok: false, status: access.status, error: access.error };
      }
      query.projectId = access.project._id;
    }
  }

  if (!query.projectId) {
    const userProjects = await Project.find(buildAccessibleProjectFilter(userId)).select('_id').lean();
    query.projectId = { $in: userProjects.map((p) => p._id) };
  }

  if (risk !== undefined) {
    if (typeof risk !== 'string') {
      return { ok: false, status: 400, error: 'Invalid risk filter parameter.' };
    }
    const cleanRisk = risk.trim().toLowerCase();
    if (cleanRisk && cleanRisk !== 'all') {
      if (!VALID_RISKS.has(cleanRisk)) {
        return { ok: false, status: 400, error: 'Invalid risk filter value.' };
      }
      query.risk = cleanRisk;
    }
  }

  if (status !== undefined) {
    if (typeof status !== 'string') {
      return { ok: false, status: 400, error: 'Invalid status filter parameter.' };
    }
    const cleanStatus = status.trim().toLowerCase();
    if (cleanStatus && cleanStatus !== 'all') {
      if (!VALID_STATUSES.has(cleanStatus)) {
        return { ok: false, status: 400, error: 'Invalid status filter value.' };
      }
      query.status = cleanStatus;
    }
  }

  if (category !== undefined) {
    if (typeof category !== 'string') {
      return { ok: false, status: 400, error: 'Invalid category filter parameter.' };
    }
    const cleanCategory = category.trim().toLowerCase();
    if (cleanCategory && cleanCategory !== 'all') {
      if (cleanCategory === 'security') {
        query.category = { $in: ['security', 'mixed'] };
      } else if (VALID_CATEGORIES.has(cleanCategory)) {
        query.category = cleanCategory;
      } else {
        return { ok: false, status: 400, error: 'Invalid category filter value.' };
      }
    }
  }

  return { ok: true, query };
}

/** Returns paginated change events strictly scoped to the authenticated user's projects */
changesRouter.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const { limit = '20', skip = '0' } = req.query;

    const filterResult = await buildChangesFilterQuery(req.query, userId);
    if (!filterResult.ok) {
      res.status(filterResult.status).json({ error: filterResult.error });
      return;
    }

    const query = filterResult.query;
    const parsedLimit = Math.min(Math.max(parseInt(String(limit), 10) || 20, 1), 100);
    const parsedSkip = Math.max(parseInt(String(skip), 10) || 0, 0);

    const [changes, total] = await Promise.all([
      ChangeEvent.find(query)
        .sort({ createdAt: -1 })
        .skip(parsedSkip)
        .limit(parsedLimit)
        .populate('projectId', 'name')
        .populate('dependencyId', 'name url type')
        .lean(),
      ChangeEvent.countDocuments(query)
    ]);

    res.status(200).json({
      changes,
      total,
      hasMore: parsedSkip + changes.length < total
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch changes') });
  }
});

/** Exports scoped change & security events as CSV, JSON, or SARIF v2.1.0 for compliance audits. */
changesRouter.get('/export', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const formatRaw = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json';
    if (!['json', 'csv', 'sarif'].includes(formatRaw)) {
      res.status(400).json({ error: 'Invalid export format. Use json, csv, or sarif.' });
      return;
    }

    const filterResult = await buildChangesFilterQuery(req.query, userId);
    if (!filterResult.ok) {
      res.status(filterResult.status).json({ error: filterResult.error });
      return;
    }

    const events = await ChangeEvent.find(filterResult.query)
      .sort({ createdAt: -1 })
      .limit(500)
      .populate('projectId', 'name')
      .populate('dependencyId', 'name url type')
      .lean();

    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (formatRaw === 'csv') {
      const rows = events.map((ev: any) => {
        const primary = Array.isArray(ev.changes) && ev.changes[0] ? ev.changes[0] : null;
        return [
          ev._id?.toString() || '',
          ev.createdAt instanceof Date ? ev.createdAt.toISOString() : ev.createdAt || '',
          ev.projectId?.name || '',
          ev.dependencyId?.name || '',
          ev.dependencyId?.type || '',
          ev.risk || '',
          ev.category || 'schema',
          ev.status || 'open',
          ev.confidence ?? '',
          Array.isArray(ev.affectedAgents) ? ev.affectedAgents.join('; ') : '',
          Array.isArray(ev.changes) ? ev.changes.length : 0,
          primary?.tool || '',
          primary?.kind || '',
          primary?.path || '',
          primary?.detail || ''
        ];
      });
      const csv = rowsToCsv(
        [
          'Event ID',
          'Detected At (UTC)',
          'Project',
          'Dependency',
          'Type',
          'Risk',
          'Category',
          'Status',
          'Confidence %',
          'Affected Agents',
          'Findings Count',
          'Primary Tool',
          'Primary Kind',
          'Primary Path',
          'Primary Detail'
        ],
        rows
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="unbrekt-changes-${stamp}.csv"`);
      res.status(200).send(csv);
      return;
    }

    if (formatRaw === 'sarif') {
      const sarif = changeEventsToSarif(events);
      res.setHeader('Content-Type', 'application/sarif+json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="unbrekt-changes-${stamp}.sarif"`);
      res.status(200).send(JSON.stringify(sarif, null, 2));
      return;
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="unbrekt-changes-${stamp}.json"`);
    res.status(200).send(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          count: events.length,
          events
        },
        null,
        2
      )
    );
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to export changes') });
  }
});

/** Returns single change event with complete snapshot schemas for side-by-side diffing */
changesRouter.get('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(404).json({ error: 'Change event not found' });
      return;
    }

    const userId = req.user!.id;
    const userProjects = await Project.find(buildAccessibleProjectFilter(userId)).select('_id').lean();
    const allProjectIds = userProjects.map((p) => p._id);

    const change = await ChangeEvent.findOne({
      _id: req.params.id,
      projectId: { $in: allProjectIds }
    })
      .populate('projectId', 'name githubRepo')
      .populate('dependencyId', 'name url type protocolVersion')
      .populate('fromSnapshotId')
      .populate('toSnapshotId')
      .lean();

    if (!change) {
      res.status(404).json({ error: 'Change event not found' });
      return;
    }

    // Fallback: If snapshot IDs were not populated or recorded historically, attempt to query snapshots
    let fromSnapshot = change.fromSnapshotId as any;
    let toSnapshot = change.toSnapshotId as any;

    if (!fromSnapshot || !toSnapshot) {
      const depSnapshots = await Snapshot.find({ dependencyId: (change.dependencyId as any)?._id || change.dependencyId })
        .sort({ createdAt: -1 })
        .limit(2)
        .lean();

      if (depSnapshots.length >= 2) {
        toSnapshot = toSnapshot || depSnapshots[0];
        fromSnapshot = fromSnapshot || depSnapshots[1];
      } else if (depSnapshots.length === 1) {
        toSnapshot = toSnapshot || depSnapshots[0];
      }
    }

    res.status(200).json({
      ...change,
      fromSnapshot,
      toSnapshot
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch change details') });
  }
});

/** Updates change status (open, acknowledged, resolved, muted) */
changesRouter.patch('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(404).json({ error: 'Change event not found' });
      return;
    }

    const userId = req.user!.id;
    const parse = updateStatusSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid status' });
      return;
    }

    const userProjects = await Project.find(buildAccessibleProjectFilter(userId))
      .select('_id userId members')
      .lean();
    const allProjectIds = userProjects.map((p) => p._id);

    const change = await ChangeEvent.findOne({
      _id: req.params.id,
      projectId: { $in: allProjectIds }
    });
    if (!change) {
      res.status(404).json({ error: 'Change event not found' });
      return;
    }

    const parentProject = userProjects.find((p) => String(p._id) === String(change.projectId));
    const callerRole = resolveProjectCallerRole(parentProject, userId) || 'owner';
    if (callerRole === 'viewer') {
      res.status(403).json({ error: 'Viewers cannot modify change event status.' });
      return;
    }

    change.status = parse.data.status;
    if (parse.data.resolutionNote !== undefined) {
      change.resolutionNote = parse.data.resolutionNote;
    }

    await change.save();

    res.status(200).json(change);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to update change status') });
  }
});

export default changesRouter;
