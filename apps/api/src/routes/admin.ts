import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { isSuperAdminEmail, normalizeJwtDuration } from '../config.js';
import { requireAuth, requireInteractiveSession } from '../middleware/auth.js';
import { requireAdmin } from '../middleware/admin.js';
import { User } from '../models/User.js';
import { ApiKey } from '../models/ApiKey.js';
import { Project } from '../models/Project.js';
import { ProjectInvite } from '../models/ProjectInvite.js';
import { McpOAuthState } from '../models/McpOAuthState.js';
import { Dependency } from '../models/Dependency.js';
import { ChangeEvent } from '../models/ChangeEvent.js';
import { Snapshot } from '../models/Snapshot.js';
import { AlertSetting } from '../models/AlertSetting.js';
import { AlertLog } from '../models/AlertLog.js';
import { Inquiry } from '../models/Inquiry.js';
import { OAuthCode } from '../models/OAuthCode.js';
import { PaymentTransaction } from '../models/PaymentTransaction.js';
import { AdminAuditLog } from '../models/AdminAuditLog.js';
import { rowsToCsv } from '../lib/exportFormatters.js';
import {
  SystemConfig,
  getPlanRank,
  invalidateSystemConfigCache,
  sanitizePlanTiers
} from '../models/SystemConfig.js';
import { encryptToken } from '../lib/crypto.js';
import {
  isMaskedWebhookPlaceholder,
  isValidObjectId,
  maskAlertRecipient,
  safeErrorMessage
} from '../lib/security.js';
import { ScanJob } from '../models/ScanJob.js';
import { AlertOutbox } from '../models/AlertOutbox.js';
import { getQueueOverviewStats } from '../services/queue.js';
import { runDependencyScan } from '../services/scan.js';
import { dispatchEmail, dispatchEmailDetailed } from '../services/notify.js';
import { extractClientIp } from '../services/turnstile.js';
import {
  getEffectiveRuntimeConfig,
  getSanitizedAdminConfig
} from '../services/runtimeConfig.js';
import {
  BillingError,
  GatewayError,
  activatePaidTransaction,
  issueGatewayRefund,
  reconcilePendingTransactions,
  recomputeUserFallbackPlan
} from '../services/billingService.js';

const adminRouter = Router();
const inFlightAdminRefunds = new Set<string>();

const ALLOWED_USER_PLAN_FILTERS = new Set(['all', 'free', 'developer', 'team', 'pro', 'enterprise']);
const ALLOWED_USER_STATUS_FILTERS = new Set(['all', 'active', 'suspended']);
const ALLOWED_TX_STATUS_FILTERS = new Set(['all', 'pending', 'pending_approval', 'completed', 'failed', 'refunded']);
const ALLOWED_DEP_STATUS_FILTERS = new Set(['all', 'first_snapshot', 'unchanged', 'changed', 'error']);

function isOptionalQueryString(val: unknown): val is string | undefined {
  return val === undefined || typeof val === 'string';
}

const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 180,
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: 429,
  message: { error: 'Too many admin requests. Please slow down briefly.' }
});

// Apply auth + interactive session enforcement + admin verification + rate limiting across all admin routes
adminRouter.use(requireAuth);
adminRouter.use(requireInteractiveSession);
adminRouter.use(requireAdmin);
adminRouter.use(adminLimiter);

/** Records sensitive Super-Admin actions asynchronously without blocking primary workflows. */
async function recordAdminAudit(
  req: Request,
  action: string,
  targetType: string,
  targetId?: string,
  details?: Record<string, any>
): Promise<void> {
  try {
    await AdminAuditLog.create({
      adminId: req.user?.id || 'unknown',
      adminEmail: req.user?.email || 'unknown',
      action,
      targetType,
      ...(targetId ? { targetId } : {}),
      ...(details ? { details: JSON.stringify(details) } : {}),
      ip: extractClientIp(req)
    });
  } catch {
    // Non-blocking audit persistence
  }
}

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
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch admin metrics') });
  }
});

/** Returns paginated list of users with ReDoS-safe search and filter capabilities */
adminRouter.get('/users', async (req: Request, res: Response): Promise<void> => {
  try {
    const { search, plan, status, limit = '50', skip = '0' } = req.query;

    if (
      !isOptionalQueryString(search) ||
      !isOptionalQueryString(plan) ||
      !isOptionalQueryString(status) ||
      !isOptionalQueryString(limit) ||
      !isOptionalQueryString(skip)
    ) {
      res.status(400).json({ error: 'Invalid query parameter format' });
      return;
    }

    if (plan !== undefined && !ALLOWED_USER_PLAN_FILTERS.has(plan)) {
      res.status(400).json({ error: 'Invalid plan filter' });
      return;
    }

    if (status !== undefined && !ALLOWED_USER_STATUS_FILTERS.has(status)) {
      res.status(400).json({ error: 'Invalid status filter' });
      return;
    }

    const query: Record<string, any> = {};

    if (search) {
      const safeTerm = escapeRegex(search.trim().slice(0, 100));
      if (safeTerm) {
        query.$or = [
          { email: { $regex: safeTerm, $options: 'i' } },
          { name: { $regex: safeTerm, $options: 'i' } }
        ];
      }
    }

    if (plan && plan !== 'all') {
      query.plan = plan;
    }

    if (status && status !== 'all') {
      query.status = status;
    }

    const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100);
    const parsedSkip = Math.max(parseInt(skip, 10) || 0, 0);

    const [users, total] = await Promise.all([
      User.find(query)
        .select(
          '-passwordHash -resetTokenHash -encryptedTwoFactorSecret -encryptedPendingTwoFactorSecret -twoFactorBackupCodeHashes'
        )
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
      isPrimaryAdmin: isSuperAdminEmail(u.email),
      projectsCount: projectMap.get(u._id.toString()) || 0,
      dependenciesCount: userDepMap.get(u._id.toString()) || 0
    }));

    res.status(200).json({
      users: enhancedUsers,
      total,
      hasMore: parsedSkip + users.length < total
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch users') });
  }
});

