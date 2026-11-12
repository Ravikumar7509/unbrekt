import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { MCPTool } from '@unbrekt/core';
import { config } from '../config.js';
import { requireAuth } from '../middleware/auth.js';
import {
  buildAccessibleProjectFilter,
  hasMinimumWorkspaceRole,
  isValidObjectId,
  resolveProjectCallerRole,
  safeErrorMessage,
  verifyProjectOwnership
} from '../lib/security.js';
import { canAddDependency, canCreateProject } from '../lib/plans.js';
import { acquireQuotaLock } from '../lib/quotaLock.js';
import { Project } from '../models/Project.js';
import { Dependency } from '../models/Dependency.js';
import { User } from '../models/User.js';
import { ingestToolsSnapshot } from '../services/scan.js';

const cliRouter = Router();

const cliPushLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: 429,
  message: { error: 'CLI push rate limit exceeded. Please wait briefly before retrying.' }
});

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SAFE_JSON_SCHEMA_DOLLAR_KEYS = new Set([
  '$schema',
  '$id',
  '$ref',
  '$defs',
  '$comment',
  '$anchor',
  '$dynamicRef',
  '$dynamicAnchor',
  '$vocabulary'
]);

function sanitizeToolObject(value: unknown, depth = 0): any {
  if (depth > 12 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.slice(0, 100).map((item) => sanitizeToolObject(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value as Record<string, any>)) {
      if (UNSAFE_KEYS.has(k)) continue;
      if (k.startsWith('$') && !SAFE_JSON_SCHEMA_DOLLAR_KEYS.has(k)) continue;
      out[k] = sanitizeToolObject(v, depth + 1);
    }
    return out;
  }
  return value;
}

const pushToolSchema = z
  .object({
    name: z.string().min(1).max(160),
    description: z.string().max(16000).optional(),
    inputSchema: z.record(z.string(), z.any()).optional(),
    outputSchema: z.record(z.string(), z.any()).optional(),
    annotations: z.record(z.string(), z.any()).optional(),
    strict: z.boolean().optional()
  })
  .passthrough();

const cliPushSchema = z.object({
  project: z.string().min(1).max(120).trim().optional().default('CLI Workspace'),
  dep: z.string().min(1, 'Dependency name is required').max(120).trim(),
  url: z.string().max(2048).trim().optional(),
  transport: z.enum(['http', 'stdio']).optional().default('http'),
  type: z.enum(['mcp', 'openai', 'api']).optional().default('mcp'),
  tools: z.array(pushToolSchema).max(250, 'Maximum 250 tools supported per push')
});

cliRouter.use(requireAuth);

/**
 * Accepts normalized MCP/OpenAI/API tool schemas scanned locally by `@unbrekt/cli`
 * (including `stdio` local MCP processes) and ingests them into the user's workspace
 * without spawning commands or executing code on the SaaS backend.
 */
cliRouter.post('/push', cliPushLimiter, async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  const parse = cliPushSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid CLI push payload' });
    return;
  }

  const { project: projectIdentifier, dep: depName, url, transport, type, tools } = parse.data;
  const normalizedTools: MCPTool[] = tools.map((t) => sanitizeToolObject(t));
  const effectiveUrl =
    url && url.trim()
      ? url.trim()
      : transport === 'stdio'
      ? `stdio://${depName}`
      : `cli://${depName}`;

  let quotaLock: Awaited<ReturnType<typeof acquireQuotaLock>> | null = null;

  try {
    // Resolve project prior to locking so team pushes synchronize on the project owner's quota
    let projectDoc: any = null;
    if (isValidObjectId(projectIdentifier)) {
      const access = await verifyProjectOwnership(projectIdentifier, userId, 'editor');
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }
      projectDoc = access.project;
    } else {
      projectDoc = await Project.findOne({
        ...buildAccessibleProjectFilter(userId),
        name: projectIdentifier
      });
      if (projectDoc) {
        const role = resolveProjectCallerRole(projectDoc, userId);
        if (!role || !hasMinimumWorkspaceRole(role, 'editor')) {
          res.status(403).json({
            error: 'Insufficient workspace permissions to push CLI snapshots to this project.'
          });
          return;
        }
      }
    }

    const quotaOwnerId = String(projectDoc?.userId || userId);
    quotaLock = await acquireQuotaLock(quotaOwnerId);
    if (!quotaLock.acquired) {
      res.status(429).json({ error: 'Another CLI ingestion is already in progress. Please retry.' });
      return;
    }

    if (!projectDoc && !isValidObjectId(projectIdentifier)) {
      // Re-check inside lock before creating new workspace project
      projectDoc = await Project.findOne({
        ...buildAccessibleProjectFilter(userId),
        name: projectIdentifier
      });
      if (!projectDoc) {
        const currentProjects = await Project.countDocuments({ userId });
        if (!(await canCreateProject(req.user!.plan, currentProjects))) {
          res.status(403).json({
            error: 'Project plan limit reached. Upgrade your tier or push to an existing project.'
          });
          return;
        }
        projectDoc = await Project.create({
          name: projectIdentifier,
          userId,
          agents: []
        });
      }
    }

    // 2. Find existing Dependency in Project by name or create within owner/caller plan quota
    let depDoc = await Dependency.findOne({ projectId: projectDoc._id, name: depName });
    if (!depDoc) {
      const quotaUserId = String(projectDoc.userId || userId);
      const userProjects = await Project.find({ userId: quotaUserId }).select('_id').lean();
      const userProjectIds = userProjects.map((p) => p._id);
      const totalDeps = await Dependency.countDocuments({ projectId: { $in: userProjectIds } });

      const effectivePlan =
        quotaUserId === userId
          ? req.user!.plan
          : ((await User.findById(quotaUserId).select('plan').lean())?.plan || 'free');

      if (!(await canAddDependency(effectivePlan, totalDeps))) {
        res.status(403).json({
          error: 'Dependency plan limit reached. Upgrade your tier to monitor more dependencies.'
        });
        return;
      }

      depDoc = await Dependency.create({
        projectId: projectDoc._id,
        name: depName,
        url: effectiveUrl,
        type,
        transport,
        source: 'cli'
      });
    } else {
      depDoc.url = effectiveUrl;
      depDoc.type = type;
      depDoc.transport = transport;
      depDoc.source = 'cli';
      await depDoc.save();
    }

    // 3. Run shared snapshot hashing, recursive diffing, security guard & alerting pipeline
    const scanResult = await ingestToolsSnapshot({
      project: projectDoc,
      dependency: depDoc,
      userEmail: req.user!.email,
      newTools: normalizedTools
    });

    const changeUrl = scanResult.changeEventId
      ? `${config.APP_URL}/app/changes/${scanResult.changeEventId}`
      : undefined;

    res.status(200).json({
      success: true,
      projectId: projectDoc._id.toString(),
      projectName: projectDoc.name,
      dependencyId: depDoc._id.toString(),
      dependencyName: depDoc.name,
      transport,
      source: 'cli',
      toolsCount: normalizedTools.length,
      ...scanResult,
      ...(changeUrl ? { changeUrl } : {})
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'CLI push ingestion failed') });
  } finally {
    if (quotaLock) {
      await quotaLock.release();
    }
  }
});

export default cliRouter;
