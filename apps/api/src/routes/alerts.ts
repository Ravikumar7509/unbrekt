import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { AlertSetting } from '../models/AlertSetting.js';
import { AlertLog } from '../models/AlertLog.js';
import { User } from '../models/User.js';
import {
  dispatchEmail,
  sendSlackTestNotification,
  validateSafeSlackWebhookUrl
} from '../services/notify.js';

const alertsRouter = Router();

const testAlertLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: 429,
  message: { error: 'Too many test alerts sent. Please wait 5 minutes before testing again.' }
});

alertsRouter.use(requireAuth);

const updateAlertSettingsSchema = z.object({
  minRiskLevel: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  emailEnabled: z.boolean().optional(),
  emailRecipient: z.string().email().optional().or(z.literal('')),
  slackEnabled: z.boolean().optional(),
  slackWebhookUrl: z.string().url().optional().or(z.literal(''))
});

/** Returns alert preferences and recent notification history */
alertsRouter.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const user = await User.findById(userId).select('email').lean();

    let settings = await AlertSetting.findOne({ userId });
    if (!settings) {
      settings = await AlertSetting.create({
        userId,
        minRiskLevel: 'high',
        emailEnabled: true,
        emailRecipient: user?.email || '',
        slackEnabled: false
      });
    }

    const history = await AlertLog.find({ userId })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();

    res.status(200).json({
      settings,
      history
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch alert configuration' });
  }
});

/** Updates user alert preferences */
alertsRouter.put('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const parse = updateAlertSettingsSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid settings' });
      return;
    }

    // Prevent unverified third-party email relay abuse unless caller is Super-Admin
    if (
      parse.data.emailRecipient &&
      req.user!.role !== 'admin' &&
      parse.data.emailRecipient.toLowerCase().trim() !== req.user!.email.toLowerCase().trim()
    ) {
      res.status(403).json({
        error:
          'For security compliance, alert emails can only be routed to your verified account email address.'
      });
      return;
    }

    // Validate Slack Webhook URL against SSRF vectors before saving
    if (parse.data.slackWebhookUrl) {
      try {
        validateSafeSlackWebhookUrl(parse.data.slackWebhookUrl);
      } catch (urlErr: any) {
        res.status(400).json({ error: urlErr.message || 'Invalid Slack webhook URL' });
        return;
      }
    }

    const settings = await AlertSetting.findOneAndUpdate(
      { userId },
      { $set: parse.data },
      { new: true, upsert: true }
    );

    res.status(200).json({ settings });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update alert preferences' });
  }
});

/** Dispatches a real test alert over configured channels */
alertsRouter.post('/test', testAlertLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const user = await User.findById(userId);
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const settings = await AlertSetting.findOne({ userId });
    const targetEmail = settings?.emailRecipient || user.email;
    const slackUrl = settings?.slackWebhookUrl;

    const results: { email: boolean; slack: boolean } = { email: false, slack: false };

    // 1. Send test email if configured
    if (settings ? settings.emailEnabled : true) {
      const subject = '[Unbrekt Test Alert] Notification channel verified';
      const body = `Hello ${user.name || 'there'},\n\nThis is a verification test notification from your Unbrekt security monitoring engine.\nYour alerts are successfully configured!\n\nSeverity threshold: ${settings?.minRiskLevel?.toUpperCase() || 'HIGH'}\nChannel: Email\nStatus: Operational`;

      results.email = await dispatchEmail(targetEmail, subject, body);

      await AlertLog.create({
        userId,
        channel: 'email',
        recipient: targetEmail,
        subject,
        risk: 'info',
        status: results.email ? 'sent' : 'failed'
      });
    }

    // 2. Send test Slack if configured
    if (slackUrl && (settings ? settings.slackEnabled : false)) {
      results.slack = await sendSlackTestNotification(slackUrl, 'Global Workspace');
      await AlertLog.create({
        userId,
        channel: 'slack',
        recipient: slackUrl,
        subject: '[Unbrekt Test Alert] Slack channel verified',
        risk: 'info',
        status: results.slack ? 'sent' : 'failed'
      });
    }

    res.status(200).json({
      success: true,
      message: 'Test notification triggered successfully',
      results
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to dispatch test notification' });
  }
});

export default alertsRouter;