const updatePlanSchema = z.object({
  plan: z.enum(['free', 'developer', 'team', 'pro', 'enterprise'])
});

/** Super-Admin override: Changes any user's subscription tier instantly */
adminRouter.patch('/users/:id/plan', async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ error: 'Invalid user ID format' });
      return;
    }

    const parse = updatePlanSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: 'Invalid plan selection' });
      return;
    }

    const user = await User.findByIdAndUpdate(
      req.params.id,
      { plan: parse.data.plan },
      { new: true }
    ).select(
      '-passwordHash -resetTokenHash -encryptedTwoFactorSecret -encryptedPendingTwoFactorSecret -twoFactorBackupCodeHashes'
    );

    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    await recordAdminAudit(req, 'user.plan.update', 'user', user._id.toString(), {
      email: user.email,
      plan: parse.data.plan
    });

    res.status(200).json({ success: true, user });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to update plan') });
  }
});

const updateRoleSchema = z.object({
  role: z.enum(['user', 'admin'])
});

/** Super-Admin override: Promotes or demotes a user's administrative role */
adminRouter.patch('/users/:id/role', async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ error: 'Invalid user ID format' });
      return;
    }

    const parse = updateRoleSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: 'Invalid role selection' });
      return;
    }

    const targetUser = await User.findById(req.params.id).select(
      '-passwordHash -resetTokenHash -encryptedTwoFactorSecret -encryptedPendingTwoFactorSecret -twoFactorBackupCodeHashes'
    );
    if (!targetUser) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    if (isSuperAdminEmail(targetUser.email) && parse.data.role !== 'admin') {
      res.status(400).json({ error: 'Primary Super-Admin role cannot be revoked.' });
      return;
    }

    const prevRole = targetUser.role;
    targetUser.role = parse.data.role;
    if (prevRole === 'admin' && parse.data.role === 'user') {
      targetUser.tokenVersion = (targetUser.tokenVersion || 0) + 1;
    }
    await targetUser.save();

    await recordAdminAudit(req, 'user.role.update', 'user', targetUser._id.toString(), {
      email: targetUser.email,
      fromRole: prevRole,
      toRole: parse.data.role
    });

    res.status(200).json({ success: true, user: targetUser });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to update user role') });
  }
});

const updateStatusSchema = z.object({
  status: z.enum(['active', 'suspended'])
});

/** Super-Admin override: Suspends or activates a user account */
adminRouter.patch('/users/:id/status', async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ error: 'Invalid user ID format' });
      return;
    }

    const parse = updateStatusSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: 'Invalid status' });
      return;
    }

    const targetUser = await User.findById(req.params.id).select(
      '-passwordHash -resetTokenHash -encryptedTwoFactorSecret -encryptedPendingTwoFactorSecret -twoFactorBackupCodeHashes'
    );
    if (!targetUser) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (isSuperAdminEmail(targetUser.email) && parse.data.status === 'suspended') {
      res.status(400).json({ error: 'The primary Super-Admin account cannot be suspended.' });
      return;
    }

    targetUser.status = parse.data.status;
    if (parse.data.status === 'suspended') {
      targetUser.tokenVersion = (targetUser.tokenVersion || 0) + 1;
    }
    await targetUser.save();

    await recordAdminAudit(req, 'user.status.update', 'user', targetUser._id.toString(), {
      email: targetUser.email,
      status: parse.data.status
    });

    res.status(200).json({ success: true, user: targetUser });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to update user status') });
  }
});

/** Super-Admin: Permanently deletes a user and purges all their workspaces */
adminRouter.delete('/users/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ error: 'Invalid user ID format' });
      return;
    }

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
      ProjectInvite.deleteMany({
        $or: [{ projectId: { $in: projectIds } }, { invitedByUserId: targetUser._id }, { email: targetUser.email }]
      }),
      McpOAuthState.deleteMany({
        $or: [{ projectId: { $in: projectIds } }, { userId: targetUser._id }]
      }),
      Project.updateMany(
        { 'members.userId': targetUser._id },
        { $pull: { members: { userId: targetUser._id } } }
      ),
      Project.deleteMany({ userId: targetUser._id }),
      AlertSetting.deleteMany({ userId: targetUser._id }),
      AlertLog.deleteMany({ userId: targetUser._id }),
      PaymentTransaction.deleteMany({ userId: targetUser._id }),
      OAuthCode.deleteMany({ userId: targetUser._id }),
      ApiKey.deleteMany({ userId: targetUser._id }),
      User.findByIdAndDelete(targetUser._id)
    ]);

    await recordAdminAudit(req, 'user.delete', 'user', targetUser._id.toString(), {
      email: targetUser.email
    });

    res.status(200).json({ success: true, message: 'User and all associated data purged.' });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to delete user') });
  }
});

/** Returns sanitized SystemConfig (Operational switches, .env readiness status, warnings, pricing & quotas) */
adminRouter.get('/system-config', async (_req: Request, res: Response): Promise<void> => {
  try {
    const sanitized = await getSanitizedAdminConfig(true);
    res.status(200).json(sanitized);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch system configuration') });
  }
});

const OVERRIDE_CLEARABLE_KEYS = new Set([
  'turnstileSiteKey',
  'turnstileSecretKey',
  'turnstileSecondarySecretKey',
  'upiVpa',
  'upiPayeeName',
  'razorpayKeyId',
  'razorpayKeySecret',
  'razorpayWebhookSecret',
  'stripePublishableKey',
  'stripeSecretKey',
  'stripeWebhookSecret',
  'resendApiKey',
  'smtpUser',
  'smtpPass',
  'emailFrom',
  'emailReplyTo',
  'googleClientId',
  'googleClientSecret',
  'githubClientId',
  'githubClientSecret',
  'supportEmail',
  'appTagline'
]);

