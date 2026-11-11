import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config, isSuperAdminEmail, normalizeJwtDuration } from '../config.js';
import { requireAuth, requireInteractiveSession } from '../middleware/auth.js';
import { requireAdmin } from '../middleware/admin.js';
import { User } from '../models/User.js';
import { ApiKey } from '../models/ApiKey.js';
import { Project } from '../models/Project.js';
import { ProjectInvite } from '../models/ProjectInvite.js';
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
  getSystemConfig,
  invalidateSystemConfigCache,
  sanitizePlanTiers
} from '../models/SystemConfig.js';
import { encryptToken } from '../lib/crypto.js';
import { isValidObjectId, maskAlertRecipient, safeErrorMessage } from '../lib/security.js';
import { runDependencyScan } from '../services/scan.js';
import { dispatchEmail, dispatchEmailDetailed } from '../services/notify.js';
import { extractClientIp } from '../services/turnstile.js';
import {
  SECRET_FIELD_MAP,
  type SecretFieldName,
  getEffectiveRuntimeConfig,
  getSanitizedAdminConfig
} from '../services/runtimeConfig.js';

const adminRouter = Router();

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
    ).select('-passwordHash -resetTokenHash');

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

    const targetUser = await User.findById(req.params.id).select('-passwordHash -resetTokenHash');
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

    const targetUser = await User.findById(req.params.id).select('-passwordHash -resetTokenHash');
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

/** Returns sanitized SystemConfig (Pricing, Plan Quotas, Payment Gateways, Turnstile, Email & Masked Secrets) */
adminRouter.get('/system-config', async (_req: Request, res: Response): Promise<void> => {
  try {
    const sanitized = await getSanitizedAdminConfig(true);
    res.status(200).json(sanitized);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch system configuration') });
  }
});

/** Helper converting tri-state admin mode ('inherit' | 'on' | 'off') to DB nullable boolean. */
function parseTriStateMode(mode: unknown): boolean | null | undefined {
  if (mode === 'inherit' || mode === null) return null;
  if (mode === 'on' || mode === true) return true;
  if (mode === 'off' || mode === false) return false;
  return undefined;
}

/** Strips CR/LF characters from email header strings to prevent header injection. */
function cleanHeaderString(val: unknown, maxLen = 200): string | undefined {
  if (typeof val !== 'string') return undefined;
  return val.replace(/[\r\n]/g, '').trim().slice(0, maxLen);
}

