import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { validateSafeTargetUrlAsync } from '@unbrekt/core';
import { Project } from '../models/Project.js';
import { ProjectInvite } from '../models/ProjectInvite.js';
import { Dependency } from '../models/Dependency.js';
import { McpOAuthState } from '../models/McpOAuthState.js';
import { Snapshot } from '../models/Snapshot.js';
import { ChangeEvent } from '../models/ChangeEvent.js';
import { User } from '../models/User.js';
import { config } from '../config.js';
import { requireAuth, requireInteractiveSession } from '../middleware/auth.js';
import {
  buildAccessibleProjectFilter,
  decryptWebhookUrl,
  encryptWebhookUrl,
  escapeHtml,
  hasMinimumWorkspaceRole,
  isMaskedWebhookPlaceholder,
  isValidObjectId,
  safeErrorMessage,
  sanitizeDependencyForResponse,
  sanitizeProjectForResponse,
  verifyProjectOwnership
} from '../lib/security.js';
import { canCreateProject, canAddDependency, getDynamicPlanLimits } from '../lib/plans.js';
import { acquireQuotaLock } from '../lib/quotaLock.js';
import { decryptToken, encryptToken } from '../lib/crypto.js';
import { verifyBaselineRecordSignature } from '../lib/baselineSigning.js';
import { enqueueScanJob } from '../services/queue.js';
import {
  approveDependencyBaseline,
  rollbackDependencyBaseline,
  runDependencyScan
} from '../services/scan.js';
import {
  dispatchEmail,
  sendSlackTestNotification,
  validateSafeSlackWebhookUrlAsync
} from '../services/notify.js';
import { getEffectiveRuntimeConfig } from '../services/runtimeConfig.js';
import {
  consumeGithubAppSetupNonce,
  createGitHubPR,
  discoverAgentsFromGithubRepo,
  getGithubAppInstallationToken,
  isGithubAppConfigured,
  resolveProjectGithubToken,
  signGithubAppSetupState,
  verifyGithubAppInstallationRepoAccess,
  verifyGithubAppSetupState,
  verifyGithubAppSetupToken,
  verifyGithubPatRepoPushAccess,
  validateGithubRepoSlug,
  verifyGithubWebhookSignature
} from '../services/github.js';
import {
  buildMcpOAuthAuthorizationUrl,
  discoverMcpOAuthMetadata,
  generatePkcePair
} from '../services/mcpOAuth.js';

const projectsRouter = Router();

/** Rate limiter for heavy outbound network actions (manual scans, dependency registration, Slack tests, PR generation). */
const actionLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: 429,
  message: { error: 'Rate limit exceeded for manual scans/actions. Please wait a few minutes.' }
});

/** Unauthenticated server-to-server GitHub App webhook verified strictly by raw JSON HMAC-SHA256 signature. */
projectsRouter.post('/github-webhook', async (req: Request, res: Response): Promise<void> => {
  try {
    if (!Buffer.isBuffer(req.body)) {
      res.status(400).json({ error: 'Expected raw JSON payload for GitHub webhook verification.' });
      return;
    }

    const signature =
      typeof req.headers['x-hub-signature-256'] === 'string'
        ? req.headers['x-hub-signature-256']
        : undefined;

    if (!verifyGithubWebhookSignature(req.body, signature)) {
      res.status(401).json({ error: 'Invalid or unconfigured GitHub webhook signature.' });
      return;
    }

    let payload: any = {};
    try {
      payload = JSON.parse(req.body.toString('utf8'));
    } catch {
      res.status(400).json({ error: 'Invalid JSON webhook payload.' });
      return;
    }

    const eventName =
      typeof req.headers['x-github-event'] === 'string'
        ? req.headers['x-github-event'].toLowerCase()
        : 'unknown';

    if (eventName === 'installation' && payload?.action === 'deleted' && payload?.installation?.id) {
      const instId = Number(payload.installation.id);
      if (Number.isInteger(instId) && instId > 0) {
        await Project.updateMany(
          { githubInstallationId: instId },
          { $unset: { githubInstallationId: '' }, $set: { githubAuthMode: 'pat' } }
        );
      }
    }

    res.status(200).json({ received: true, event: eventName });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to process GitHub webhook') });
  }
});

/**
 * Signed OAuth/Setup callback from GitHub App installation flow.
 * Verifies the HMAC-signed `state` JWT tying the redirect back to (projectId, userId),
 * enforces cross-tenant installation uniqueness, and binds `installation_id` safely.
 */
projectsRouter.get('/github-app/callback', async (req: Request, res: Response): Promise<void> => {
  const sendPlainError = (status: number, message: string): void => {
    res.status(status).type('text/plain; charset=utf-8').send(message);
  };

  try {
    const rawState = typeof req.query?.state === 'string' ? req.query.state.trim() : '';
    const rawInstallationId =
      typeof req.query?.installation_id === 'string' ? req.query.installation_id.trim() : '';

    if (!rawState || !/^\d+$/.test(rawInstallationId)) {
      sendPlainError(400, 'Invalid GitHub App installation callback parameters.');
      return;
    }

    const decoded = verifyGithubAppSetupState(rawState);
    if (!decoded || !isValidObjectId(decoded.projectId) || !isValidObjectId(decoded.userId)) {
      sendPlainError(400, 'Expired or invalid GitHub App installation state token.');
      return;
    }

    const installationId = Number(rawInstallationId);
    const access = await verifyProjectOwnership(decoded.projectId, decoded.userId, 'admin');
    if (!access.ok) {
      sendPlainError(access.status, access.error || 'Project access verification failed.');
      return;
    }

    const existingBinding = await Project.findOne({
      _id: { $ne: access.project._id },
      githubInstallationId: installationId
    })
      .select('_id userId')
      .lean();
    if (
      existingBinding &&
      String(existingBinding._id) !== String(access.project._id) &&
      String(existingBinding.userId) !== String(access.project.userId)
    ) {
      sendPlainError(
        409,
        'This GitHub App installation is already connected to another Unbrekt workspace.'
      );
      return;
    }

    if (!isGithubAppConfigured()) {
      sendPlainError(400, 'GitHub App credentials are not configured on this server.');
      return;
    }

    await getGithubAppInstallationToken(installationId);

    if (access.project.githubRepo) {
      const repoAllowed = await verifyGithubAppInstallationRepoAccess(
        installationId,
        access.project.githubRepo
      );
      if (repoAllowed === false) {
        sendPlainError(
          403,
          `GitHub App installation #${installationId} is not granted access to repository "${access.project.githubRepo}".`
        );
        return;
      }
    }

    const nonceFresh = await consumeGithubAppSetupNonce(decoded.nonce, decoded.userId);
    if (!nonceFresh) {
      sendPlainError(
        409,
        'This GitHub App installation state token has already been used. Please restart installation from Project Integrations.'
      );
      return;
    }

    access.project.githubInstallationId = installationId;
    access.project.githubAuthMode = 'app';
    await access.project.save();

    res.redirect(
      `${config.APP_URL}/app/projects/${encodeURIComponent(decoded.projectId)}?tab=integrations&github_app=connected`
    );
  } catch (err: any) {
    sendPlainError(500, safeErrorMessage(err, 'Failed to finalize GitHub App installation'));
  }
});

// Apply requireAuth to all remaining project routes
projectsRouter.use(requireAuth);

const createProjectSchema = z.object({
  name: z.string().min(1, 'Project name is required').max(120, 'Project name too long').trim(),
  agents: z
    .array(
      z.object({
        name: z.string().min(1).max(120),
        tools: z.array(z.string().max(120))
      })
    )
    .optional()
});

const updateAgentsSchema = z.object({
  agents: z.array(
    z.object({
      name: z.string().min(1).max(120),
      tools: z.array(z.string().max(120))
    })
  )
});

function validateCanaryArgsJson(
  raw?: string
): { ok: true; normalized: string } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true, normalized: '' };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, normalized: '' };
  try {
    const parsed = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        ok: false,
        error: 'Canary arguments JSON must be a JSON object (e.g. {"q": "health"}).'
      };
    }
    return { ok: true, normalized: trimmed };
  } catch {
    return { ok: false, error: 'Invalid JSON syntax in Canary arguments.' };
  }
}

