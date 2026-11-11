import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { isSuperAdminEmail } from '../config.js';
import { requireAuth } from '../middleware/auth.js';
import { requireAdmin } from '../middleware/admin.js';
import { User } from '../models/User.js';
import { Project } from '../models/Project.js';
import { Dependency } from '../models/Dependency.js';
import { ChangeEvent } from '../models/ChangeEvent.js';
import { Snapshot } from '../models/Snapshot.js';
import { AlertLog } from '../models/AlertLog.js';
import { Inquiry } from '../models/Inquiry.js';
import { PaymentTransaction } from '../models/PaymentTransaction.js';
import {
  SystemConfig,
  getSystemConfig,
  invalidateSystemConfigCache,
  sanitizePlanTiers
} from '../models/SystemConfig.js';
import { runDependencyScan } from '../services/scan.js';
import { dispatchEmail } from '../services/notify.js';

const adminRouter = Router();

// Apply auth + admin verification across all admin routes
adminRouter.use(requireAuth);
adminRouter.use(requireAdmin);

/** Escapes special regular expression characters to prevent ReDoS attacks. */
function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Returns global system statistics and high-level health counters */
adminRouter.get('/metrics', async (_req: Request, res: Response): Promise<void> => {
  try {
    const [
      totalUsers,
      totalProjects,
      totalDependencies,
      failingDependenciesCount,
      totalDrifts,
      totalAlertsSent,
      newInquiriesCount,
      pendingPaymentsCount,
      planBreakdown
    ] = await Promise.all([
      User.countDocuments(),
      Project.countDocuments(),
      Dependency.countDocuments(),
      Dependency.countDocuments({ lastScanStatus: 'error' }),
      ChangeEvent.countDocuments(),
      AlertLog.countDocuments({ status: 'sent' }),
      Inquiry.countDocuments({ status: 'new' }),
      PaymentTransaction.countDocuments({ status: { $in: ['pending_approval', 'pending'] } }),
      User.aggregate([{ $group: { _id: '$plan', count: { $sum: 1 } } }])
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
      healthyDependenciesCount: Math.max(0, totalDependencies - failingDependenciesCount),
      failingDependenciesCount,
      totalDrifts,
      totalAlertsSent,
      newInquiriesCount,
      pendingPaymentsCount,
      plans
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch admin metrics' });
  }
});

/** Returns paginated list of users with ReDoS-safe search and filter capabilities */
adminRouter.get('/users', async (req: Request, res: Response): Promise<void> => {
  try {
    const { search, plan, status, limit = '50', skip = '0' } = req.query;

    const query: Record<string, any> = {};

    if (search && typeof search === 'string') {
      const safeTerm = escapeRegex(search.trim().slice(0, 100));
      if (safeTerm) {
        query.$or = [
          { email: { $regex: safeTerm, $options: 'i' } },
          { name: { $regex: safeTerm, $options: 'i' } }
        ];
      }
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

    const userIds = users.map((u) => u._id);
    const userProjects = await Project.find({ userId: { $in: userIds } })
      .select('_id userId')
      .lean();

    const projectMap = new Map<string, number>();
    const projectToUserMap = new Map<string, string>();
    for (const p of userProjects) {
      const uid = p.userId.toString();
      projectMap.set(uid, (projectMap.get(uid) || 0) + 1);
      projectToUserMap.set(p._id.toString(), uid);
    }

    const allProjectIds = userProjects.map((p) => p._id);
    const depCounts = await Dependency.aggregate([
      { $match: { projectId: { $in: allProjectIds } } },
      { $group: { _id: '$projectId', count: { $sum: 1 } } }
    ]);

    const userDepMap = new Map<string, number>();
    for (const d of depCounts) {
      const uid = projectToUserMap.get(d._id.toString());
      if (uid) {
        userDepMap.set(uid, (userDepMap.get(uid) || 0) + d.count);
      }
    }

    const enhancedUsers = users.map((u) => ({
      ...u,
      role: isSuperAdminEmail(u.email) ? 'admin' : u.role || 'user',
      projectsCount: projectMap.get(u._id.toString()) || 0,
      dependenciesCount: userDepMap.get(u._id.toString()) || 0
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

const updateRoleSchema = z.object({
  role: z.enum(['user', 'admin'])
});

/** Super-Admin override: Promotes or demotes a user's administrative role */
adminRouter.patch('/users/:id/role', async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = updateRoleSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: 'Invalid role selection' });
      return;
    }

    const targetUser = await User.findById(req.params.id);
    if (!targetUser) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    if (isSuperAdminEmail(targetUser.email) && parse.data.role !== 'admin') {
      res.status(400).json({ error: 'Primary Super-Admin role cannot be revoked.' });
      return;
    }

    targetUser.role = parse.data.role;
    await targetUser.save();

    res.status(200).json({ success: true, user: targetUser });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update user role' });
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

    const targetUser = await User.findById(req.params.id);
    if (!targetUser) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (isSuperAdminEmail(targetUser.email) && parse.data.status === 'suspended') {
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

    if (isSuperAdminEmail(targetUser.email)) {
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

/** Returns full dynamic SystemConfig (Pricing, Plan Quotas, Payment Gateways, Scanner settings) */
adminRouter.get('/system-config', async (_req: Request, res: Response): Promise<void> => {
  try {
    const sys = await getSystemConfig(true);
    res.status(200).json(sys);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch system configuration' });
  }
});

/** Updates dynamic SystemConfig from Super-Admin Panel */
adminRouter.put('/system-config', async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      paymentsEnabled,
      paymentProvider,
      upiVpa,
      upiPayeeName,
      scanEnabled,
      scanTimeoutMs,
      maxConcurrentScans,
      maintenanceMode,
      maintenanceMessage,
      plans
    } = req.body;

    const updateFields: Record<string, any> = {
      updatedBy: req.user?.email || 'admin'
    };

    if (typeof paymentsEnabled === 'boolean') updateFields.paymentsEnabled = paymentsEnabled;
    if (['upi_qr', 'razorpay', 'stripe', 'manual'].includes(paymentProvider)) {
      updateFields.paymentProvider = paymentProvider;
    }
    if (typeof upiVpa === 'string') updateFields.upiVpa = upiVpa.trim();
    if (typeof upiPayeeName === 'string') updateFields.upiPayeeName = upiPayeeName.trim();
    if (typeof scanEnabled === 'boolean') updateFields.scanEnabled = scanEnabled;
    if (typeof scanTimeoutMs === 'number' && scanTimeoutMs >= 3000) {
      updateFields.scanTimeoutMs = scanTimeoutMs;
    }
    if (typeof maxConcurrentScans === 'number' && maxConcurrentScans >= 1) {
      updateFields.maxConcurrentScans = maxConcurrentScans;
    }
    if (typeof maintenanceMode === 'boolean') updateFields.maintenanceMode = maintenanceMode;
    if (typeof maintenanceMessage === 'string') {
      updateFields.maintenanceMessage = maintenanceMessage.trim();
    }
    if (Array.isArray(plans) && plans.length > 0) {
      updateFields.plans = sanitizePlanTiers(plans);
    }

    const updated = await SystemConfig.findOneAndUpdate(
      { key: 'global' },
      { $set: updateFields },
      { new: true, upsert: true }
    );

    invalidateSystemConfigCache();
    res.status(200).json({ success: true, config: updated });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update system configuration' });
  }
});

/** Lists all payment transactions and UPI UTR verification requests */
adminRouter.get('/transactions', async (req: Request, res: Response): Promise<void> => {
  try {
    const { status } = req.query;
    const query: Record<string, any> = {};
    if (status && typeof status === 'string' && status !== 'all') {
      query.status = status;
    }

    const transactions = await PaymentTransaction.find(query)
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    res.status(200).json(transactions);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch payment transactions' });
  }
});

/** Approves, rejects, or refunds a payment transaction and syncs the user's subscription plan */
adminRouter.patch('/transactions/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const { status, notes } = req.body;
    if (!['completed', 'failed', 'refunded', 'pending_approval'].includes(status)) {
      res.status(400).json({ error: 'Invalid transaction status' });
      return;
    }

    const tx = await PaymentTransaction.findById(req.params.id);
    if (!tx) {
      res.status(404).json({ error: 'Transaction not found' });
      return;
    }

    tx.status = status;
    if (typeof notes === 'string') tx.notes = notes.trim();
    await tx.save();

    const user = await User.findById(tx.userId);
    if (user) {
      if (status === 'completed') {
        user.plan = tx.plan;
        await user.save();

        dispatchEmail(
          user.email,
          `[Unbrekt] Your ${tx.plan.toUpperCase()} Subscription is Now Active!`,
          `Hello ${user.name || 'there'},\n\nYour payment (Order: ${tx.orderId}, Ref: ${tx.paymentId || 'Verified'}) has been approved.\nYour workspace has been upgraded to the ${tx.plan.toUpperCase()} plan.\n\nThank you for choosing Unbrekt!`
        ).catch(() => {});
      } else if (status === 'refunded') {
        user.plan = 'free';
        await user.save();
      }
    }

    res.status(200).json({ success: true, transaction: tx });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update transaction' });
  }
});

/** Lists all monitored dependencies across all workspaces on the platform */
adminRouter.get('/dependencies', async (req: Request, res: Response): Promise<void> => {
  try {
    const { search, status } = req.query;
    const query: Record<string, any> = {};

    if (status && typeof status === 'string' && status !== 'all') {
      query.lastScanStatus = status;
    }

    if (search && typeof search === 'string') {
      const safeTerm = escapeRegex(search.trim().slice(0, 100));
      if (safeTerm) {
        query.$or = [
          { name: { $regex: safeTerm, $options: 'i' } },
          { url: { $regex: safeTerm, $options: 'i' } }
        ];
      }
    }

    const deps = await Dependency.find(query)
      .select('-encryptedAuthToken')
      .sort({ createdAt: -1 })
      .limit(150)
      .lean();

    const projectIds = deps.map((d) => d.projectId);
    const projects = await Project.find({ _id: { $in: projectIds } })
      .select('_id name userId')
      .lean();

    const userIds = projects.map((p) => p.userId);
    const users = await User.find({ _id: { $in: userIds } })
      .select('_id email name plan')
      .lean();

    const projectMap = new Map(projects.map((p) => [p._id.toString(), p]));
    const userMap = new Map(users.map((u) => [u._id.toString(), u]));

    const enriched = deps.map((d) => {
      const proj = projectMap.get(d.projectId.toString());
      const owner = proj ? userMap.get(proj.userId.toString()) : undefined;
      return {
        ...d,
        projectName: proj?.name || 'Orphaned Project',
        userEmail: owner?.email || 'Unknown',
        userPlan: owner?.plan || 'free'
      };
    });

    res.status(200).json(enriched);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch global dependencies' });
  }
});

/** Triggers an immediate scan on any dependency from the Super-Admin panel */
adminRouter.post('/dependencies/:id/scan', async (req: Request, res: Response): Promise<void> => {
  try {
    const dep = await Dependency.findById(req.params.id);
    if (!dep) {
      res.status(404).json({ error: 'Dependency not found' });
      return;
    }

    const result = await runDependencyScan(dep._id.toString());
    res.status(200).json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Admin scan failed' });
  }
});

/** Deletes a dependency and all its snapshots/change events from the Super-Admin panel */
adminRouter.delete('/dependencies/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const dep = await Dependency.findByIdAndDelete(req.params.id);
    if (!dep) {
      res.status(404).json({ error: 'Dependency not found' });
      return;
    }

    await Promise.all([
      Snapshot.deleteMany({ dependencyId: dep._id }),
      ChangeEvent.deleteMany({ dependencyId: dep._id })
    ]);

    res.status(200).json({ success: true, message: 'Dependency and snapshots removed.' });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to delete dependency' });
  }
});

/** Returns global schema drift events and alert dispatch logs for Super-Admin monitoring */
adminRouter.get('/logs', async (_req: Request, res: Response): Promise<void> => {
  try {
    const [recentDrifts, recentAlerts] = await Promise.all([
      ChangeEvent.find()
        .sort({ createdAt: -1 })
        .limit(40)
        .populate('projectId', 'name')
        .populate('dependencyId', 'name url type')
        .lean(),
      AlertLog.find().sort({ createdAt: -1 }).limit(50).lean()
    ]);

    res.status(200).json({
      drifts: recentDrifts,
      alerts: recentAlerts
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch platform logs' });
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

/** Deletes an inquiry record */
adminRouter.delete('/inquiries/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    await Inquiry.findByIdAndDelete(req.params.id);
    res.status(200).json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to delete inquiry' });
  }
});

export default adminRouter;