/** Updates dynamic SystemConfig from Super-Admin Panel with AES-256-GCM secret encryption. */
adminRouter.put('/system-config', async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      paymentsEnabled,
      paymentProvider,
      upiVpa,
      upiPayeeName,
      razorpayKeyId,
      stripePublishableKey,
      turnstileMode,
      turnstileSiteKey,
      emailProviderMode,
      emailFrom,
      emailNoreplyFrom,
      emailSupportFrom,
      emailReplyTo,
      smtpUser,
      enablePublicSignupMode,
      enableGoogleAuthMode,
      enableGithubAuthMode,
      googleClientId,
      githubClientId,
      supportEmail,
      appTagline,
      jwtExpiresIn,
      adminJwtExpiresIn,
      scanEnabled,
      scanTimeoutMs,
      maxConcurrentScans,
      maintenanceMode,
      maintenanceMessage,
      plans,
      secretUpdates,
      clearSecrets
    } = req.body;

    const existingDoc = await SystemConfig.findOne({ key: 'global' });

    const updateFields: Record<string, any> = {
      updatedBy: req.user?.email || 'admin'
    };

    if (typeof paymentsEnabled === 'boolean') updateFields.paymentsEnabled = paymentsEnabled;
    if (['upi_qr', 'razorpay', 'stripe', 'manual'].includes(paymentProvider)) {
      updateFields.paymentProvider = paymentProvider;
    }
    if (typeof upiVpa === 'string') updateFields.upiVpa = upiVpa.trim();
    if (typeof upiPayeeName === 'string') updateFields.upiPayeeName = upiPayeeName.trim();
    if (typeof razorpayKeyId === 'string') updateFields.razorpayKeyId = razorpayKeyId.trim();
    if (typeof stripePublishableKey === 'string') {
      updateFields.stripePublishableKey = stripePublishableKey.trim();
    }

    const parsedTurnstile = parseTriStateMode(turnstileMode);
    if (parsedTurnstile !== undefined) updateFields.turnstileEnabled = parsedTurnstile;
    if (typeof turnstileSiteKey === 'string') {
      updateFields.turnstileSiteKey = turnstileSiteKey.trim();
    }

    if (emailProviderMode === 'inherit' || emailProviderMode === null) {
      updateFields.emailProvider = null;
    } else if (['auto', 'resend_only', 'smtp_only', 'disabled'].includes(emailProviderMode)) {
      updateFields.emailProvider = emailProviderMode;
    }

    const cleanFrom = cleanHeaderString(emailFrom);
    if (cleanFrom !== undefined) updateFields.emailFrom = cleanFrom;
    const cleanNoreply = cleanHeaderString(emailNoreplyFrom);
    if (cleanNoreply !== undefined) updateFields.emailNoreplyFrom = cleanNoreply;
    const cleanSupportFrom = cleanHeaderString(emailSupportFrom);
    if (cleanSupportFrom !== undefined) updateFields.emailSupportFrom = cleanSupportFrom;
    const cleanReplyTo = cleanHeaderString(emailReplyTo);
    if (cleanReplyTo !== undefined) updateFields.emailReplyTo = cleanReplyTo;
    const cleanSmtpUser = cleanHeaderString(smtpUser);
    if (cleanSmtpUser !== undefined) updateFields.smtpUser = cleanSmtpUser;

    const parsedSignup = parseTriStateMode(enablePublicSignupMode);
    if (parsedSignup !== undefined) updateFields.enablePublicSignup = parsedSignup;
    const parsedGoogle = parseTriStateMode(enableGoogleAuthMode);
    if (parsedGoogle !== undefined) updateFields.enableGoogleAuth = parsedGoogle;
    const parsedGithub = parseTriStateMode(enableGithubAuthMode);
    if (parsedGithub !== undefined) updateFields.enableGithubAuth = parsedGithub;

    if (typeof googleClientId === 'string') updateFields.googleClientId = googleClientId.trim();
    if (typeof githubClientId === 'string') updateFields.githubClientId = githubClientId.trim();
    const cleanSupportEmail = cleanHeaderString(supportEmail);
    if (cleanSupportEmail !== undefined) updateFields.supportEmail = cleanSupportEmail;
    if (typeof appTagline === 'string') updateFields.appTagline = appTagline.trim().slice(0, 200);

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

    if (typeof scanEnabled === 'boolean') updateFields.scanEnabled = scanEnabled;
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
      updateFields.maintenanceMessage = maintenanceMessage.trim();
    }
    if (Array.isArray(plans) && plans.length > 0) {
      updateFields.plans = sanitizePlanTiers(plans);
    }

    // Apply explicit clears first, then encrypt newly submitted secrets
    const clearedSet = new Set<string>();
    if (Array.isArray(clearSecrets)) {
      for (const rawKey of clearSecrets) {
        if (typeof rawKey === 'string' && rawKey in SECRET_FIELD_MAP) {
          const dbField = SECRET_FIELD_MAP[rawKey as SecretFieldName];
          updateFields[dbField] = '';
          clearedSet.add(rawKey);
        }
      }
    }

    if (secretUpdates && typeof secretUpdates === 'object' && !Array.isArray(secretUpdates)) {
      for (const [key, rawVal] of Object.entries(secretUpdates)) {
        if (!(key in SECRET_FIELD_MAP)) {
          res.status(400).json({ error: `Unsupported secret field: ${key}` });
          return;
        }
        if (typeof rawVal === 'string' && rawVal.trim()) {
          const dbField = SECRET_FIELD_MAP[key as SecretFieldName];
          updateFields[dbField] = encryptToken(rawVal.trim());
          clearedSet.delete(key);
        }
      }
    }

    // Lockout prevention: prevent forcing Turnstile ON without configured Site Key & Secret Key
    if (updateFields.turnstileEnabled === true) {
      const nextSiteKey =
        (updateFields.turnstileSiteKey !== undefined
          ? updateFields.turnstileSiteKey
          : existingDoc?.turnstileSiteKey || ''
        ).trim() || (config.TURNSTILE_SITE_KEY || '').trim();

      const hasPrimary =
        Boolean(updateFields.encryptedTurnstileSecretKey) ||
        (!clearedSet.has('turnstileSecretKey') && Boolean(existingDoc?.encryptedTurnstileSecretKey)) ||
        Boolean(config.TURNSTILE_SECRET_KEY?.trim());

      const hasSecondary =
        Boolean(updateFields.encryptedTurnstileSecondarySecretKey) ||
        (!clearedSet.has('turnstileSecondarySecretKey') &&
          Boolean(existingDoc?.encryptedTurnstileSecondarySecretKey)) ||
        Boolean(config.TURNSTILE_SECONDARY_SECRET_KEY?.trim());

      if (!nextSiteKey || (!hasPrimary && !hasSecondary)) {
        res.status(400).json({
          error:
            'Configure both Cloudflare Turnstile Site Key and Secret Key (in Admin Panel or .env) before forcing Turnstile ON.'
        });
        return;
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
    res.status(200).json({ success: true, config: sanitized });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to update system configuration') });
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
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch payment transactions') });
  }
});