const createDependencySchema = z.object({
  name: z.string().min(1, 'Dependency name is required').max(120, 'Dependency name too long').trim(),
  url: z
    .string()
    .min(1, 'Valid endpoint URL or schema URL is required')
    .max(2 * 1024 * 1024, 'Endpoint URL or schema payload too large')
    .trim(),
  type: z.enum(['mcp', 'openai', 'api']).optional().default('mcp'),
  protocolVersion: z.string().max(64).optional(),
  authType: z.enum(['none', 'bearer', 'oauth2']).optional(),
  authToken: z.string().max(4096).optional(),
  oauthClientId: z.string().trim().max(256).optional(),
  oauthScopes: z.union([z.array(z.string().trim().max(120)), z.string().max(500)]).optional(),
  canaryEnabled: z.boolean().optional().default(false),
  canaryTool: z.string().trim().max(120).optional(),
  canaryArgsJson: z.string().max(4096).optional()
});

const updateDependencySchema = z.object({
  canaryEnabled: z.boolean().optional(),
  canaryTool: z.string().trim().max(120).optional(),
  canaryArgsJson: z.string().max(4096).optional(),
  authToken: z.string().max(4096).optional(),
  authType: z.enum(['none', 'bearer', 'oauth2']).optional()
});

function parseScopeList(raw?: string[] | string): string[] {
  if (Array.isArray(raw)) {
    return raw.map((s) => s.trim()).filter(Boolean).slice(0, 20);
  }
  if (typeof raw === 'string') {
    return raw
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);
  }
  return [];
}

/** Returns global GitHub App configuration availability and install URL base (without private key secrets). */
projectsRouter.get('/github-app/status', (_req: Request, res: Response): void => {
  const slug = (config.GITHUB_APP_SLUG || '').trim();
  const configured = isGithubAppConfigured();
  res.status(200).json({
    configured,
    slug,
    installUrl: slug ? `https://github.com/apps/${encodeURIComponent(slug)}/installations/new` : null
  });
});

/** Generates a project-scoped GitHub App installation URL carrying a signed anti-hijack `state` JWT. */
projectsRouter.get(
  '/:id/github-app/install-url',
  requireInteractiveSession,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'admin');
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }
      const slug = (config.GITHUB_APP_SLUG || '').trim();
      const configured = isGithubAppConfigured();
      if (!configured || !slug) {
        res.status(400).json({
          error: 'GitHub App slug or credentials are not configured on this server.'
        });
        return;
      }

      const state = signGithubAppSetupState({
        projectId: access.project._id.toString(),
        userId: req.user!.id
      });
      res.status(200).json({
        installUrl: `https://github.com/apps/${encodeURIComponent(slug)}/installations/new?state=${encodeURIComponent(state)}`,
        state
      });
    } catch (err: any) {
      res.status(500).json({ error: safeErrorMessage(err, 'Failed to generate GitHub App install URL') });
    }
  }
);

/** Lists pending workspace team invitations addressed to the currently authenticated user's email. */
projectsRouter.get('/invites/pending', async (req: Request, res: Response): Promise<void> => {
  try {
    const email = req.user!.email.trim().toLowerCase();
    const invites = await ProjectInvite.find({
      email,
      status: 'pending',
      expiresAt: { $gt: new Date() }
    })
      .select('-tokenHash')
      .populate('projectId', 'name')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    res.status(200).json(invites);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch pending invitations') });
  }
});

const acceptInviteSchema = z
  .object({
    token: z.string().regex(/^[a-f0-9]{32,128}$/i).optional(),
    inviteId: z.string().optional()
  })
  .refine((v) => Boolean(v.token || v.inviteId), {
    message: 'Invitation token or inviteId is required.'
  });

/** Accepts a pending project workspace invitation using a raw invite token or invite ID. */
projectsRouter.post(
  '/invites/accept',
  requireInteractiveSession,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const parse = acceptInviteSchema.safeParse(req.body || {});
      if (!parse.success) {
        res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid invitation payload' });
        return;
      }

      const callerEmail = req.user!.email.trim().toLowerCase();
      let invite = null;

      if (parse.data.token) {
        const tokenHash = crypto
          .createHash('sha256')
          .update(parse.data.token.trim(), 'utf8')
          .digest('hex');
        invite = await ProjectInvite.findOne({
          tokenHash,
          status: 'pending',
          expiresAt: { $gt: new Date() }
        });
      } else if (parse.data.inviteId && isValidObjectId(parse.data.inviteId)) {
        invite = await ProjectInvite.findOne({
          _id: parse.data.inviteId,
          email: callerEmail,
          status: 'pending',
          expiresAt: { $gt: new Date() }
        });
      }

      if (!invite) {
        res.status(404).json({ error: 'Invitation not found, already accepted, or expired.' });
        return;
      }

      if (invite.email.toLowerCase() !== callerEmail) {
        res.status(403).json({
          error: `This invitation was issued to ${invite.email}. Sign in with that account to accept.`
        });
        return;
      }

      const project = await Project.findById(invite.projectId);
      if (!project) {
        res.status(404).json({ error: 'Associated workspace project no longer exists.' });
        return;
      }

      const userId = req.user!.id;
      const isAlreadyOwner = String(project.userId) === userId;
      if (!isAlreadyOwner) {
        const existingMembers = Array.isArray(project.members) ? project.members : [];
        const existing = existingMembers.find((m) => String(m.userId) === userId);
        if (existing) {
          existing.role = invite.role;
          existing.email = callerEmail;
        } else {
          existingMembers.push({
            userId: req.user!.id as any,
            email: callerEmail,
            role: invite.role,
            addedAt: new Date(),
            addedBy: invite.invitedByUserId
          });
          project.members = existingMembers;
        }
        await project.save();
      }

      invite.status = 'accepted';
      await invite.save();

      res.status(200).json({
        success: true,
        projectId: project._id.toString(),
        projectName: project.name,
        role: isAlreadyOwner ? 'owner' : invite.role
      });
    } catch (err: any) {
      res.status(500).json({ error: safeErrorMessage(err, 'Failed to accept team invitation') });
    }
  }
);

function parsePaginationQuery(req: Request, defaultLimit = 200) {
  const hasExplicitPagination = req.query.page !== undefined || req.query.limit !== undefined;
  const page = Math.max(1, Math.min(10_000, Math.floor(Number(req.query.page) || 1)));
  const limit = Math.max(1, Math.min(200, Math.floor(Number(req.query.limit) || defaultLimit)));
  const paginated = req.query.paginated === '1' || req.query.paginated === 'true';
  return { page, limit, skip: (page - 1) * limit, hasExplicitPagination, paginated };
}

/** Returns all projects owned by or shared with the authenticated user. */
projectsRouter.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const filter = buildAccessibleProjectFilter(req.user!.id);
    const { page, limit, skip, paginated } = parsePaginationQuery(req);
    const query = Project.find(filter).sort({ createdAt: -1 });
    if (page > 1 && typeof (query as any).skip === 'function') {
      query.skip(skip);
    }
    const projects = await query.limit(limit).lean();
    const mapped = projects.map((p) => sanitizeProjectForResponse(p, req.user!.id));
    res.setHeader('X-Page', String(page));
    res.setHeader('X-Limit', String(limit));
    if (paginated) {
      const total = await Project.countDocuments(filter);
      res.setHeader('X-Total-Count', String(total));
      res.status(200).json({
        items: mapped,
        pagination: { page, limit, total, hasMore: skip + mapped.length < total }
      });
      return;
    }
    res.status(200).json(mapped);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch projects') });
  }
});

/** Creates a new project after verifying plan quota limits with distributed TOCTOU lock. */
projectsRouter.post('/', async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  const quotaLock = await acquireQuotaLock(userId);
  if (!quotaLock.acquired) {
    res.status(429).json({ error: 'Another creation request is in progress. Please wait.' });
    return;
  }

  try {
    const parse = createProjectSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid input' });
      return;
    }

    const currentCount = await Project.countDocuments({ userId });
    if (!(await canCreateProject(req.user!.plan, currentCount))) {
      res.status(403).json({ error: 'Plan limit reached. Upgrade to add more projects.' });
      return;
    }

    const project = await Project.create({
      name: parse.data.name,
      userId,
      agents: parse.data.agents || []
    });

    res.status(201).json(sanitizeProjectForResponse(project, userId));
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to create project') });
  } finally {
    await quotaLock.release();
  }
});