const CLEAR_TO_DB_FIELD: Record<string, string> = {
  turnstileSiteKey: 'turnstileSiteKey',
  turnstileSecretKey: 'encryptedTurnstileSecretKey',
  turnstileSecondarySecretKey: 'encryptedTurnstileSecondarySecretKey',
  upiVpa: 'upiVpa',
  upiPayeeName: 'upiPayeeName',
  razorpayKeyId: 'razorpayKeyId',
  razorpayKeySecret: 'encryptedRazorpayKeySecret',
  razorpayWebhookSecret: 'encryptedRazorpayWebhookSecret',
  stripePublishableKey: 'stripePublishableKey',
  stripeSecretKey: 'encryptedStripeSecretKey',
  stripeWebhookSecret: 'encryptedStripeWebhookSecret',
  resendApiKey: 'encryptedResendApiKey',
  smtpUser: 'smtpUser',
  smtpPass: 'encryptedSmtpPass',
  emailFrom: 'emailFrom',
  emailReplyTo: 'emailReplyTo',
  googleClientId: 'googleClientId',
  googleClientSecret: 'encryptedGoogleClientSecret',
  githubClientId: 'githubClientId',
  githubClientSecret: 'encryptedGithubClientSecret',
  supportEmail: 'supportEmail',
  appTagline: 'appTagline'
};

function buildResetScopeFields(
  scope: 'all' | 'turnstile' | 'payments' | 'trial' | 'email' | 'auth' | 'scanner'
): Record<string, any> {
  const fields: Record<string, any> = {};
  if (scope === 'turnstile' || scope === 'all') {
    fields.turnstileEnabled = null;
    fields.turnstileSiteKey = '';
    fields.encryptedTurnstileSecretKey = '';
    fields.encryptedTurnstileSecondarySecretKey = '';
  }
  if (scope === 'payments' || scope === 'all') {
    fields.paymentsEnabled = null;
    fields.paymentProvider = null;
    fields.upiVpa = '';
    fields.upiPayeeName = '';
    fields.razorpayKeyId = '';
    fields.encryptedRazorpayKeySecret = '';
    fields.encryptedRazorpayWebhookSecret = '';
    fields.stripePublishableKey = '';
    fields.encryptedStripeSecretKey = '';
    fields.encryptedStripeWebhookSecret = '';
  }
  if (scope === 'trial' || scope === 'payments' || scope === 'all') {
    fields.trialEnabled = null;
    fields.trialDays = 7;
    fields.trialEligiblePlans = ['developer', 'team', 'pro'];
  }
  if (scope === 'email' || scope === 'all') {
    fields.emailProvider = null;
    fields.encryptedResendApiKey = '';
    fields.smtpUser = '';
    fields.encryptedSmtpPass = '';
    fields.emailFrom = '';
    fields.emailNoreplyFrom = '';
    fields.emailSupportFrom = '';
    fields.emailReplyTo = '';
  }
  if (scope === 'auth' || scope === 'all') {
    fields.enablePublicSignup = null;
    fields.enableGoogleAuth = null;
    fields.enableGithubAuth = null;
    fields.googleClientId = '';
    fields.encryptedGoogleClientSecret = '';
    fields.githubClientId = '';
    fields.encryptedGithubClientSecret = '';
    fields.supportEmail = '';
    fields.appTagline = '';
    fields.jwtExpiresIn = '';
    fields.adminJwtExpiresIn = '';
  }
  if (scope === 'scanner' || scope === 'all') {
    fields.scanEnabled = null;
  }
  return fields;
}

const credentialsOverrideSchema = z
  .object({
    turnstileSiteKey: z.string().max(256).optional(),
    turnstileSecretKey: z.string().max(512).optional(),
    turnstileSecondarySecretKey: z.string().max(512).optional(),
    upiVpa: z.string().max(200).optional(),
    upiPayeeName: z.string().max(120).optional(),
    razorpayKeyId: z.string().max(200).optional(),
    razorpayKeySecret: z.string().max(512).optional(),
    razorpayWebhookSecret: z.string().max(512).optional(),
    stripePublishableKey: z.string().max(300).optional(),
    stripeSecretKey: z.string().max(512).optional(),
    stripeWebhookSecret: z.string().max(512).optional(),
    resendApiKey: z.string().max(512).optional(),
    smtpUser: z.string().max(200).optional(),
    smtpPass: z.string().max(512).optional(),
    emailFrom: z.string().max(200).optional(),
    emailReplyTo: z.string().max(200).optional(),
    googleClientId: z.string().max(300).optional(),
    googleClientSecret: z.string().max(512).optional(),
    githubClientId: z.string().max(300).optional(),
    githubClientSecret: z.string().max(512).optional(),
    supportEmail: z.string().max(200).optional(),
    appTagline: z.string().max(200).optional()
  })
  .optional();

