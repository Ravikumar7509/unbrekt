import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import {
  decryptWebhookUrl,
  encryptWebhookUrl,
  isMaskedWebhookPlaceholder,
  maskAlertRecipient,
  maskSlackWebhook,
  safeErrorMessage
} from '../lib/security.js';
import { AlertSetting } from '../models/AlertSetting.js';
import { AlertLog } from '../models/AlertLog.js';
import { User } from '../models/User.js';
import { dispatchEmail, sendSlackTestNotification, validateSafeSlackWebhookUrlAsync } from '../services/notify.js';
import { getEffectiveRuntimeConfig } from '../services/runtimeConfig.js';
import { rowsToCsv } from '../lib/exportFormatters.js';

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
  alwaysAlertOnSecurity: z.boolean().optional(),
  emailEnabled: z.boolean().optional(),
  emailRecipient: z.string().email().optional().or(z.literal('')),
  slackEnabled: z.boolean().optional(),
  slackWebhookUrl: z.string().max(500).optional().or(z.literal(''))
});

function sanitizeAlertSettings(settings: any) {
  const plain = typeof settings?.toObject === 'function' ? settings.toObject() : { ...settings };
  const raw = (plain.slackWebhookUrl || '').trim();
  return {
    ...plain,
    alwaysAlertOnSecurity: plain.alwaysAlertOnSecurity !== false,
    slackWebhookUrl: maskSlackWebhook(raw),
    hasSlackWebhook: Boolean(raw)
  };
}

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
        alwaysAlertOnSecurity: true,
        emailEnabled: true,
        emailRecipient: user?.email || '',
        slackEnabled: false
      });
    }

    const history = await AlertLog.find({ userId })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();

    const sanitizedHistory = history.map((entry) => ({
      ...entry,
      recipient: maskAlertRecipient(entry.channel, entry.recipient)
    }));

    res.status(200).json({
      settings: sanitizeAlertSettings(settings),
      history: sanitizedHistory
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch alert configuration') });
  }
});

/** Exports authenticated user's alert dispatch history as CSV or JSON with masked recipients. */
alertsRouter.get('/export', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const formatRaw = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'csv';
    if (!['csv', 'json'].includes(formatRaw)) {
      res.status(400).json({ error: 'Invalid export format. Use csv or json.' });
      return;
    }

    const history = await AlertLog.find({ userId })
      .sort({ createdAt: -1 })
      .limit(500)
      .lean();

    const sanitizedHistory = history.map((entry) => ({
      ...entry,
      recipient: maskAlertRecipient(entry.channel, entry.recipient)
    }));

    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (formatRaw === 'csv') {
      const csv = rowsToCsv(
        ['Alert ID', 'Timestamp (UTC)', 'Channel', 'Recipient', 'Subject', 'Risk', 'Status', 'Error'],
        sanitizedHistory.map((item: any) => [
          item._id?.toString() || '',
          item.createdAt instanceof Date ? item.createdAt.toISOString() : item.createdAt || '',
          item.channel || '',
          item.recipient || '',
          item.subject || '',
          item.risk || '',
          item.status || '',
          item.error || ''
        ])
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="unbrekt-alerts-${stamp}.csv"`);
      res.status(200).send(csv);
      return;
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="unbrekt-alerts-${stamp}.json"`);
    res.status(200).send(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          count: sanitizedHistory.length,
          history: sanitizedHistory
        },
        null,
        2
      )
    );
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to export alert history') });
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

    const updateSet: Record<string, any> = {
      ...(parse.data.minRiskLevel !== undefined ? { minRiskLevel: parse.data.minRiskLevel } : {}),
      ...(parse.data.alwaysAlertOnSecurity !== undefined
        ? { alwaysAlertOnSecurity: parse.data.alwaysAlertOnSecurity }
        : {}),
      ...(parse.data.emailEnabled !== undefined ? { emailEnabled: parse.data.emailEnabled } : {}),
      ...(parse.data.emailRecipient !== undefined
        ? { emailRecipient: parse.data.emailRecipient.trim() }
        : {}),
      ...(parse.data.slackEnabled !== undefined ? { slackEnabled: parse.data.slackEnabled } : {})
    };

    if (parse.data.slackWebhookUrl !== undefined) {
      const trimmedSlack = parse.data.slackWebhookUrl.trim();
      if (trimmedSlack && !isMaskedWebhookPlaceholder(trimmedSlack)) {
        try {
          await validateSafeSlackWebhookUrlAsync(trimmedSlack);
        } catch (urlErr: any) {
          res.status(400).json({ error: urlErr.message || 'Invalid Slack webhook URL' });
          return;
        }
        updateSet.slackWebhookUrl = encryptWebhookUrl(trimmedSlack);
      } else if (!trimmedSlack) {
        updateSet.slackWebhookUrl = '';
      }
    }

    const settings = await AlertSetting.findOneAndUpdate(
      { userId },
      { $set: updateSet },
      { new: true, upsert: true }
    );

    res.status(200).json({ settings: sanitizeAlertSettings(settings) });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to update alert preferences') });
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
    const slackUrl = decryptWebhookUrl(settings?.slackWebhookUrl);

    const results: { email: boolean; slack: boolean } = { email: false, slack: false };

    // 1. Send test email if configured
    if (settings ? settings.emailEnabled : true) {
      const runtime = await getEffectiveRuntimeConfig();
      const subject = '[Unbrekt Test Alert] Notification channel verified';
      const body = `Hello ${user.name || 'there'},\n\nThis is a verification test notification from your Unbrekt security monitoring engine.\nYour alerts are successfully configured!\n\nSeverity threshold: ${settings?.minRiskLevel?.toUpperCase() || 'HIGH'}\nChannel: Email\nStatus: Operational`;

      results.email = await dispatchEmail(targetEmail, subject, body, undefined, {
        from: runtime.emailFrom,
        replyTo: runtime.emailReplyTo
      });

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
        recipient: maskSlackWebhook(slackUrl),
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
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to dispatch test notification') });
  }
});

export default alertsRouter;