/** Returns details for a single project accessible to the user. */
projectsRouter.get('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'viewer');
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }
    res.status(200).json(sanitizeProjectForResponse(access.project, req.user!.id));
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch project') });
  }
});

/** Updates the name of an existing project (requires admin or owner role). */
projectsRouter.put('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'admin');
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const parse = createProjectSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid input' });
      return;
    }

    access.project.name = parse.data.name;
    await access.project.save();

    res.status(200).json(sanitizeProjectForResponse(access.project, req.user!.id));
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to update project') });
  }
});

/** Deletes a project along with its dependencies, snapshots, invites, OAuth states, and change records (owner only). */
projectsRouter.delete('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'owner');
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const dependencies = await Dependency.find({ projectId: access.project._id }).select('_id');
    const depIds = dependencies.map((d) => d._id);

    await Promise.all([
      Snapshot.deleteMany({ dependencyId: { $in: depIds } }),
      ChangeEvent.deleteMany({ projectId: access.project._id }),
      McpOAuthState.deleteMany({ projectId: access.project._id }),
      ProjectInvite.deleteMany({ projectId: access.project._id }),
      Dependency.deleteMany({ projectId: access.project._id }),
      Project.deleteOne({ _id: access.project._id })
    ]);

    res.status(204).send();
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to delete project') });
  }
});

/** Lists team members, pending invitations, and workspace seat quota for a project. */
projectsRouter.get('/:id/members', async (req: Request, res: Response): Promise<void> => {
  try {
    const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'viewer');
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const [ownerUser, pendingInvites] = await Promise.all([
      User.findById(access.project.userId).select('_id name email plan').lean(),
      ProjectInvite.find({
        projectId: access.project._id,
        status: 'pending',
        expiresAt: { $gt: new Date() }
      })
        .select('-tokenHash')
        .sort({ createdAt: -1 })
        .lean()
    ]);

    const ownerPlan = ownerUser?.plan || 'free';
    const limits = await getDynamicPlanLimits(ownerPlan);
    const members = Array.isArray(access.project.members) ? access.project.members : [];
    const usedSeats = 1 + members.length + pendingInvites.length;

    res.status(200).json({
      callerRole: access.role,
      owner: {
        userId: access.project.userId.toString(),
        email: ownerUser?.email || 'Owner',
        name: ownerUser?.name || '',
        role: 'owner'
      },
      members: members.map((m) => ({
        userId: m.userId.toString(),
        email: m.email,
        role: m.role,
        addedAt: m.addedAt
      })),
      invites: pendingInvites,
      limits: {
        ownerPlan,
        maxMembers: limits.maxMembers,
        usedSeats
      }
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to load workspace members') });
  }
});

const inviteMemberSchema = z.object({
  email: z.string().email('Valid email address is required').trim().toLowerCase(),
  role: z.enum(['admin', 'editor', 'viewer']).optional().default('editor')
});

/** Invites a team member to collaborate on the project within the owner's seat quota. */
projectsRouter.post(
  '/:id/members/invite',
  requireInteractiveSession,
  async (req: Request, res: Response): Promise<void> => {
    let quotaLock: Awaited<ReturnType<typeof acquireQuotaLock>> | null = null;
    try {
      const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'admin');
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }

      const ownerQuotaId = access.project.userId.toString();
      quotaLock = await acquireQuotaLock(ownerQuotaId);
      if (!quotaLock.acquired) {
        res.status(429).json({ error: 'Another team invite request is in progress. Please wait.' });
        return;
      }

      const parse = inviteMemberSchema.safeParse(req.body || {});
      if (!parse.success) {
        res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid invitation input' });
        return;
      }

      const { email, role } = parse.data;
      const ownerUser = await User.findById(access.project.userId).select('email plan').lean();
      if (ownerUser?.email && ownerUser.email.trim().toLowerCase() === email) {
        res.status(400).json({ error: 'The project owner already has full owner access.' });
        return;
      }

      const currentMembers = Array.isArray(access.project.members) ? access.project.members : [];
      if (currentMembers.some((m) => m.email.toLowerCase() === email)) {
        res.status(409).json({ error: `${email} is already an active member of this project.` });
        return;
      }

      const ownerPlan = ownerUser?.plan || 'free';
      const limits = await getDynamicPlanLimits(ownerPlan);
      const pendingCount = await ProjectInvite.countDocuments({
        projectId: access.project._id,
        status: 'pending',
        email: { $ne: email },
        expiresAt: { $gt: new Date() }
      });

      const usedSeats = 1 + currentMembers.length + pendingCount;
      if (usedSeats >= limits.maxMembers) {
        res.status(403).json({
          error: `Workspace seat limit reached (${usedSeats}/${limits.maxMembers} seats for ${ownerPlan.toUpperCase()} tier). Upgrade to Team or Pro to invite collaborators.`
        });
        return;
      }

      await ProjectInvite.updateMany(
        { projectId: access.project._id, email, status: 'pending' },
        { $set: { status: 'revoked' } }
      );

      const rawToken = crypto.randomBytes(24).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');

      const invite = await ProjectInvite.create({
        projectId: access.project._id,
        invitedByUserId: req.user!.id,
        invitedByEmail: req.user!.email.toLowerCase(),
        email,
        role,
        tokenHash,
        status: 'pending',
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
      });

      const inviteUrl = `${config.APP_URL}/app/projects?invite=${encodeURIComponent(rawToken)}`;

      const runtime = await getEffectiveRuntimeConfig().catch(() => null);
      const safeProjectHtml = escapeHtml(access.project.name);
      const safeInviterHtml = escapeHtml(req.user!.email);
      const safeInviteUrlHtml = escapeHtml(inviteUrl);
      dispatchEmail(
        email,
        `[Unbrekt] Invitation to collaborate on "${access.project.name}"`,
        `Hello,\n\n${req.user!.email} invited you to join project "${access.project.name}" on Unbrekt as a ${role.toUpperCase()}.\n\nAccept invitation (valid 7 days):\n${inviteUrl}\n`,
        `<div style="font-family:monospace,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#F3F1EA;border:1px solid #DCD8CB;border-radius:12px;color:#0D0D0C;"><h2 style="margin-top:0;text-transform:uppercase;">Workspace Invitation</h2><p><strong>${safeInviterHtml}</strong> invited you to collaborate on <strong>${safeProjectHtml}</strong> with role <strong>${escapeHtml(role.toUpperCase())}</strong>.</p><p style="margin:24px 0;"><a href="${safeInviteUrlHtml}" style="background:#0D0D0C;color:#C8F031;padding:12px 20px;text-decoration:none;border-radius:8px;font-weight:bold;display:inline-block;">Accept Workspace Invite</a></p><p style="font-size:12px;color:#6B675C;">Link expires in 7 days.</p></div>`,
        runtime ? { from: runtime.emailSupportFrom, replyTo: runtime.emailReplyTo } : undefined
      ).catch(() => {});

      const plainInvite = invite.toObject() as Record<string, any>;
      delete plainInvite.tokenHash;

      res.status(201).json({
        invite: plainInvite,
        inviteUrl
      });
    } catch (err: any) {
      res.status(500).json({ error: safeErrorMessage(err, 'Failed to create team invitation') });
    } finally {
      if (quotaLock) {
        await quotaLock.release();
      }
    }
  }
);

const updateMemberRoleSchema = z.object({
  role: z.enum(['admin', 'editor', 'viewer'])
});

/** Updates an existing project team member's workspace role. */
projectsRouter.patch(
  '/:id/members/:memberId',
  requireInteractiveSession,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'admin');
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }

      if (!isValidObjectId(req.params.memberId)) {
        res.status(404).json({ error: 'Member not found' });
        return;
      }

      if (String(access.project.userId) === req.params.memberId) {
        res.status(400).json({ error: 'Project owner role cannot be modified.' });
        return;
      }

      const parse = updateMemberRoleSchema.safeParse(req.body || {});
      if (!parse.success) {
        res.status(400).json({ error: 'Invalid role selection' });
        return;
      }

      const members = Array.isArray(access.project.members) ? access.project.members : [];
      const target = members.find((m) => String(m.userId) === req.params.memberId);
      if (!target) {
        res.status(404).json({ error: 'Member not found' });
        return;
      }

      target.role = parse.data.role;
      await access.project.save();

      res.status(200).json({
        success: true,
        member: {
          userId: target.userId.toString(),
          email: target.email,
          role: target.role,
          addedAt: target.addedAt
        }
      });
    } catch (err: any) {
      res.status(500).json({ error: safeErrorMessage(err, 'Failed to update member role') });
    }
  }
);