/** Updates Admin overrides & encrypted credential overrides with automatic .env fallback. */
const updateSystemConfigSchema = z.object({
  paymentsAdminEnabled: z.boolean().nullable().optional(),
  paymentsEnabled: z.boolean().nullable().optional(),
  paymentProvider: z.enum(['upi_qr', 'razorpay', 'stripe', 'manual']).nullable().optional(),
  trialAdminEnabled: z.boolean().nullable().optional(),
  trialEnabled: z.boolean().nullable().optional(),
  trialDays: z.number().finite().min(1).max(30).optional(),
  trialEligiblePlans: z.array(z.enum(['developer', 'team', 'pro'])).optional(),
  turnstileAdminEnabled: z.boolean().nullable().optional(),
  turnstileEnabled: z.boolean().nullable().optional(),
  emailProvider: z.enum(['auto', 'resend_only', 'smtp_only', 'disabled']).nullable().optional(),
  enablePublicSignupAdmin: z.boolean().nullable().optional(),
  enablePublicSignup: z.boolean().nullable().optional(),
  enableGoogleAuthAdmin: z.boolean().nullable().optional(),
  enableGoogleAuth: z.boolean().nullable().optional(),
  enableGithubAuthAdmin: z.boolean().nullable().optional(),
  enableGithubAuth: z.boolean().nullable().optional(),
  jwtExpiresIn: z.string().max(32).optional(),
  adminJwtExpiresIn: z.string().max(32).optional(),
  scanAdminEnabled: z.boolean().nullable().optional(),
  scanEnabled: z.boolean().nullable().optional(),
  scanTimeoutMs: z.number().finite().min(3000).max(60000).optional(),
  maxConcurrentScans: z.number().finite().min(1).max(50).optional(),
  maintenanceMode: z.boolean().optional(),
  maintenanceMessage: z.string().max(500).optional(),
  plans: z.array(z.record(z.string(), z.unknown())).optional(),
  credentials: credentialsOverrideSchema,
  clearKeys: z.array(z.string().max(80)).optional(),
  resetScope: z
    .enum(['all', 'turnstile', 'payments', 'trial', 'email', 'auth', 'scanner'])
    .optional()
});

