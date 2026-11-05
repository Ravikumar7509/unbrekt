import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { Project } from '../models/Project.js';
import { ChangeEvent } from '../models/ChangeEvent.js';
import { Snapshot } from '../models/Snapshot.js';

const changesRouter = Router();

changesRouter.use(requireAuth);

const updateStatusSchema = z.object({
  status: z.enum(['open', 'acknowledged', 'resolved', 'muted']),
  resolutionNote: z.string().optional()
});

/** Returns paginated change events filtered by project, risk, and status */
changesRouter.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const { projectId, risk, status, limit = '20', skip = '0' } = req.query;

    const userProjects = await Project.find({ userId }).select('_id').lean();
    const allProjectIds = userProjects.map((p) => p._id);

    const query: Record<string, any> = {
      projectId: { $in: allProjectIds }
    };

    if (projectId && typeof projectId === 'string') {
      query.projectId = projectId;
    }

    if (risk && typeof risk === 'string' && risk !== 'all') {
      query.risk = risk;
    }

    if (status && typeof status === 'string' && status !== 'all') {
      query.status = status;
    }

    const parsedLimit = Math.min(Math.max(parseInt(limit as string, 10) || 20, 1), 100);
    const parsedSkip = Math.max(parseInt(skip as string, 10) || 0, 0);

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
    res.status(500).json({ error: err.message || 'Failed to fetch changes' });
  }
});

/** Returns single change event with complete snapshot schemas for side-by-side diffing */
changesRouter.get('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const userProjects = await Project.find({ userId }).select('_id').lean();
    const allProjectIds = userProjects.map((p) => p._id.toString());

    const change = await ChangeEvent.findById(req.params.id)
      .populate('projectId', 'name githubRepo')
      .populate('dependencyId', 'name url type protocolVersion')
      .populate('fromSnapshotId')
      .populate('toSnapshotId')
      .lean();

    if (!change) {
      res.status(404).json({ error: 'Change event not found' });
      return;
    }

    const changeProjectId = change.projectId?._id
      ? change.projectId._id.toString()
      : (change.projectId as any).toString();

    if (!allProjectIds.includes(changeProjectId)) {
      res.status(403).json({ error: 'Access denied to this change record' });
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
    res.status(500).json({ error: err.message || 'Failed to fetch change details' });
  }
});

/** Updates change status (open, acknowledged, resolved, muted) */
changesRouter.patch('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const parse = updateStatusSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid status' });
      return;
    }

    const userProjects = await Project.find({ userId }).select('_id').lean();
    const allProjectIds = userProjects.map((p) => p._id);

    const change = await ChangeEvent.findOne({
      _id: req.params.id,
      projectId: { $in: allProjectIds }
    });

    if (!change) {
      res.status(404).json({ error: 'Change event not found' });
      return;
    }

    change.status = parse.data.status;
    if (parse.data.resolutionNote !== undefined) {
      change.resolutionNote = parse.data.resolutionNote;
    }

    await change.save();

    res.status(200).json(change);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update change status' });
  }
});

export default changesRouter;