/** Removes a team member from a project (admins/owners can remove anyone; members may leave). */
projectsRouter.delete(
  '/:id/members/:memberId',
  requireInteractiveSession,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'viewer');
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }

      if (!isValidObjectId(req.params.memberId)) {
        res.status(404).json({ error: 'Member not found' });
        return;
      }

      if (String(access.project.userId) === req.params.memberId) {
        res.status(400).json({ error: 'The project owner cannot be removed from their workspace.' });
        return;
      }

      const isSelfRemoval = req.params.memberId === req.user!.id;
      if (!isSelfRemoval && !hasMinimumWorkspaceRole(access.role, 'admin')) {
        res.status(403).json({
          error: 'Only project owners or admins can remove other workspace members.'
        });
        return;
      }

      const members = Array.isArray(access.project.members) ? access.project.members : [];
      const nextMembers = members.filter((m) => String(m.userId) !== req.params.memberId);
      if (nextMembers.length === members.length) {
        res.status(404).json({ error: 'Member not found' });
        return;
      }

      access.project.members = nextMembers;
      await access.project.save();
      res.status(200).json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: safeErrorMessage(err, 'Failed to remove team member') });
    }
  }
);

/** Revokes a pending workspace invitation. */
projectsRouter.delete(
  '/:id/invites/:inviteId',
  requireInteractiveSession,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'admin');
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }

      if (!isValidObjectId(req.params.inviteId)) {
        res.status(404).json({ error: 'Invitation not found' });
        return;
      }

      const updated = await ProjectInvite.findOneAndUpdate(
        {
          _id: req.params.inviteId,
          projectId: access.project._id,
          status: 'pending'
        },
        { $set: { status: 'revoked' } },
        { new: true }
      );
      if (!updated) {
        res.status(404).json({ error: 'Pending invitation not found' });
        return;
      }

      res.status(200).json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: safeErrorMessage(err, 'Failed to revoke invitation') });
    }
  }
);

/** Configures AI agent tool mapping for the project. */
projectsRouter.put('/:id/agents', async (req: Request, res: Response): Promise<void> => {
  try {
    const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'editor');
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const parse = updateAgentsSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid agent mappings' });
      return;
    }

    access.project.agents = parse.data.agents;
    await access.project.save();

    res.status(200).json(sanitizeProjectForResponse(access.project, req.user!.id));
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to update agents') });
  }
});

/** Returns all dependencies registered under a project without exposing secrets or OAuth tokens. */
projectsRouter.get('/:id/dependencies', async (req: Request, res: Response): Promise<void> => {
  try {
    const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'viewer');
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const filter = { projectId: access.project._id };
    const { page, limit, skip, paginated } = parsePaginationQuery(req);
    const query = Dependency.find(filter).select(
      '-encryptedAuthToken -encryptedOAuthAccessToken -encryptedOAuthRefreshToken -oauthConfig.encryptedClientSecret'
    );
    if (page > 1 && typeof (query as any).skip === 'function') {
      query.skip(skip);
    }
    const dependencies = await query.limit(limit).lean();
    const mapped = dependencies.map((d) => sanitizeDependencyForResponse(d));
    res.setHeader('X-Page', String(page));
    res.setHeader('X-Limit', String(limit));
    if (paginated) {
      const total = await Dependency.countDocuments(filter);
      res.setHeader('X-Total-Count', String(total));
      res.status(200).json({
        items: mapped,
        pagination: { page, limit, total, hasMore: skip + mapped.length < total }
      });
      return;
    }
    res.status(200).json(mapped);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch dependencies') });
  }
});

/** Registers a new MCP dependency (supporting Bearer or MCP OAuth 2.1 + PKCE) and triggers an immediate baseline snapshot scan when ready. */
projectsRouter.post('/:id/dependencies', actionLimiter, async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  let quotaLock: Awaited<ReturnType<typeof acquireQuotaLock>> | null = null;

  try {
    const access = await verifyProjectOwnership(req.params.id, userId, 'editor');
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const quotaUserId = String(access.project.userId || userId);
    quotaLock = await acquireQuotaLock(quotaUserId);
    if (!quotaLock.acquired) {
      res.status(429).json({ error: 'Another creation request is in progress. Please wait.' });
      return;
    }

    const userProjects = await Project.find({ userId: quotaUserId }).select('_id');
    const userProjectIds = userProjects.map((p) => p._id);
    const currentCount = await Dependency.countDocuments({ projectId: { $in: userProjectIds } });

    const effectivePlan =
      quotaUserId === userId
        ? req.user!.plan
        : ((await User.findById(quotaUserId).select('plan').lean())?.plan || 'free');

    if (!(await canAddDependency(effectivePlan, currentCount))) {
      res.status(403).json({ error: 'Plan limit reached. Upgrade to add more dependencies.' });
      return;
    }

    const parse = createDependencySchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid input' });
      return;
    }

    const {
      name,
      url,
      type,
      protocolVersion,
      authType,
      authToken,
      oauthClientId,
      oauthScopes,
      canaryEnabled,
      canaryTool,
      canaryArgsJson
    } = parse.data;
    const isInlineOpenAiJson =
      type === 'openai' && (url.startsWith('[') || url.startsWith('{'));
    const trimmedAuthToken = authToken?.trim() || '';
    const effectiveAuthType = authType || (trimmedAuthToken ? 'bearer' : 'none');

    if (effectiveAuthType === 'oauth2' && ((type || 'mcp') !== 'mcp' || isInlineOpenAiJson)) {
      res.status(400).json({
        error: 'MCP OAuth 2.1 + PKCE authentication is supported only on remote HTTP/SSE MCP endpoints.'
      });
      return;
    }

    if (canaryEnabled && (type || 'mcp') !== 'mcp') {
      res.status(400).json({
        error: 'Opt-in read-only canary probes are supported only on live HTTP/SSE MCP endpoints.'
      });
      return;
    }

    const argsValidation = validateCanaryArgsJson(canaryArgsJson);
    if (!argsValidation.ok) {
      res.status(400).json({ error: argsValidation.error });
      return;
    }

    if (isInlineOpenAiJson) {
      try {
        JSON.parse(url);
      } catch {
        res.status(400).json({ error: 'Invalid OpenAI JSON schema payload.' });
        return;
      }
    } else {
      try {
        await validateSafeTargetUrlAsync(url, {
          requireHttps:
            config.NODE_ENV === 'production' &&
            (Boolean(trimmedAuthToken) || effectiveAuthType === 'oauth2')
        });
      } catch (urlErr: any) {
        res.status(400).json({ error: urlErr.message || 'Invalid or unsafe endpoint URL.' });
        return;
      }
    }

    const parsedScopes = parseScopeList(oauthScopes);
    const oauthConfigPayload =
      effectiveAuthType === 'oauth2'
        ? {
            ...(oauthClientId ? { clientId: oauthClientId } : {}),
            scopes: parsedScopes
          }
        : undefined;

    const dependency = await Dependency.create({
      projectId: access.project._id,
      name,
      url,
      type: type || 'mcp',
      transport: isInlineOpenAiJson ? 'inline' : 'http',
      source: 'dashboard',
      protocolVersion,
      authType: effectiveAuthType,
      encryptedAuthToken:
        effectiveAuthType === 'bearer' && trimmedAuthToken
          ? encryptToken(trimmedAuthToken)
          : undefined,
      ...(oauthConfigPayload ? { oauthConfig: oauthConfigPayload } : {}),
      oauthStatus: 'disconnected',
      canaryEnabled: Boolean(canaryEnabled),
      ...(canaryTool ? { canaryTool } : {}),
      ...(argsValidation.normalized ? { canaryArgsJson: argsValidation.normalized } : {})
    });

    if (effectiveAuthType === 'oauth2') {
      res.status(201).json({
        ...sanitizeDependencyForResponse(dependency),
        id: dependency._id.toString(),
        firstScan: 'oauth_pending'
      });
      return;
    }

    // Run baseline snapshot scan immediately
    const firstScan = await runDependencyScan(dependency._id.toString());

    res.status(201).json({
      ...sanitizeDependencyForResponse(dependency),
      id: dependency._id.toString(),
      firstScan: firstScan.status,
      ...(firstScan.changeEventId ? { changeEventId: firstScan.changeEventId } : {}),
      ...(typeof firstScan.changesCount === 'number' ? { changesCount: firstScan.changesCount } : {}),
      error: firstScan.error
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to register dependency') });
  } finally {
    if (quotaLock) {
      await quotaLock.release();
    }
  }
});