adminRouter.put('/system-config', async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = updateSystemConfigSchema.safeParse(req.body || {});
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid system configuration payload' });
      return;
    }

    const {
      paymentsAdminEnabled,
      paymentsEnabled,
      paymentProvider,
      trialAdminEnabled,
      trialEnabled,
      trialDays,
      trialEligiblePlans,
      turnstileAdminEnabled,
      turnstileEnabled,
      emailProvider,
      enablePublicSignupAdmin,
      enablePublicSignup,
      enableGoogleAuthAdmin,
      enableGoogleAuth,
      enableGithubAuthAdmin,
      enableGithubAuth,
      jwtExpiresIn,
      adminJwtExpiresIn,
      scanAdminEnabled,
      scanEnabled,
      scanTimeoutMs,
      maxConcurrentScans,
      maintenanceMode,
      maintenanceMessage,
      plans,
      credentials,
      clearKeys,
      resetScope
    } = parse.data;

    const updateFields: Record<string, any> = {
      updatedBy: req.user?.email || 'admin'
    };

    if (resetScope) {
      Object.assign(updateFields, buildResetScopeFields(resetScope));
    }

    const nextPaymentsAdmin =
      paymentsAdminEnabled !== undefined ? paymentsAdminEnabled : paymentsEnabled;
    if (nextPaymentsAdmin !== undefined) {
      updateFields.paymentsEnabled = nextPaymentsAdmin;
    }

    if (paymentProvider !== undefined) {
      updateFields.paymentProvider = paymentProvider;
    }

    const nextTrialAdmin = trialAdminEnabled !== undefined ? trialAdminEnabled : trialEnabled;
    if (nextTrialAdmin !== undefined) {
      updateFields.trialEnabled = nextTrialAdmin;
    }
    if (typeof trialDays === 'number' && Number.isFinite(trialDays)) {
      updateFields.trialDays = Math.min(30, Math.max(1, Math.round(trialDays)));
    }
    if (Array.isArray(trialEligiblePlans)) {
      updateFields.trialEligiblePlans = trialEligiblePlans.filter((p) =>
        ['developer', 'team', 'pro'].includes(p)
      );
    }

    const nextTurnstileAdmin =
      turnstileAdminEnabled !== undefined ? turnstileAdminEnabled : turnstileEnabled;
    if (nextTurnstileAdmin !== undefined) {
      updateFields.turnstileEnabled = nextTurnstileAdmin;
    }

    if (emailProvider !== undefined) {
      updateFields.emailProvider = emailProvider;
    }

    const nextSignupAdmin =
      enablePublicSignupAdmin !== undefined ? enablePublicSignupAdmin : enablePublicSignup;
    if (nextSignupAdmin !== undefined) {
      updateFields.enablePublicSignup = nextSignupAdmin;
    }

    const nextGoogleAdmin =
      enableGoogleAuthAdmin !== undefined ? enableGoogleAuthAdmin : enableGoogleAuth;
    if (nextGoogleAdmin !== undefined) {
      updateFields.enableGoogleAuth = nextGoogleAdmin;
    }

    const nextGithubAdmin =
      enableGithubAuthAdmin !== undefined ? enableGithubAuthAdmin : enableGithubAuth;
    if (nextGithubAdmin !== undefined) {
      updateFields.enableGithubAuth = nextGithubAdmin;
    }

    if (typeof jwtExpiresIn === 'string') {
      const trimmed = jwtExpiresIn.trim().toLowerCase();
      if (!trimmed || trimmed === 'inherit') {
        updateFields.jwtExpiresIn = '';
      } else {
        const normalized = normalizeJwtDuration(trimmed);
        if (!normalized) {
          res.status(400).json({
            error: 'Invalid User Session Expiry. Use a value between 15m and 90d (e.g. 1d, 3d, 7d).'
          });
          return;
        }
        updateFields.jwtExpiresIn = normalized;
      }
    }

    if (typeof adminJwtExpiresIn === 'string') {
      const trimmed = adminJwtExpiresIn.trim().toLowerCase();
      if (!trimmed || trimmed === 'inherit') {
        updateFields.adminJwtExpiresIn = '';
      } else {
        const normalized = normalizeJwtDuration(trimmed);
        if (!normalized) {
          res.status(400).json({
            error: 'Invalid Admin Session Expiry. Use a value between 15m and 90d (e.g. 12h, 1d, 7d).'
          });
          return;
        }
        updateFields.adminJwtExpiresIn = normalized;
      }
    }

    const nextScanAdmin = scanAdminEnabled !== undefined ? scanAdminEnabled : scanEnabled;
    if (nextScanAdmin !== undefined) {
      updateFields.scanEnabled = nextScanAdmin;
    }

    if (typeof scanTimeoutMs === 'number' && scanTimeoutMs >= 3000 && scanTimeoutMs <= 60000) {
      updateFields.scanTimeoutMs = scanTimeoutMs;
    }
    if (
      typeof maxConcurrentScans === 'number' &&
      maxConcurrentScans >= 1 &&
      maxConcurrentScans <= 50
    ) {
      updateFields.maxConcurrentScans = maxConcurrentScans;
    }
    if (typeof maintenanceMode === 'boolean') updateFields.maintenanceMode = maintenanceMode;
    if (typeof maintenanceMessage === 'string') {
      const trimmedMsg = maintenanceMessage.trim();
      if (trimmedMsg.length > 500) {
        res.status(400).json({ error: 'Maintenance message must be 500 characters or less.' });
        return;
      }
      updateFields.maintenanceMessage = trimmedMsg;
    }
    if (Array.isArray(plans) && plans.length > 0) {
      updateFields.plans = sanitizePlanTiers(plans);
    }

    // Plaintext non-secret overrides
    if (credentials) {
      const plainKeys: Array<keyof typeof credentials> = [
        'turnstileSiteKey',
        'upiVpa',
        'upiPayeeName',
        'razorpayKeyId',
        'stripePublishableKey',
        'smtpUser',
        'emailFrom',
        'emailReplyTo',
        'googleClientId',
        'githubClientId',
        'supportEmail',
        'appTagline'
      ];
      for (const k of plainKeys) {
        if (typeof credentials[k] === 'string') {
          updateFields[k] = credentials[k]!.trim();
        }
      }

      // Encrypted secret overrides (only update if non-empty and not a masked placeholder)
      const secretMappings: Array<{
        inputKey: keyof typeof credentials;
        dbField: string;
      }> = [
        { inputKey: 'turnstileSecretKey', dbField: 'encryptedTurnstileSecretKey' },
        { inputKey: 'turnstileSecondarySecretKey', dbField: 'encryptedTurnstileSecondarySecretKey' },
        { inputKey: 'razorpayKeySecret', dbField: 'encryptedRazorpayKeySecret' },
        { inputKey: 'razorpayWebhookSecret', dbField: 'encryptedRazorpayWebhookSecret' },
        { inputKey: 'stripeSecretKey', dbField: 'encryptedStripeSecretKey' },
        { inputKey: 'stripeWebhookSecret', dbField: 'encryptedStripeWebhookSecret' },
        { inputKey: 'resendApiKey', dbField: 'encryptedResendApiKey' },
        { inputKey: 'smtpPass', dbField: 'encryptedSmtpPass' },
        { inputKey: 'googleClientSecret', dbField: 'encryptedGoogleClientSecret' },
        { inputKey: 'githubClientSecret', dbField: 'encryptedGithubClientSecret' }
      ];
      for (const { inputKey, dbField } of secretMappings) {
        const val = credentials[inputKey];
        if (typeof val === 'string') {
          const trimmed = val.trim();
          if (trimmed && !isMaskedWebhookPlaceholder(trimmed)) {
            updateFields[dbField] = encryptToken(trimmed);
          }
        }
      }
    }

    // Explicit clearKeys resets selected override fields back to .env defaults
    if (Array.isArray(clearKeys)) {
      for (const rawKey of clearKeys) {
        if (OVERRIDE_CLEARABLE_KEYS.has(rawKey)) {
          const dbField = CLEAR_TO_DB_FIELD[rawKey];
          if (dbField) {
            updateFields[dbField] = '';
          }
        }
      }
    }

    await SystemConfig.findOneAndUpdate(
      { key: 'global' },
      { $set: updateFields },
      { new: true, upsert: true }
    );

    invalidateSystemConfigCache();
    await recordAdminAudit(req, 'system_config.update', 'system_config', 'global', {
      updatedFields: Object.keys(updateFields).filter((k) => k !== 'updatedBy')
    });
    const sanitized = await getSanitizedAdminConfig(true);
    const activeWarnings = Object.values(sanitized.warnings).filter(
      (msg): msg is string => typeof msg === 'string' && msg.trim().length > 0
    );
    res.status(200).json({ success: true, warnings: activeWarnings, config: sanitized });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to update system configuration') });
  }
});

const resetSystemConfigSchema = z.object({
  scope: z.enum(['all', 'turnstile', 'payments', 'trial', 'email', 'auth', 'scanner']).default('all')
});

/** Clears selected Admin overrides so runtime mirrors and uses original server .env values cleanly. */
adminRouter.post('/system-config/reset', async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = resetSystemConfigSchema.safeParse(req.body || {});
    if (!parse.success) {
      res.status(400).json({ error: 'Invalid reset scope' });
      return;
    }

    const resetFields = {
      ...buildResetScopeFields(parse.data.scope),
      updatedBy: req.user?.email || 'admin'
    };

    await SystemConfig.findOneAndUpdate(
      { key: 'global' },
      { $set: resetFields },
      { new: true, upsert: true }
    );

    invalidateSystemConfigCache();
    await recordAdminAudit(req, 'system_config.reset', 'system_config', 'global', {
      scope: parse.data.scope
    });
    const sanitized = await getSanitizedAdminConfig(true);
    res.status(200).json({ success: true, scope: parse.data.scope, config: sanitized });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to reset system overrides') });
  }
});

const testEmailSchema = z.object({
  to: z.string().email('Valid recipient email address is required').optional()
});