/** Approves, rejects, or refunds a payment transaction and syncs the user's subscription plan */
adminRouter.patch('/transactions/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ error: 'Invalid transaction ID format' });
      return;
    }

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

    const prevStatus = tx.status;
    tx.status = status;
    if (typeof notes === 'string') tx.notes = notes.trim();
    await tx.save();

    const user = await User.findById(tx.userId);
    if (user) {
      if (status === 'completed') {
        if (getPlanRank(tx.plan) >= getPlanRank(user.plan)) {
          user.plan = tx.plan;
          await user.save();
        }

        const runtime = await getEffectiveRuntimeConfig();
        dispatchEmail(
          user.email,
          `[Unbrekt] Your ${tx.plan.toUpperCase()} Subscription is Now Active!`,
          `Hello ${user.name || 'there'},\n\nYour payment (Order: ${tx.orderId}, Ref: ${tx.paymentId || 'Verified'}) has been approved.\nYour workspace has been upgraded to the ${tx.plan.toUpperCase()} plan.\n\nThank you for choosing Unbrekt!`,
          undefined,
          { from: runtime.emailSupportFrom, replyTo: runtime.emailReplyTo }
        ).catch(() => {});
      } else if (prevStatus === 'completed' || status === 'refunded') {
        // Recompute highest remaining active paid plan instead of losing earlier tiers or retaining refunded access
        const remainingCompleted = await PaymentTransaction.find({
          userId: user._id,
          status: 'completed',
          _id: { $ne: tx._id }
        })
          .select('plan')
          .lean();

        let fallbackPlan = 'free';
        for (const row of remainingCompleted) {
          if (getPlanRank(row.plan) > getPlanRank(fallbackPlan)) {
            fallbackPlan = row.plan;
          }
        }
        user.plan = fallbackPlan as any;
        await user.save();
      }
    }

    await recordAdminAudit(req, 'transaction.status.update', 'payment_transaction', tx._id.toString(), {
      orderId: tx.orderId,
      fromStatus: prevStatus,
      toStatus: status,
      userId: tx.userId.toString()
    });

    res.status(200).json({ success: true, transaction: tx });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to update transaction') });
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
    const query: Record<string, any> = {};
    if (typeof action === 'string' && action.trim() && action !== 'all') {
      query.action = { $regex: escapeRegex(action.trim().slice(0, 64)), $options: 'i' };
    }
    const parsedLimit = Math.min(Math.max(parseInt(String(limit), 10) || 100, 1), 250);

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
    const formatRaw = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'csv';
    if (!['csv', 'json'].includes(formatRaw)) {
      res.status(400).json({ error: 'Invalid export format. Use csv or json.' });
      return;
    }

    const { action } = req.query;
    const query: Record<string, any> = {};
    if (typeof action === 'string' && action.trim() && action !== 'all') {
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

/** Updates the status of an inquiry (e.g. reviewed / resolved) */
adminRouter.patch('/inquiries/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ error: 'Invalid inquiry ID format' });
      return;
    }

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

export default adminRouter;