/** Updates opt-in read-only canary settings, auth mode, or bearer auth token on an existing dependency. */
projectsRouter.patch(
  '/:id/dependencies/:depId',
  async (req: Request, res: Response): Promise<void> => {
    try {
      const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'editor');
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }

      if (!isValidObjectId(req.params.depId)) {
        res.status(404).json({ error: 'Dependency not found' });
        return;
      }

      const dependency = await Dependency.findOne({
        _id: req.params.depId,
        projectId: access.project._id
      });
      if (!dependency) {
        res.status(404).json({ error: 'Dependency not found' });
        return;
      }

      const parse = updateDependencySchema.safeParse(req.body);
      if (!parse.success) {
        res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid dependency update' });
        return;
      }

      const { canaryEnabled, canaryTool, canaryArgsJson, authToken, authType } = parse.data;
      if (
        canaryEnabled === true &&
        (dependency.type !== 'mcp' ||
          dependency.transport === 'stdio' ||
          dependency.transport === 'inline')
      ) {
        res.status(400).json({
          error:
            'Live read-only canary probes require a remote HTTP/SSE MCP endpoint (not stdio or inline JSON).'
        });
        return;
      }

      if (canaryArgsJson !== undefined) {
        const argsValidation = validateCanaryArgsJson(canaryArgsJson);
        if (!argsValidation.ok) {
          res.status(400).json({ error: argsValidation.error });
          return;
        }
        dependency.canaryArgsJson = argsValidation.normalized;
      }

      if (canaryEnabled !== undefined) {
        dependency.canaryEnabled = canaryEnabled;
      }
      if (canaryTool !== undefined) {
        dependency.canaryTool = canaryTool;
      }

      if (authType !== undefined) {
        if (authType === 'oauth2' && (dependency.type !== 'mcp' || dependency.transport !== 'http')) {
          res.status(400).json({
            error: 'MCP OAuth 2.1 + PKCE requires a remote HTTP/SSE MCP endpoint.'
          });
          return;
        }
        dependency.authType = authType;
        if (authType === 'none') {
          dependency.encryptedAuthToken = undefined;
          dependency.encryptedOAuthAccessToken = undefined;
          dependency.encryptedOAuthRefreshToken = undefined;
          dependency.oauthTokenExpiresAt = undefined;
          dependency.oauthStatus = 'disconnected';
          dependency.oauthLastError = undefined;
        } else if (authType === 'bearer') {
          dependency.encryptedOAuthAccessToken = undefined;
          dependency.encryptedOAuthRefreshToken = undefined;
          dependency.oauthTokenExpiresAt = undefined;
          dependency.oauthStatus = 'disconnected';
          dependency.oauthLastError = undefined;
        }
      }

      if (authToken !== undefined) {
        const trimmedAuth = authToken.trim();
        if (!trimmedAuth) {
          dependency.encryptedAuthToken = undefined;
          if (dependency.authType === 'bearer') {
            dependency.authType = 'none';
          }
        } else if (!isMaskedWebhookPlaceholder(trimmedAuth)) {
          dependency.encryptedAuthToken = encryptToken(trimmedAuth);
          dependency.authType = 'bearer';
        }
      }

      await dependency.save();
      res.status(200).json(sanitizeDependencyForResponse(dependency));
    } catch (err: any) {
      res.status(500).json({ error: safeErrorMessage(err, 'Failed to update dependency') });
    }
  }
);

const startMcpOAuthSchema = z.object({
  clientId: z.string().trim().max(256).optional(),
  clientSecret: z.string().trim().max(512).optional(),
  scopes: z.union([z.array(z.string().trim().max(120)), z.string().max(500)]).optional(),
  authorizationEndpoint: z.string().trim().max(2048).optional(),
  tokenEndpoint: z.string().trim().max(2048).optional()
});

/** Initiates an upstream MCP OAuth 2.1 + PKCE S256 consent redirect flow for an HTTP/SSE MCP dependency. */
projectsRouter.post(
  '/:id/dependencies/:depId/oauth/start',
  requireInteractiveSession,
  actionLimiter,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'editor');
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }

      if (!isValidObjectId(req.params.depId)) {
        res.status(404).json({ error: 'Dependency not found' });
        return;
      }

      const dependency = await Dependency.findOne({
        _id: req.params.depId,
        projectId: access.project._id
      });
      if (!dependency) {
        res.status(404).json({ error: 'Dependency not found' });
        return;
      }

      if (
        dependency.type !== 'mcp' ||
        dependency.transport !== 'http' ||
        !/^https?:\/\//i.test(dependency.url)
      ) {
        res.status(400).json({
          error: 'MCP OAuth 2.1 + PKCE is only supported on remote HTTP/SSE MCP endpoints.'
        });
        return;
      }

      const parse = startMcpOAuthSchema.safeParse(req.body || {});
      if (!parse.success) {
        res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid OAuth configuration' });
        return;
      }

      const redirectUri = `${config.API_URL.replace(/\/+$/, '')}/api/mcp-oauth/callback`;
      const requestedClientId = parse.data.clientId || dependency.oauthConfig?.clientId;
      const requestedAuthEndpoint =
        parse.data.authorizationEndpoint || dependency.oauthConfig?.authorizationEndpoint;
      const requestedTokenEndpoint =
        parse.data.tokenEndpoint || dependency.oauthConfig?.tokenEndpoint;

      let existingSecret: string | undefined;
      if (dependency.oauthConfig?.encryptedClientSecret) {
        try {
          existingSecret = decryptToken(dependency.oauthConfig.encryptedClientSecret);
        } catch {
          existingSecret = undefined;
        }
      }
      const rawInputSecret = parse.data.clientSecret?.trim();
      const effectiveClientSecret =
        rawInputSecret && !isMaskedWebhookPlaceholder(rawInputSecret)
          ? rawInputSecret
          : existingSecret;

      let meta;
      try {
        meta = await discoverMcpOAuthMetadata({
          mcpUrl: dependency.url,
          redirectUri,
          clientId: requestedClientId,
          clientSecret: effectiveClientSecret,
          authorizationEndpoint: requestedAuthEndpoint,
          tokenEndpoint: requestedTokenEndpoint
        });
      } catch (discErr: any) {
        res.status(400).json({
          error: discErr?.message || 'Could not discover upstream MCP OAuth 2.1 metadata.'
        });
        return;
      }

      const pkce = generatePkcePair();
      const rawState = crypto.randomBytes(32).toString('hex');
      const stateHash = crypto.createHash('sha256').update(rawState, 'utf8').digest('hex');

      const requestedScopes = parseScopeList(parse.data.scopes);
      const effectiveScopes =
        requestedScopes.length > 0
          ? requestedScopes
          : dependency.oauthConfig?.scopes && dependency.oauthConfig.scopes.length > 0
          ? dependency.oauthConfig.scopes
          : (meta.scopesSupported || []).slice(0, 10);

      const codeVerifierEncrypted = encryptToken(pkce.codeVerifier);
      const clientSecretEncrypted = meta.clientSecret
        ? encryptToken(meta.clientSecret)
        : dependency.oauthConfig?.encryptedClientSecret;

      await McpOAuthState.create({
        stateHash,
        projectId: access.project._id,
        dependencyId: dependency._id,
        userId: req.user!.id,
        codeVerifierEncrypted,
        issuer: meta.issuer,
        authorizationEndpoint: meta.authorizationEndpoint,
        tokenEndpoint: meta.tokenEndpoint,
        registrationEndpoint: meta.registrationEndpoint,
        clientId: meta.clientId!,
        ...(clientSecretEncrypted ? { clientSecretEncrypted } : {}),
        redirectUri,
        scopes: effectiveScopes,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000)
      });

      dependency.authType = 'oauth2';
      dependency.oauthConfig = {
        issuer: meta.issuer,
        authorizationEndpoint: meta.authorizationEndpoint,
        tokenEndpoint: meta.tokenEndpoint,
        registrationEndpoint: meta.registrationEndpoint,
        clientId: meta.clientId!,
        ...(clientSecretEncrypted ? { encryptedClientSecret: clientSecretEncrypted } : {}),
        scopes: effectiveScopes
      };
      if (!dependency.oauthStatus || dependency.oauthStatus === 'error') {
        dependency.oauthStatus = 'disconnected';
      }
      dependency.oauthLastError = undefined;
      await dependency.save();

      const authorizationUrl = buildMcpOAuthAuthorizationUrl({
        authorizationEndpoint: meta.authorizationEndpoint,
        clientId: meta.clientId!,
        redirectUri,
        state: rawState,
        codeChallenge: pkce.codeChallenge,
        scopes: effectiveScopes,
        resourceUrl: dependency.url
      });

      res.status(200).json({
        authorizationUrl,
        clientId: meta.clientId,
        scopes: effectiveScopes,
        authorizationEndpoint: meta.authorizationEndpoint,
        tokenEndpoint: meta.tokenEndpoint
      });
    } catch (err: any) {
      res.status(500).json({ error: safeErrorMessage(err, 'Failed to initiate MCP OAuth flow') });
    }
  }
);