/** Sends a live verification email using currently saved Admin/Env email configuration. */
adminRouter.post('/test-email', async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = testEmailSchema.safeParse(req.body || {});
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid recipient email' });
      return;
    }

    const recipient = (parse.data.to || req.user?.email || '').trim();
    if (!recipient) {
      res.status(400).json({ error: 'Recipient email address is required.' });
      return;
    }

    const runtime = await getEffectiveRuntimeConfig(true);
    const result = await dispatchEmailDetailed(
      recipient,
      '[Unbrekt Admin] Live Email Configuration Test',
      `Hello,\n\nThis test email confirms your Unbrekt live email transport is operational.\n\nProvider Mode: ${runtime.emailProvider}\nAlerts From: ${runtime.emailFrom}\nReply-To: ${runtime.emailReplyTo || '(none)'}\nTimestamp: ${new Date().toISOString()}\n`,
      undefined,
      { from: runtime.emailFrom, replyTo: runtime.emailReplyTo }
    );

    if (!result.ok) {
      res.status(400).json({
        error: result.error || 'Failed to deliver test email with current configuration.'
      });
      return;
    }

    await recordAdminAudit(req, 'email.test', 'system_config', 'global', {
      recipient,
      provider: result.provider || 'unknown'
    });

    res.status(200).json({
      success: true,
      provider: result.provider,
      message: `Test email sent to ${recipient} via ${result.provider?.toUpperCase() || 'EMAIL'}.`
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Test email dispatch failed') });
  }
});

/** Lists all payment transactions and UPI UTR verification requests */
adminRouter.get('/transactions', async (req: Request, res: Response): Promise<void> => {
  try {
    const { status, search } = req.query;
    if (!isOptionalQueryString(status) || !isOptionalQueryString(search)) {
      res.status(400).json({ error: 'Invalid transaction query parameter' });
      return;
    }
    if (status !== undefined && !ALLOWED_TX_STATUS_FILTERS.has(status)) {
      res.status(400).json({ error: 'Invalid transaction status filter' });
      return;
    }

    const query: Record<string, any> = {};
    if (status && status !== 'all') {
      query.status = status;
    }
    if (search) {
      const safeTerm = escapeRegex(search.trim().slice(0, 100));
      if (safeTerm) {
        query.$or = [
          { orderId: { $regex: safeTerm, $options: 'i' } },
          { userEmail: { $regex: safeTerm, $options: 'i' } },
          { paymentId: { $regex: safeTerm, $options: 'i' } },
          { providerOrderId: { $regex: safeTerm, $options: 'i' } },
          { providerSubscriptionId: { $regex: safeTerm, $options: 'i' } },
          { plan: { $regex: safeTerm, $options: 'i' } }
        ];
      }
    }

    const transactions = await PaymentTransaction.find(query)
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    res.status(200).json(transactions);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch payment transactions') });
  }
});

const updateTransactionSchema = z.object({
  status: z.enum(['completed', 'failed', 'refunded', 'pending_approval']),
  notes: z.string().trim().max(1000, 'Notes must be 1000 characters or less').optional()
});

/** Approves, rejects, or refunds a payment transaction (executing real Razorpay/Stripe refund) and syncs the user's subscription plan */
adminRouter.patch('/transactions/:id', async (req: Request, res: Response): Promise<void> => {
  const txIdParam = req.params.id;
  let acquiredRefundLock = false;
  try {
    if (!isValidObjectId(txIdParam)) {
      res.status(400).json({ error: 'Invalid transaction ID format' });
      return;
    }

    const parse = updateTransactionSchema.safeParse(req.body || {});
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid transaction update payload' });
      return;
    }
    const { status, notes } = parse.data;

    if (status === 'refunded') {
      if (inFlightAdminRefunds.has(txIdParam)) {
        res.status(409).json({ error: 'Refund is already in progress for this transaction.' });
        return;
      }
      inFlightAdminRefunds.add(txIdParam);
      acquiredRefundLock = true;
    }

    const tx = await PaymentTransaction.findById(txIdParam);
    if (!tx) {
      res.status(404).json({ error: 'Transaction not found' });
      return;
    }

    const prevStatus = tx.status;
    if (prevStatus === 'refunded') {
      if (status === 'refunded') {
        res.status(409).json({ error: 'Transaction has already been refunded.' });
      } else {
        res.status(400).json({ error: 'Refunded transactions cannot be modified.' });
      }
      return;
    }

    let refundMessage: string | undefined;
    let refundId: string | null = null;
    let gatewayRefunded = false;

    if (status === 'completed' && prevStatus !== 'completed') {
      await activatePaidTransaction({
        txId: tx._id,
        paymentId: tx.paymentId || tx.orderId,
        subscriptionId: tx.providerSubscriptionId,
        subscriptionStatus: tx.isTrial ? 'trialing' : 'active',
        notes: typeof notes === 'string' && notes.trim() ? notes.trim() : `Approved by ${req.user?.email || 'admin'}`
      });
    } else if (status === 'refunded') {
      if (prevStatus !== 'completed') {
        res.status(400).json({ error: 'Only completed transactions can be refunded.' });
        return;
      }

      const refundResult = await issueGatewayRefund(tx, req.user?.email || 'admin');
      refundMessage = refundResult.message;
      refundId = refundResult.refundId;
      gatewayRefunded = refundResult.gatewayRefunded;

      const auditNote =
        typeof notes === 'string' && notes.trim()
          ? notes.trim()
          : refundId
          ? `Refunded by ${req.user?.email || 'admin'} (${refundResult.provider} refund ID: ${refundId})`
          : `Refunded by ${req.user?.email || 'admin'} (${refundResult.message})`;

      const atomicUpdated = await PaymentTransaction.findOneAndUpdate(
        { _id: tx._id, status: 'completed' },
        { $set: { status: 'refunded', notes: auditNote } },
        { new: true }
      );
      if (!atomicUpdated) {
        res.status(409).json({ error: 'Transaction status changed concurrently. Please refresh and check.' });
        return;
      }

      if (tx.providerSubscriptionId) {
        const subOwner = await User.findById(tx.userId);
        if (subOwner && subOwner.subscriptionId === tx.providerSubscriptionId) {
          subOwner.subscriptionStatus = 'canceled';
          subOwner.cancelAtPeriodEnd = false;
          await subOwner.save();
        }
      }

      await recomputeUserFallbackPlan(tx.userId, tx._id, tx.providerSubscriptionId || undefined);
    } else {
      tx.status = status;
      if (typeof notes === 'string') tx.notes = notes.trim();
      await tx.save();

      if (prevStatus === 'completed') {
        await recomputeUserFallbackPlan(tx.userId, tx._id, tx.providerSubscriptionId || undefined);
      }
    }

    const updatedTx = (await PaymentTransaction.findById(tx._id).lean()) || tx;

    await recordAdminAudit(req, 'transaction.status.update', 'payment_transaction', tx._id.toString(), {
      orderId: tx.orderId,
      fromStatus: prevStatus,
      toStatus: status,
      userId: tx.userId.toString(),
      ...(status === 'refunded' ? { gatewayRefunded, refundId, provider: tx.provider } : {})
    });

    res.status(200).json({
      success: true,
      transaction: updatedTx,
      ...(status === 'refunded' ? { refundId, gatewayRefunded, message: refundMessage } : {})
    });
  } catch (err: any) {
    if (err instanceof BillingError || err instanceof GatewayError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to update transaction') });
  } finally {
    if (acquiredRefundLock) {
      inFlightAdminRefunds.delete(txIdParam);
    }
  }
});

