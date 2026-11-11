import { Router, type Request, type Response } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { buildAccessibleProjectFilter, safeErrorMessage } from '../lib/security.js';
import { Project } from '../models/Project.js';
import { Dependency } from '../models/Dependency.js';
import { getDynamicPlanLimits, type PlanType } from '../lib/plans.js';

const planRouter = Router();

planRouter.use(requireAuth);

/** Returns the authenticated user's active plan, limits, and current resource usage */
planRouter.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const plan = (req.user!.plan || 'free') as PlanType;
    const limits = await getDynamicPlanLimits(plan);

    const userProjects = await Project.find(buildAccessibleProjectFilter(userId)).select('_id');
    const projectIds = userProjects.map((p) => p._id);

    const [projectsCount, dependenciesCount] = await Promise.all([
      userProjects.length,
      Dependency.countDocuments({ projectId: { $in: projectIds } })
    ]);

    res.status(200).json({
      plan,
      limits,
      usage: {
        projects: projectsCount,
        dependencies: dependenciesCount
      }
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch plan metrics') });
  }
});

export default planRouter;