/** Disconnects and purges stored MCP OAuth 2.1 access/refresh tokens for a dependency. */
projectsRouter.post(
  '/:id/dependencies/:depId/oauth/disconnect',
  requireInteractiveSession,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'editor');
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }

      if (!isValidObjectId(req.params.depId)) {
        res.status(404).json({ error: 'Dependency not found' });
        return;
      }

      const dependency = await Dependency.findOne({
        _id: req.params.depId,
        projectId: access.project._id
      });
      if (!dependency) {
        res.status(404).json({ error: 'Dependency not found' });
        return;
      }

      dependency.encryptedOAuthAccessToken = undefined;
      dependency.encryptedOAuthRefreshToken = undefined;
      dependency.oauthTokenExpiresAt = undefined;
      dependency.oauthStatus = 'disconnected';
      dependency.oauthLastError = undefined;
      dependency.authType = dependency.encryptedAuthToken ? 'bearer' : 'none';

      await Promise.all([
        dependency.save(),
        McpOAuthState.deleteMany({ dependencyId: dependency._id }).catch(() => {})
      ]);

      res.status(200).json(sanitizeDependencyForResponse(dependency));
    } catch (err: any) {
      res.status(500).json({ error: safeErrorMessage(err, 'Failed to disconnect MCP OAuth') });
    }
  }
);

/** Deletes a single dependency and its associated snapshots, change events, and OAuth states. */
projectsRouter.delete(
  '/:id/dependencies/:depId',
  async (req: Request, res: Response): Promise<void> => {
    try {
      const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'editor');
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }

      if (!isValidObjectId(req.params.depId)) {
        res.status(404).json({ error: 'Dependency not found' });
        return;
      }

      const dependency = await Dependency.findOneAndDelete({
        _id: req.params.depId,
        projectId: access.project._id
      });

      if (!dependency) {
        res.status(404).json({ error: 'Dependency not found' });
        return;
      }

      await Promise.all([
        Snapshot.deleteMany({ dependencyId: dependency._id }),
        ChangeEvent.deleteMany({ dependencyId: dependency._id }),
        McpOAuthState.deleteMany({ dependencyId: dependency._id }).catch(() => {})
      ]);
      res.status(204).send();
    } catch (err: any) {
      res.status(500).json({ error: safeErrorMessage(err, 'Failed to delete dependency') });
    }
  }
);

/** Manually triggers a dependency scan (synchronous by default, or durable queue when `?async=true`). */
projectsRouter.post(
  '/:id/dependencies/:depId/scan',
  actionLimiter,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'editor');
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }

      if (!isValidObjectId(req.params.depId)) {
        res.status(404).json({ error: 'Dependency not found' });
        return;
      }

      const dependency = await Dependency.findOne({
        _id: req.params.depId,
        projectId: access.project._id
      });

      if (!dependency) {
        res.status(404).json({ error: 'Dependency not found' });
        return;
      }

      const asyncMode = req.query.async === 'true' || req.body?.async === true;
      if (asyncMode) {
        const queued = await enqueueScanJob({
          dependencyId: dependency._id,
          projectId: access.project._id,
          tenantUserId: access.project.userId,
          trigger: 'manual'
        });
        res.status(202).json({ ...queued, status: queued.queued ? 'queued' : queued.reason });
        return;
      }

      const result = await runDependencyScan(dependency._id.toString());
      res.status(200).json(result);
    } catch (err: any) {
      res.status(500).json({ error: safeErrorMessage(err, 'Scan failed') });
    }
  }
);

const baselineActionSchema = z.object({
  snapshotId: z.string().regex(/^[a-fA-F0-9]{24}$/, 'Invalid snapshot ID format').optional(),
  note: z.string().max(400).optional()
});

const baselineRollbackSchema = z.object({
  snapshotId: z.string().regex(/^[a-fA-F0-9]{24}$/, 'Valid historical snapshotId is required'),
  note: z.string().max(400).optional()
});

/** Returns baseline trust status, approved snapshot integrity verification, and baseline history. */
projectsRouter.get(
  '/:id/dependencies/:depId/baseline',
  async (req: Request, res: Response): Promise<void> => {
    try {
      const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'viewer');
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }
      if (!isValidObjectId(req.params.depId)) {
        res.status(404).json({ error: 'Dependency not found' });
        return;
      }
      const dependency = await Dependency.findOne({
        _id: req.params.depId,
        projectId: access.project._id
      }).lean();
      if (!dependency) {
        res.status(404).json({ error: 'Dependency not found' });
        return;
      }

      const [approvedSnapshot, recentSnapshots] = await Promise.all([
        dependency.approvedBaselineSnapshotId
          ? Snapshot.findOne({
              _id: dependency.approvedBaselineSnapshotId,
              dependencyId: dependency._id
            })
              .select('_id hash ruleVersion integrityHash createdAt')
              .lean()
          : null,
        Snapshot.find({ dependencyId: dependency._id })
          .select('_id hash ruleVersion isApprovedBaseline commitState createdAt')
          .sort({ createdAt: -1 })
          .limit(20)
          .lean()
      ]);

      const integrityVerified = approvedSnapshot
        ? verifyBaselineRecordSignature({
            dependencyId: String(dependency._id),
            snapshotId: String(approvedSnapshot._id),
            hash: approvedSnapshot.hash,
            ruleVersion: approvedSnapshot.ruleVersion,
            signature: dependency.baselineIntegrityHash || approvedSnapshot.integrityHash
          })
        : false;

      res.status(200).json({
        dependencyId: String(dependency._id),
        baselineStatus: dependency.baselineStatus || 'unreviewed',
        approvedBaselineSnapshotId: dependency.approvedBaselineSnapshotId
          ? String(dependency.approvedBaselineSnapshotId)
          : null,
        latestSnapshotId: dependency.latestSnapshotId ? String(dependency.latestSnapshotId) : null,
        baselineApprovedBy: dependency.baselineApprovedBy || null,
        baselineApprovedAt: dependency.baselineApprovedAt || null,
        integrityVerified,
        baselineHistory: dependency.baselineHistory || [],
        recentSnapshots
      });
    } catch (err: any) {
      res.status(500).json({ error: safeErrorMessage(err, 'Failed to inspect dependency baseline') });
    }
  }
);

/** Explicitly approves a snapshot as the signed trusted contract baseline for a dependency. */
projectsRouter.post(
  '/:id/dependencies/:depId/baseline/approve',
  requireInteractiveSession,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'admin');
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }
      if (!isValidObjectId(req.params.depId)) {
        res.status(404).json({ error: 'Dependency not found' });
        return;
      }
      const parse = baselineActionSchema.safeParse(req.body || {});
      if (!parse.success) {
        res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid baseline approval payload' });
        return;
      }

      const dependency = await Dependency.findOne({
        _id: req.params.depId,
        projectId: access.project._id
      });
      if (!dependency) {
        res.status(404).json({ error: 'Dependency not found' });
        return;
      }

      const result = await approveDependencyBaseline({
        dependency,
        snapshotId: parse.data.snapshotId,
        actorEmail: req.user!.email,
        note: parse.data.note
      });

      res.status(200).json({
        success: true,
        baselineStatus: dependency.baselineStatus,
        ...result
      });
    } catch (err: any) {
      res.status(err?.status || 500).json({
        error: safeErrorMessage(err, 'Failed to approve dependency baseline')
      });
    }
  }
);

