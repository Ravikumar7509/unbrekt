import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { Project } from '../models/Project.js';
import { Dependency } from '../models/Dependency.js';
import { Snapshot } from '../models/Snapshot.js';
import { ChangeEvent } from '../models/ChangeEvent.js';
import { requireAuth } from '../middleware/auth.js';
import { canCreateProject, canAddDependency } from '../lib/plans.js';
import { encryptToken } from '../lib/crypto.js';
import { runDependencyScan } from '../services/scan.js';
import { sendSlackTestNotification, validateSafeSlackWebhookUrl } from '../services/notify.js';
import { createGitHubPR } from '../services/github.js';

const projectsRouter = Router();

/** Per-user mutex set to prevent parallel TOCTOU quota bypass race conditions. */
const activeQuotaMutations = new Set<string>();

/** Rate limiter for heavy outbound network actions (manual scans, Slack tests, PR generation). */
const actionLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: 429,
  message: { error: 'Rate limit exceeded for manual scans/actions. Please wait a few minutes.' }
});

// Apply requireAuth to all project routes
projectsRouter.use(requireAuth);

const createProjectSchema = z.object({
  name: z.string().min(1, 'Project name is required').trim(),
  agents: z
    .array(
      z.object({
        name: z.string().min(1),
        tools: z.array(z.string())
      })
    )
    .optional()
});

const updateAgentsSchema = z.object({
  agents: z.array(
    z.object({
      name: z.string().min(1),
      tools: z.array(z.string())
    })
  )
});

const createDependencySchema = z.object({
  name: z.string().min(1, 'Dependency name is required').trim(),
  url: z.string().min(1, 'Valid endpoint URL or schema URL is required').trim(),
  type: z.enum(['mcp', 'openai', 'api']).optional().default('mcp'),
  protocolVersion: z.string().optional(),
  authToken: z.string().optional()
});

/** Returns all projects owned by the authenticated user. */
projectsRouter.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const projects = await Project.find({ userId: req.user!.id }).sort({ createdAt: -1 });
    res.status(200).json(projects);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch projects' });
  }
});

/** Creates a new project after verifying plan quota limits with TOCTOU lock. */
projectsRouter.post('/', async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  if (activeQuotaMutations.has(userId)) {
    res.status(429).json({ error: 'Another creation request is in progress. Please wait.' });
    return;
  }
  activeQuotaMutations.add(userId);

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

    res.status(201).json(project);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to create project' });
  } finally {
    activeQuotaMutations.delete(userId);
  }
});

/** Returns details for a single project owned by the user. */
projectsRouter.get('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const project = await Project.findOne({ _id: req.params.id, userId: req.user!.id });
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    res.status(200).json(project);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch project' });
  }
});

/** Updates the name of an existing project. */
projectsRouter.put('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = createProjectSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid input' });
      return;
    }

    const project = await Project.findOneAndUpdate(
      { _id: req.params.id, userId: req.user!.id },
      { name: parse.data.name },
      { new: true }
    );

    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    res.status(200).json(project);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update project' });
  }
});

/** Deletes a project along with its dependencies, snapshots, and change records. */
projectsRouter.delete('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const project = await Project.findOneAndDelete({ _id: req.params.id, userId: req.user!.id });
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const dependencies = await Dependency.find({ projectId: project._id });
    const depIds = dependencies.map((d) => d._id);

    await Snapshot.deleteMany({ dependencyId: { $in: depIds } });
    await ChangeEvent.deleteMany({ projectId: project._id });
    await Dependency.deleteMany({ projectId: project._id });

    res.status(204).send();
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to delete project' });
  }
});

/** Configures AI agent tool mapping for the project. */
projectsRouter.put('/:id/agents', async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = updateAgentsSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid agent mappings' });
      return;
    }

    const project = await Project.findOneAndUpdate(
      { _id: req.params.id, userId: req.user!.id },
      { agents: parse.data.agents },
      { new: true }
    );

    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    res.status(200).json(project);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update agents' });
  }
});

/** Returns all dependencies registered under a project. */
projectsRouter.get('/:id/dependencies', async (req: Request, res: Response): Promise<void> => {
  try {
    const project = await Project.findOne({ _id: req.params.id, userId: req.user!.id });
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const dependencies = await Dependency.find({ projectId: project._id }).select(
      '-encryptedAuthToken'
    );
    res.status(200).json(dependencies);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch dependencies' });
  }
});

/** Registers a new MCP dependency and triggers an immediate baseline snapshot scan. */
projectsRouter.post('/:id/dependencies', async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  if (activeQuotaMutations.has(userId)) {
    res.status(429).json({ error: 'Another creation request is in progress. Please wait.' });
    return;
  }
  activeQuotaMutations.add(userId);

  try {
    const project = await Project.findOne({ _id: req.params.id, userId });
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    // Count total dependencies across all projects owned by this user
    const userProjects = await Project.find({ userId }).select('_id');
    const userProjectIds = userProjects.map((p) => p._id);
    const currentCount = await Dependency.countDocuments({ projectId: { $in: userProjectIds } });

    if (!(await canAddDependency(req.user!.plan, currentCount))) {
      res.status(403).json({ error: 'Plan limit reached. Upgrade to add more dependencies.' });
      return;
    }

    const parse = createDependencySchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid input' });
      return;
    }

    const { name, url, type, protocolVersion, authToken } = parse.data;

    const dependency = await Dependency.create({
      projectId: project._id,
      name,
      url,
      type: type || 'mcp',
      protocolVersion,
      encryptedAuthToken: authToken ? encryptToken(authToken) : undefined
    });

    // Run baseline snapshot scan immediately
    const firstScan = await runDependencyScan(dependency._id.toString());

    res.status(201).json({
      id: dependency._id.toString(),
      name: dependency.name,
      url: dependency.url,
      type: dependency.type,
      protocolVersion: dependency.protocolVersion,
      firstScan: firstScan.status,
      error: firstScan.error
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to register dependency' });
  } finally {
    activeQuotaMutations.delete(userId);
  }
});

