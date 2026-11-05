import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { requireAdmin } from '../middleware/admin.js';
import { User } from '../models/User.js';
import { Project } from '../models/Project.js';
import { Dependency } from '../models/Dependency.js';
import { ChangeEvent } from '../models/ChangeEvent.js';
import { Snapshot } from '../models/Snapshot.js';
import { AlertLog } from '../models/AlertLog.js';
import { Inquiry } from '../models/Inquiry.js';

const adminRouter = Router();

// Apply auth + admin verification across all admin routes
adminRouter.use(requireAuth);
adminRouter.use(requireAdmin);

/** Returns global system statistics and high-level health counters */
adminRouter.get('/metrics', async (_req: Request, res: Response): Promise<void> => {
  try {
    const [
      totalUsers,
      totalProjects,
      totalDependencies,
      totalDrifts,
      totalAlertsSent,
      newInquiriesCount,
      planBreakdown
    ] = await Promise.all([
      User.countDocuments(),
      Project.countDocuments(),
      Dependency.countDocuments(),
      ChangeEvent.countDocuments(),
      AlertLog.countDocuments({ status: 'sent' }),
      Inquiry.countDocuments({ status: 'new' }),
      User.aggregate([
        { $group: { _id: '$plan', count: { $sum: 1 } } }
      ])
    ]);

    const plans: Record<string, number> = {
      free: 0,
      developer: 0,
      team: 0,
      pro: 0,
      enterprise: 0
    };
    for (const item of planBreakdown) {
      if (item._id) plans[item._id] = item.count;
    }

    res.status(200).json({
      totalUsers,
      totalProjects,
      totalDependencies,
      totalDrifts,
      totalAlertsSent,
      newInquiriesCount,
      plans
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch admin metrics' });
  }
});

/** Returns paginated list of users with search and filter capabilities */
adminRouter.get('/users', async (req: Request, res: Response): Promise<void> => {
  try {
    const { search, plan, status, limit = '50', skip = '0' } = req.query;

    const query: Record<string, any> = {};

    if (search && typeof search === 'string') {
      const term = search.trim();
      query.$or = [
        { email: { $regex: term, $options: 'i' } },
        { name: { $regex: term, $options: 'i' } }
      ];
    }

    if (plan && typeof plan === 'string' && plan !== 'all') {
      query.plan = plan;
    }

    if (status && typeof status === 'string' && status !== 'all') {
      query.status = status;
    }

    const parsedLimit = Math.min(Math.max(parseInt(limit as string, 10) || 50, 1), 100);
    const parsedSkip = Math.max(parseInt(skip as string, 10) || 0, 0);

    const [users, total] = await Promise.all([
      User.find(query)
        .select('-passwordHash -resetTokenHash')
        .sort({ createdAt: -1 })
        .skip(parsedSkip)
        .limit(parsedLimit)
        .lean(),
      User.countDocuments(query)
    ]);

    // Enhance users with their project counts
    const userIds = users.map((u) => u._id);
    const projectCounts = await Project.aggregate([
      { $match: { userId: { $in: userIds } } },
      { $group: { _id: '$userId', count: { $sum: 1 } } }
    ]);
    const projectMap = new Map<string, number>();
    for (const p of projectCounts) {
      projectMap.set(p._id.toString(), p.count);
    }

    const enhancedUsers = users.map((u) => ({
      ...u,
      projectsCount: projectMap.get(u._id.toString()) || 0
    }));

    res.status(200).json({
      users: enhancedUsers,
      total,
      hasMore: parsedSkip + users.length < total
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch users' });
  }
});

const updatePlanSchema = z.object({
  plan: z.enum(['free', 'developer', 'team', 'pro', 'enterprise'])
});

/** Super-Admin override: Changes any user's subscription tier instantly */
adminRouter.patch('/users/:id/plan', async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = updatePlanSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: 'Invalid plan selection' });
      return;
    }

    const user = await User.findByIdAndUpdate(
      req.params.id,
      { plan: parse.data.plan },
      { new: true }
    ).select('-passwordHash');

    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    res.status(200).json({ success: true, user });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update plan' });
  }
});

const updateStatusSchema = z.object({
  status: z.enum(['active', 'suspended'])
});

/** Super-Admin override: Suspends or activates a user account */
adminRouter.patch('/users/:id/status', async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = updateStatusSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: 'Invalid status' });
      return;
    }

    // Protect superadmin account from accidental self-suspension
    const targetUser = await User.findById(req.params.id);
    if (!targetUser) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (targetUser.email.toLowerCase() === 'satyaravi612@gmail.com' && parse.data.status === 'suspended') {
      res.status(400).json({ error: 'The primary Super-Admin account cannot be suspended.' });
      return;
    }

    targetUser.status = parse.data.status;
    await targetUser.save();

    res.status(200).json({ success: true, user: targetUser });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update user status' });
  }
});

/** Super-Admin: Permanently deletes a user and purges all their workspaces */
adminRouter.delete('/users/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const targetUser = await User.findById(req.params.id);
    if (!targetUser) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    if (targetUser.email.toLowerCase() === 'satyaravi612@gmail.com') {
      res.status(400).json({ error: 'The primary Super-Admin account cannot be deleted.' });
      return;
    }

    const projects = await Project.find({ userId: targetUser._id }).select('_id');
    const projectIds = projects.map((p) => p._id);
    const dependencies = await Dependency.find({ projectId: { $in: projectIds } }).select('_id');
    const depIds = dependencies.map((d) => d._id);

    await Promise.all([
      Snapshot.deleteMany({ dependencyId: { $in: depIds } }),
      ChangeEvent.deleteMany({ projectId: { $in: projectIds } }),
      Dependency.deleteMany({ projectId: { $in: projectIds } }),
      Project.deleteMany({ userId: targetUser._id }),
      AlertLog.deleteMany({ userId: targetUser._id }),
      User.findByIdAndDelete(targetUser._id)
    ]);

    res.status(200).json({ success: true, message: 'User and all associated data purged.' });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to delete user' });
  }
});

/** Returns contact form inquiries sent from landing page */
adminRouter.get('/inquiries', async (_req: Request, res: Response): Promise<void> => {
  try {
    const inquiries = await Inquiry.find().sort({ createdAt: -1 }).limit(100).lean();
    res.status(200).json(inquiries);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch inquiries' });
  }
});

/** Updates the status of an inquiry (e.g. reviewed / resolved) */
adminRouter.patch('/inquiries/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const { status } = req.body;
    if (!['new', 'reviewed', 'resolved'].includes(status)) {
      res.status(400).json({ error: 'Invalid inquiry status' });
      return;
    }

    const inquiry = await Inquiry.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true }
    );
    if (!inquiry) {
      res.status(404).json({ error: 'Inquiry not found' });
      return;
    }

    res.status(200).json(inquiry);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update inquiry' });
  }
});

export default adminRouter;