/** Rolls back the active signed trust baseline to an earlier verified historical snapshot. */
projectsRouter.post(
  '/:id/dependencies/:depId/baseline/rollback',
  requireInteractiveSession,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'admin');
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }
      if (!isValidObjectId(req.params.depId)) {
        res.status(404).json({ error: 'Dependency not found' });
        return;
      }
      const parse = baselineRollbackSchema.safeParse(req.body || {});
      if (!parse.success) {
        res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid baseline rollback payload' });
        return;
      }

      const dependency = await Dependency.findOne({
        _id: req.params.depId,
        projectId: access.project._id
      });
      if (!dependency) {
        res.status(404).json({ error: 'Dependency not found' });
        return;
      }

      const result = await rollbackDependencyBaseline({
        dependency,
        snapshotId: parse.data.snapshotId,
        actorEmail: req.user!.email,
        note: parse.data.note
      });

      res.status(200).json({
        success: true,
        baselineStatus: dependency.baselineStatus,
        ...result
      });
    } catch (err: any) {
      res.status(err?.status || 500).json({
        error: safeErrorMessage(err, 'Failed to roll back dependency baseline')
      });
    }
  }
);

/** Returns historical change events recorded for the project. */
projectsRouter.get('/:id/changes', async (req: Request, res: Response): Promise<void> => {
  try {
    const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'viewer');
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const filter = { projectId: access.project._id };
    const { page, limit, skip, paginated } = parsePaginationQuery(req);
    const query = ChangeEvent.find(filter)
      .populate('dependencyId', 'name url')
      .sort({ createdAt: -1 });
    if (page > 1 && typeof (query as any).skip === 'function') {
      query.skip(skip);
    }
    const changes = await query.limit(limit).lean();
    res.setHeader('X-Page', String(page));
    res.setHeader('X-Limit', String(limit));
    if (paginated) {
      const total = await ChangeEvent.countDocuments(filter);
      res.setHeader('X-Total-Count', String(total));
      res.status(200).json({
        items: changes,
        pagination: { page, limit, total, hasMore: skip + changes.length < total }
      });
      return;
    }
    res.status(200).json(changes);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch change history') });
  }
});

/** Updates project integration settings (Slack Webhook, GitHub Repo, and optional Project GitHub PAT). */
projectsRouter.patch('/:id/integrations', async (req: Request, res: Response): Promise<void> => {
  try {
    const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'admin');
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const { slackWebhookUrl, githubRepo, githubToken } = req.body || {};

    let nextSlackEncrypted: string | undefined;
    if (slackWebhookUrl !== undefined) {
      if (typeof slackWebhookUrl !== 'string') {
        res.status(400).json({ error: 'Invalid Slack webhook URL format.' });
        return;
      }
      const trimmedSlack = slackWebhookUrl.trim();
      if (trimmedSlack && !isMaskedWebhookPlaceholder(trimmedSlack)) {
        try {
          await validateSafeSlackWebhookUrlAsync(trimmedSlack);
        } catch (urlErr: any) {
          res.status(400).json({ error: urlErr.message || 'Invalid Slack webhook URL' });
          return;
        }
        nextSlackEncrypted = encryptWebhookUrl(trimmedSlack);
      } else if (!trimmedSlack) {
        nextSlackEncrypted = '';
      }
    }

    let validatedGithubRepo: string | undefined;
    if (githubRepo !== undefined) {
      if (typeof githubRepo !== 'string') {
        res.status(400).json({ error: 'Invalid GitHub repository format.' });
        return;
      }
      const trimmedRepo = githubRepo.trim();
      if (trimmedRepo) {
        const parsedSlug = validateGithubRepoSlug(trimmedRepo);
        if (!parsedSlug) {
          res.status(400).json({
            error: 'Invalid GitHub repository slug. Expected format: owner/repository.'
          });
          return;
        }
        validatedGithubRepo = parsedSlug.slug;
      } else {
        validatedGithubRepo = '';
      }
    }

    let nextEncryptedGithubToken: string | undefined;
    if (githubToken !== undefined) {
      if (typeof githubToken !== 'string') {
        res.status(400).json({ error: 'Invalid GitHub personal access token format.' });
        return;
      }
      const trimmedToken = githubToken.trim();
      if (!trimmedToken) {
        nextEncryptedGithubToken = '';
      } else if (!isMaskedWebhookPlaceholder(trimmedToken)) {
        if (trimmedToken.length > 512) {
          res.status(400).json({ error: 'GitHub token exceeds maximum length.' });
          return;
        }
        nextEncryptedGithubToken = encryptToken(trimmedToken);
      }
    }

    if (nextSlackEncrypted !== undefined) {
      access.project.slackWebhookUrl = nextSlackEncrypted;
    }
    if (validatedGithubRepo !== undefined) {
      if (
        validatedGithubRepo &&
        access.project.githubAuthMode === 'app' &&
        access.project.githubInstallationId &&
        isGithubAppConfigured()
      ) {
        const repoAllowed = await verifyGithubAppInstallationRepoAccess(
          access.project.githubInstallationId,
          validatedGithubRepo
        );
        if (repoAllowed === false) {
          res.status(403).json({
            error: `The connected GitHub App installation #${access.project.githubInstallationId} does not have access to "${validatedGithubRepo}". Grant access in GitHub or switch to PAT first.`
          });
          return;
        }
      }
      access.project.githubRepo = validatedGithubRepo;
    }
    if (nextEncryptedGithubToken !== undefined) {
      access.project.encryptedGithubToken = nextEncryptedGithubToken;
    }

    await access.project.save();
    res.status(200).json(sanitizeProjectForResponse(access.project, req.user!.id));
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to update integrations') });
  }
});

const connectGithubAppSchema = z.object({
  installationId: z.union([z.number().int().positive(), z.string().regex(/^\d+$/), z.null()]).optional(),
  authMode: z.enum(['app', 'pat']).optional(),
  setupToken: z.string().min(10).max(2048).optional(),
  githubToken: z.string().max(512).optional()
});

/** Binds or switches a project between verified GitHub App Installation auth and Project PAT auth. */
projectsRouter.post(
  '/:id/github-app/connect',
  requireInteractiveSession,
  actionLimiter,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'admin');
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }

      const parse = connectGithubAppSchema.safeParse(req.body || {});
      if (!parse.success) {
        res.status(400).json({
          error: parse.error.issues[0]?.message || 'Invalid GitHub App connection input'
        });
        return;
      }

      const { installationId, authMode, setupToken, githubToken: verificationPat } = parse.data;
      if (authMode === 'pat' || installationId === null) {
        access.project.githubAuthMode = 'pat';
        if (installationId === null) {
          access.project.githubInstallationId = undefined;
        }
        await access.project.save();
        res.status(200).json(sanitizeProjectForResponse(access.project, req.user!.id));
        return;
      }

      const rawId =
        installationId !== undefined ? Number(installationId) : access.project.githubInstallationId;
      if (!rawId || !Number.isInteger(rawId) || rawId <= 0) {
        res.status(400).json({
          error: 'Enter a valid numeric GitHub App Installation ID.'
        });
        return;
      }

      if (!isGithubAppConfigured()) {
        res.status(400).json({
          error:
            'GitHub App credentials (GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY) are not configured on this server yet.'
        });
        return;
      }

      // 1. Prevent cross-tenant installation hijacking across different account owners
      const existingBinding = await Project.findOne({
        _id: { $ne: access.project._id },
        githubInstallationId: rawId
      })
        .select('_id userId')
        .lean();
      if (
        existingBinding &&
        String(existingBinding._id) !== String(access.project._id) &&
        String(existingBinding.userId) !== String(access.project.userId)
      ) {
        res.status(409).json({
          error: 'This GitHub App installation is already connected to another Unbrekt workspace.'
        });
        return;
      }

      // 2. Verify installation token minting first
      try {
        await getGithubAppInstallationToken(rawId);
      } catch (instErr: any) {
        res.status(400).json({
          error:
            instErr?.message ||
            `Could not authenticate GitHub App installation #${rawId}. Verify the Installation ID and App permissions.`
        });
        return;
      }

      // 3. Enforce repo scoping when a target repository is configured
      if (access.project.githubRepo) {
        const repoAllowed = await verifyGithubAppInstallationRepoAccess(
          rawId,
          access.project.githubRepo
        );
        if (repoAllowed === false) {
          res.status(403).json({
            error: `GitHub App installation #${rawId} does not have access to "${access.project.githubRepo}".`
          });
          return;
        }
      }

      // 4. Require cryptographic or verified ownership proof when binding a new installation ID
      const alreadyBoundToThisProject = access.project.githubInstallationId === rawId;
      let ownershipVerified = alreadyBoundToThisProject;

      if (!ownershipVerified && setupToken) {
        ownershipVerified = verifyGithubAppSetupToken(setupToken, {
          projectId: access.project._id.toString(),
          userId: req.user!.id,
          installationId: rawId
        });
      }

      if (!ownershipVerified && access.project.githubRepo) {
        const patCandidate =
          (typeof verificationPat === 'string' && verificationPat.trim()) ||
          (access.project.encryptedGithubToken
            ? (() => {
                try {
                  return decryptToken(access.project.encryptedGithubToken);
                } catch {
                  return '';
                }
              })()
            : '');

        if (patCandidate) {
          const [hasRepoWrite, repoMatchesInstallation] = await Promise.all([
            verifyGithubPatRepoPushAccess(patCandidate, access.project.githubRepo),
            verifyGithubAppInstallationRepoAccess(rawId, access.project.githubRepo)
          ]);
          if (hasRepoWrite && repoMatchesInstallation === true) {
            ownershipVerified = true;
          }
        }
      }

      if (!ownershipVerified) {
        res.status(403).json({
          error:
            'Could not verify ownership of this GitHub App installation. Use the 1-click "Install GitHub App" flow (verified callback), or configure a Project PAT with write access to the target repo first.'
        });
        return;
      }

      access.project.githubInstallationId = rawId;
      access.project.githubAuthMode = 'app';
      await access.project.save();

      res.status(200).json(sanitizeProjectForResponse(access.project, req.user!.id));
    } catch (err: any) {
      res.status(500).json({ error: safeErrorMessage(err, 'Failed to connect GitHub App') });
    }
  }
);