/** Lists all monitored dependencies across all workspaces on the platform */
adminRouter.get('/dependencies', async (req: Request, res: Response): Promise<void> => {
  try {
    const { search, status } = req.query;
    if (!isOptionalQueryString(search) || !isOptionalQueryString(status)) {
      res.status(400).json({ error: 'Invalid query parameter format' });
      return;
    }
    if (status !== undefined && !ALLOWED_DEP_STATUS_FILTERS.has(status)) {
      res.status(400).json({ error: 'Invalid dependency scan status filter' });
      return;
    }

    const query: Record<string, any> = {};

    if (status && status !== 'all') {
      query.lastScanStatus = status;
    }

    if (search) {
      const safeTerm = escapeRegex(search.trim().slice(0, 100));
      if (safeTerm) {
        query.$or = [
          { name: { $regex: safeTerm, $options: 'i' } },
          { url: { $regex: safeTerm, $options: 'i' } }
        ];
      }
    }

    const deps = await Dependency.find(query)
      .select(
        '-encryptedAuthToken -encryptedOAuthAccessToken -encryptedOAuthRefreshToken -oauthConfig.encryptedClientSecret'
      )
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
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch global dependencies') });
  }
});

/** Triggers an immediate scan on any dependency from the Super-Admin panel */
adminRouter.post('/dependencies/:id/scan', async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ error: 'Invalid dependency ID format' });
      return;
    }

    const dep = await Dependency.findById(req.params.id);
    if (!dep) {
      res.status(404).json({ error: 'Dependency not found' });
      return;
    }

    const result = await runDependencyScan(dep._id.toString());
    res.status(200).json(result);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Admin scan failed') });
  }
});

/** Deletes a dependency and all its snapshots/change events from the Super-Admin panel */
adminRouter.delete('/dependencies/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ error: 'Invalid dependency ID format' });
      return;
    }

    const dep = await Dependency.findByIdAndDelete(req.params.id);
    if (!dep) {
      res.status(404).json({ error: 'Dependency not found' });
      return;
    }

    await Promise.all([
      Snapshot.deleteMany({ dependencyId: dep._id }),
      ChangeEvent.deleteMany({ dependencyId: dep._id })
    ]);

    await recordAdminAudit(req, 'dependency.delete', 'dependency', dep._id.toString(), {
      name: dep.name
    });

    res.status(200).json({ success: true, message: 'Dependency and snapshots removed.' });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to delete dependency') });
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

    const maskedAlerts = recentAlerts.map((entry) => ({
      ...entry,
      recipient: maskAlertRecipient(entry.channel, entry.recipient)
    }));

    res.status(200).json({
      drifts: recentDrifts,
      alerts: maskedAlerts
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch platform logs') });
  }
});

/** Returns recent Super-Admin audit trail entries with optional action filter. */
adminRouter.get('/audit-logs', async (req: Request, res: Response): Promise<void> => {
  try {
    const { action, limit = '100' } = req.query;
    if (!isOptionalQueryString(action) || !isOptionalQueryString(limit)) {
      res.status(400).json({ error: 'Invalid audit log query parameter format' });
      return;
    }

    const query: Record<string, any> = {};
    if (action && action.trim() && action !== 'all') {
      query.action = { $regex: escapeRegex(action.trim().slice(0, 64)), $options: 'i' };
    }
    const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 250);

    const logs = await AdminAuditLog.find(query)
      .sort({ createdAt: -1 })
      .limit(parsedLimit)
      .lean();

    const normalized = logs.map((entry) => {
      let detailsParsed: Record<string, any> | null = null;
      if (typeof entry.details === 'string' && entry.details.trim()) {
        try {
          detailsParsed = JSON.parse(entry.details);
        } catch {
          detailsParsed = { raw: entry.details };
        }
      }
      return {
        ...entry,
        detailsParsed
      };
    });

    res.status(200).json(normalized);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch admin audit logs') });
  }
});