/** Deletes a single dependency and its associated snapshots. */
projectsRouter.delete(
  '/:id/dependencies/:depId',
  async (req: Request, res: Response): Promise<void> => {
    try {
      const project = await Project.findOne({ _id: req.params.id, userId: req.user!.id });
      if (!project) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }

      const dependency = await Dependency.findOneAndDelete({
        _id: req.params.depId,
        projectId: project._id
      });

      if (!dependency) {
        res.status(404).json({ error: 'Dependency not found' });
        return;
      }

      await Snapshot.deleteMany({ dependencyId: dependency._id });
      await ChangeEvent.deleteMany({ dependencyId: dependency._id });
      res.status(204).send();
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to delete dependency' });
    }
  }
);

/** Manually triggers a dependency scan to inspect changes. */
projectsRouter.post(
  '/:id/dependencies/:depId/scan',
  actionLimiter,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const project = await Project.findOne({ _id: req.params.id, userId: req.user!.id });
      if (!project) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }

      const dependency = await Dependency.findOne({
        _id: req.params.depId,
        projectId: project._id
      });

      if (!dependency) {
        res.status(404).json({ error: 'Dependency not found' });
        return;
      }

      const result = await runDependencyScan(dependency._id.toString());
      res.status(200).json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Scan failed' });
    }
  }
);

/** Returns historical change events recorded for the project. */
projectsRouter.get('/:id/changes', async (req: Request, res: Response): Promise<void> => {
  try {
    const project = await Project.findOne({ _id: req.params.id, userId: req.user!.id });
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const changes = await ChangeEvent.find({ projectId: project._id })
      .populate('dependencyId', 'name url')
      .sort({ createdAt: -1 });
    res.status(200).json(changes);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch change history' });
  }
});

/** Updates project integration settings (Slack Webhook and GitHub Repo) */
projectsRouter.patch('/:id/integrations', async (req: Request, res: Response): Promise<void> => {
  try {
    const { slackWebhookUrl, githubRepo } = req.body;
    if (slackWebhookUrl && typeof slackWebhookUrl === 'string' && slackWebhookUrl.trim()) {
      try {
        validateSafeSlackWebhookUrl(slackWebhookUrl.trim());
      } catch (urlErr: any) {
        res.status(400).json({ error: urlErr.message || 'Invalid Slack webhook URL' });
        return;
      }
    }

    const project = await Project.findOneAndUpdate(
      { _id: req.params.id, userId: req.user!.id },
      {
        ...(slackWebhookUrl !== undefined && { slackWebhookUrl: String(slackWebhookUrl).trim() }),
        ...(githubRepo !== undefined && { githubRepo: String(githubRepo).trim() })
      },
      { new: true }
    );
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    res.status(200).json(project);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update integrations' });
  }
});

/** Tests the project Slack webhook configuration */
projectsRouter.post('/:id/test-slack', actionLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const project = await Project.findOne({ _id: req.params.id, userId: req.user!.id });
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    const webhookUrl = req.body.slackWebhookUrl || project.slackWebhookUrl;
    if (!webhookUrl || typeof webhookUrl !== 'string') {
      res.status(400).json({ error: 'No Slack webhook URL configured' });
      return;
    }

    try {
      validateSafeSlackWebhookUrl(webhookUrl.trim());
    } catch (urlErr: any) {
      res.status(400).json({ error: urlErr.message || 'Invalid Slack webhook URL' });
      return;
    }

    const sent = await sendSlackTestNotification(webhookUrl.trim(), project.name);
    if (!sent) {
      res.status(400).json({ error: 'Failed to send test message to Slack webhook. Please verify the URL.' });
      return;
    }
    res.status(200).json({ success: true, message: 'Test message delivered to Slack successfully!' });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to test Slack webhook' });
  }
});

/** Creates an automated GitHub Pull Request remediation for a detected change event */
projectsRouter.post('/:id/changes/:changeId/create-pr', actionLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const project = await Project.findOne({ _id: req.params.id, userId: req.user!.id });
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    const changeEvent = await ChangeEvent.findOne({ _id: req.params.changeId, projectId: project._id });
    if (!changeEvent) {
      res.status(404).json({ error: 'Change event not found' });
      return;
    }
    const dependency = await Dependency.findById(changeEvent.dependencyId);
    if (!dependency) {
      res.status(404).json({ error: 'Associated dependency not found' });
      return;
    }
    const result = await createGitHubPR(project, dependency, changeEvent);
    res.status(200).json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to generate pull request' });
  }
});

export default projectsRouter;