/** Opt-in read-only scanner that inspects a GitHub repository's MCP configs and agent source code for Agent -> Tool mappings. */
projectsRouter.post(
  '/:id/discover-agents',
  actionLimiter,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'editor');
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }

      const rawRepoInput = req.body?.githubRepo;
      if (rawRepoInput !== undefined && (typeof rawRepoInput !== 'string' || rawRepoInput.length > 200)) {
        res.status(400).json({ error: 'Invalid GitHub repository format.' });
        return;
      }
      const rawRepo =
        typeof rawRepoInput === 'string' && rawRepoInput.trim()
          ? rawRepoInput.trim()
          : access.project.githubRepo || '';

      const parsedSlug = validateGithubRepoSlug(rawRepo);
      if (!parsedSlug) {
        res.status(400).json({
          error:
            'Configure a valid GitHub repository (owner/repository) in Integrations or enter one to scan.'
        });
        return;
      }

      const rawTokenInput = req.body?.githubToken;
      if (rawTokenInput !== undefined && (typeof rawTokenInput !== 'string' || rawTokenInput.length > 512)) {
        res.status(400).json({ error: 'Invalid GitHub token format.' });
        return;
      }
      const explicitToken =
        typeof rawTokenInput === 'string' && rawTokenInput.trim()
          ? rawTokenInput.trim()
          : undefined;

      if (
        !explicitToken &&
        access.project.githubAuthMode === 'app' &&
        access.project.githubInstallationId &&
        isGithubAppConfigured()
      ) {
        const repoAllowed = await verifyGithubAppInstallationRepoAccess(
          access.project.githubInstallationId,
          parsedSlug.slug
        );
        if (repoAllowed === false) {
          res.status(403).json({
            error: `Connected GitHub App installation is not authorized to access "${parsedSlug.slug}".`
          });
          return;
        }
      }

      const tokenToUse = await resolveProjectGithubToken(access.project, explicitToken);

      const deps = await Dependency.find({ projectId: access.project._id }).select('_id').lean();
      const latestSnapshots = await Promise.all(
        deps.map((d) =>
          Snapshot.findOne({ dependencyId: d._id }).sort({ createdAt: -1 }).select('tools').lean()
        )
      );

      const knownToolsSet = new Set<string>();
      for (const snap of latestSnapshots) {
        for (const tool of snap?.tools || []) {
          if (tool?.name) knownToolsSet.add(tool.name);
        }
      }
      if (Array.isArray(req.body?.knownTools)) {
        for (const t of req.body.knownTools.slice(0, 100)) {
          if (typeof t === 'string') {
            const trimmed = t.trim().slice(0, 160);
            if (trimmed) knownToolsSet.add(trimmed);
          }
        }
      }

      const result = await discoverAgentsFromGithubRepo(
        parsedSlug.slug,
        Array.from(knownToolsSet),
        tokenToUse
      );

      res.status(200).json({
        repo: result.repo,
        defaultBranch: result.defaultBranch,
        scannedFiles: result.scannedFiles,
        discoveredAgents: result.discoveredAgents,
        rateLimited: Boolean(result.rateLimited),
        authRequired: Boolean(result.authRequired),
        warning: result.warning
      });
    } catch (err: any) {
      res.status(500).json({ error: safeErrorMessage(err, 'Failed to discover agents from GitHub') });
    }
  }
);

/** Tests the project Slack webhook configuration. */
projectsRouter.post('/:id/test-slack', actionLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'admin');
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const rawCandidate =
      typeof req.body?.slackWebhookUrl === 'string' ? req.body.slackWebhookUrl.trim() : '';
    const webhookUrl =
      rawCandidate && !isMaskedWebhookPlaceholder(rawCandidate)
        ? rawCandidate
        : decryptWebhookUrl(access.project.slackWebhookUrl);

    if (!webhookUrl) {
      res.status(400).json({ error: 'No Slack webhook URL configured' });
      return;
    }

    try {
      await validateSafeSlackWebhookUrlAsync(webhookUrl);
    } catch (urlErr: any) {
      res.status(400).json({ error: urlErr.message || 'Invalid Slack webhook URL' });
      return;
    }

    const sent = await sendSlackTestNotification(webhookUrl, access.project.name);
    if (!sent) {
      res.status(400).json({ error: 'Failed to send test message to Slack webhook. Please verify the URL.' });
      return;
    }
    res.status(200).json({ success: true, message: 'Test message delivered to Slack successfully!' });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to test Slack webhook') });
  }
});

/** Creates an automated GitHub Pull Request remediation for a detected change event. */
projectsRouter.post('/:id/changes/:changeId/create-pr', actionLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const access = await verifyProjectOwnership(req.params.id, req.user!.id, 'editor');
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    if (!isValidObjectId(req.params.changeId)) {
      res.status(404).json({ error: 'Change event not found' });
      return;
    }

    const changeEvent = await ChangeEvent.findOne({
      _id: req.params.changeId,
      projectId: access.project._id
    });
    if (!changeEvent) {
      res.status(404).json({ error: 'Change event not found' });
      return;
    }
    const dependency = await Dependency.findById(changeEvent.dependencyId);
    if (!dependency) {
      res.status(404).json({ error: 'Associated dependency not found' });
      return;
    }

    const [fromSnapshot, toSnapshot] = await Promise.all([
      changeEvent.fromSnapshotId ? Snapshot.findById(changeEvent.fromSnapshotId).lean() : null,
      changeEvent.toSnapshotId ? Snapshot.findById(changeEvent.toSnapshotId).lean() : null
    ]);

    if (
      access.project.githubRepo &&
      access.project.githubAuthMode === 'app' &&
      access.project.githubInstallationId &&
      isGithubAppConfigured()
    ) {
      const repoAllowed = await verifyGithubAppInstallationRepoAccess(
        access.project.githubInstallationId,
        access.project.githubRepo
      );
      if (repoAllowed === false) {
        res.status(403).json({
          error: `Connected GitHub App installation is not authorized to open PRs on "${access.project.githubRepo}".`
        });
        return;
      }
    }

    const effectiveGithubToken = await resolveProjectGithubToken(access.project);

    const result = await createGitHubPR(access.project, dependency, changeEvent, {
      githubToken: effectiveGithubToken,
      fromTools: fromSnapshot?.tools || [],
      toTools: toSnapshot?.tools || []
    });
    res.status(200).json(result);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to generate pull request') });
  }
});

export default projectsRouter;