/** Exports Super-Admin security & governance audit logs as CSV or JSON for compliance review. */
adminRouter.get('/audit-logs/export', async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isOptionalQueryString(req.query.format) || !isOptionalQueryString(req.query.action)) {
      res.status(400).json({ error: 'Invalid export query parameter format' });
      return;
    }

    const formatRaw = req.query.format ? req.query.format.trim().toLowerCase() : 'csv';
    if (!['csv', 'json'].includes(formatRaw)) {
      res.status(400).json({ error: 'Invalid export format. Use csv or json.' });
      return;
    }

    const { action } = req.query;
    const query: Record<string, any> = {};
    if (action && action.trim() && action !== 'all') {
      query.action = { $regex: escapeRegex(action.trim().slice(0, 64)), $options: 'i' };
    }

    const logs = await AdminAuditLog.find(query)
      .sort({ createdAt: -1 })
      .limit(1000)
      .lean();

    await recordAdminAudit(req, 'audit_logs.export', 'audit_log', undefined, {
      format: formatRaw,
      count: logs.length
    });

    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (formatRaw === 'csv') {
      const csv = rowsToCsv(
        ['Log ID', 'Timestamp (UTC)', 'Admin Email', 'Action', 'Target Type', 'Target ID', 'Details', 'Source IP'],
        logs.map((entry: any) => [
          entry._id?.toString() || '',
          entry.createdAt instanceof Date ? entry.createdAt.toISOString() : entry.createdAt || '',
          entry.adminEmail || '',
          entry.action || '',
          entry.targetType || '',
          entry.targetId || '',
          entry.details || '',
          entry.ip || ''
        ])
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="unbrekt-admin-audit-${stamp}.csv"`);
      res.status(200).send(csv);
      return;
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="unbrekt-admin-audit-${stamp}.json"`);
    res.status(200).send(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          count: logs.length,
          logs
        },
        null,
        2
      )
    );
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to export admin audit logs') });
  }
});

/** Returns contact form inquiries sent from landing page */
adminRouter.get('/inquiries', async (_req: Request, res: Response): Promise<void> => {
  try {
    const inquiries = await Inquiry.find().sort({ createdAt: -1 }).limit(100).lean();
    res.status(200).json(inquiries);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch inquiries') });
  }
});

const updateInquirySchema = z.object({
  status: z.enum(['new', 'reviewed', 'resolved'])
});

/** Updates the status of an inquiry (e.g. reviewed / resolved) */
adminRouter.patch('/inquiries/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ error: 'Invalid inquiry ID format' });
      return;
    }

    const parse = updateInquirySchema.safeParse(req.body || {});
    if (!parse.success) {
      res.status(400).json({ error: 'Invalid inquiry status' });
      return;
    }
    const { status } = parse.data;

    const inquiry = await Inquiry.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true }
    );
    if (!inquiry) {
      res.status(404).json({ error: 'Inquiry not found' });
      return;
    }

    await recordAdminAudit(req, 'inquiry.status.update', 'inquiry', inquiry._id.toString(), {
      status
    });

    res.status(200).json(inquiry);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to update inquiry') });
  }
});

/** Deletes an inquiry record */
adminRouter.delete('/inquiries/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ error: 'Invalid inquiry ID format' });
      return;
    }

    const deleted = await Inquiry.findByIdAndDelete(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Inquiry not found' });
      return;
    }

    await recordAdminAudit(req, 'inquiry.delete', 'inquiry', deleted._id.toString(), {
      email: deleted.email
    });

    res.status(200).json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to delete inquiry') });
  }
});

/** Inspects durable scan queue depth, dead-letter jobs, alert outbox backlog, and active worker heartbeats. */
adminRouter.get('/queue', async (_req: Request, res: Response): Promise<void> => {
  try {
    const [overview, deadLetterJobs, deadLetterOutbox] = await Promise.all([
      getQueueOverviewStats(),
      ScanJob.find({ status: 'dead_letter' })
        .sort({ finishedAt: -1, updatedAt: -1 })
        .limit(50)
        .lean(),
      AlertOutbox.find({ status: 'dead_letter' })
        .select('-payload.slackWebhookEncrypted')
        .sort({ updatedAt: -1 })
        .limit(50)
        .lean()
    ]);
    res.status(200).json({ ...overview, deadLetterJobs, deadLetterOutbox });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to inspect worker queue status') });
  }
});

/** Re-queues a dead-lettered ScanJob for immediate retry and records an admin audit entry. */
adminRouter.post('/queue/:jobId/retry', async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isValidObjectId(req.params.jobId)) {
      res.status(400).json({ error: 'Invalid job ID format' });
      return;
    }

    const updated = await ScanJob.findOneAndUpdate(
      { _id: req.params.jobId, status: 'dead_letter' },
      {
        $set: {
          status: 'queued',
          attempts: 0,
          nextRunAt: new Date(),
          lockedUntil: undefined,
          workerId: undefined,
          lastError: undefined,
          lastErrorCode: undefined
        }
      },
      { new: true }
    );

    if (!updated) {
      res.status(404).json({ error: 'Dead-lettered job not found or already re-queued' });
      return;
    }

    await recordAdminAudit(req, 'queue.job.retry', 'scan_job', updated._id.toString(), {
      dependencyId: updated.dependencyId.toString()
    });

    res.status(200).json({ success: true, job: updated });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to re-queue scan job') });
  }
});

/** Runs manual gateway reconciliation for stale pending Razorpay/Stripe checkout transactions. */
adminRouter.post('/billing/reconcile', async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await reconcilePendingTransactions(5, 50);
    await recordAdminAudit(req, 'billing.reconcile', 'system', 'payments', result);
    res.status(200).json({ success: true, ...result });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Payment reconciliation failed') });
  }
});

export default adminRouter;
