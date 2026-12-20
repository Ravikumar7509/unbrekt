import nodemailer from 'nodemailer';
import { safePinnedRequest, validateSafeTargetUrl, validateSafeTargetUrlAsync } from '@unbrekt/core';
import { config } from '../config.js';
import { escapeHtml } from '../lib/security.js';
import { logger } from '../lib/logger.js';
import type { IChangeEvent } from '../models/ChangeEvent.js';
import { getEffectiveRuntimeConfig, getEffectiveRuntimeWithFallback } from './runtimeConfig.js';

function sanitizeSlackText(input: string, maxLength = 300): string {
  const cleaned = String(input || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .trim();
  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, maxLength - 3)}...`;
}

export interface AlertContent {
  subject: string;
  body: string;
}

/** Validates that a Slack or outbound webhook URL is safe against SSRF (sync check). */
export function validateSafeSlackWebhookUrl(webhookUrl: string): URL {
  const parsed = validateSafeTargetUrl(webhookUrl, { blockPrivate: true });

  if (parsed.protocol !== 'https:') {
    throw new Error('Slack Webhook URL must use HTTPS.');
  }

  return parsed;
}

/** Resolves DNS and validates a Slack webhook URL and all target IPs against SSRF/rebinding. */
export async function validateSafeSlackWebhookUrlAsync(webhookUrl: string): Promise<URL> {
  const parsed = validateSafeSlackWebhookUrl(webhookUrl);
  await validateSafeTargetUrlAsync(parsed.toString(), { blockPrivate: true });
  return parsed;
}

/** Creates a Gmail SMTP transporter if SMTP credentials are configured. */
function getSmtpTransporter(smtpUser?: string, smtpPass?: string) {
  const user = (smtpUser || '').trim();
  const pass = (smtpPass || '').replace(/\s+/g, '');
  if (!user || !pass) return null;
  return nodemailer.createTransport({
    service: 'gmail',
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    auth: {
      user,
      pass
    }
  });
}

export interface DispatchEmailOptions {
  from?: string;
  replyTo?: string | null;
}

export interface DispatchEmailResult {
  ok: boolean;
  provider?: 'resend' | 'smtp';
  error?: string;
}

/** Unified server-side email dispatcher with automatic .env fallback if Admin overrides fail. */
export async function dispatchEmailDetailed(
  to: string,
  subject: string,
  text: string,
  html?: string,
  options?: DispatchEmailOptions
): Promise<DispatchEmailResult> {
  const { effective: runtime, envFallback, sources } = await getEffectiveRuntimeWithFallback();

  const trySendWithConfig = async (
    cfg: typeof runtime
  ): Promise<DispatchEmailResult> => {
    if (cfg.emailProvider === 'disabled') {
      return { ok: false, error: 'Email delivery is disabled in Admin System Controls.' };
    }

    const safeTo = to.replace(/[\r\n]/g, '').trim();
    const safeSubject = subject.replace(/[\r\n]/g, ' ').trim();
    const safeFrom = (options?.from || cfg.emailFrom || config.EMAIL_FROM || 'Unbrekt <alerts@unbrekt.com>')
      .replace(/[\r\n]/g, '')
      .trim();
    const rawReplyTo =
      options?.replyTo === null
        ? undefined
        : options?.replyTo !== undefined
        ? options.replyTo
        : cfg.emailReplyTo || config.EMAIL_REPLY_TO;
    const safeReplyTo = rawReplyTo ? rawReplyTo.replace(/[\r\n]/g, '').trim() : undefined;

    let lastError = 'No active email transport configured.';

    if (cfg.emailProvider !== 'smtp_only' && cfg.resendApiKey) {
      try {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfg.resendApiKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            from: safeFrom,
            to: safeTo,
            subject: safeSubject,
            text,
            ...(safeReplyTo ? { reply_to: safeReplyTo } : {}),
            ...(html ? { html } : {})
          }),
          signal: AbortSignal.timeout(10000)
        });

        if (res.ok) {
          logger.info('email.sent', { provider: 'resend' });
          return { ok: true, provider: 'resend' };
        }
        const errorData = await res.json().catch(() => ({} as any));
        lastError = errorData?.message || res.statusText || `Resend HTTP ${res.status}`;
        logger.warn('email.provider_error', { provider: 'resend', error: lastError });
      } catch (err: any) {
        lastError = err.message || 'Resend request error';
        logger.warn('email.provider_error', { provider: 'resend', error: lastError });
      }
    }

    if (cfg.emailProvider !== 'resend_only') {
      const safeSmtpUser = (cfg.smtpUser || '').replace(/[\r\n"<>]/g, '').trim();
      const transporter = getSmtpTransporter(safeSmtpUser, cfg.smtpPass);
      if (transporter) {
        try {
          await transporter.sendMail({
            from: `"Unbrekt Security" <${safeSmtpUser}>`,
            to: safeTo,
            subject: safeSubject,
            text,
            ...(safeReplyTo ? { replyTo: safeReplyTo } : {}),
            ...(html ? { html } : {})
          });
          logger.info('email.sent', { provider: 'smtp' });
          return { ok: true, provider: 'smtp' };
        } catch (err: any) {
          lastError = err.message || 'Gmail SMTP error';
          logger.error('email.provider_error', { provider: 'smtp', error: lastError });
        }
      }
    }

    return { ok: false, error: lastError };
  };

  const primaryResult = await trySendWithConfig(runtime);
  if (primaryResult.ok) {
    return primaryResult;
  }

  // If Admin override failed and .env has a different active configuration, automatically fall back to .env
  const envDiffers =
    sources.email === 'admin' &&
    envFallback.emailProvider !== 'disabled' &&
    (runtime.emailProvider !== envFallback.emailProvider ||
      runtime.resendApiKey !== envFallback.resendApiKey ||
      runtime.smtpUser !== envFallback.smtpUser ||
      runtime.smtpPass !== envFallback.smtpPass);

  if (envDiffers) {
    logger.warn('email.admin_override_fallback_to_env', {
      primaryError: primaryResult.error
    });
    const fallbackResult = await trySendWithConfig(envFallback);
    if (fallbackResult.ok) {
      return fallbackResult;
    }
  }

  if (runtime.emailProvider === 'disabled') {
    console.warn(`[EMAIL] ${primaryResult.error}`);
  }
  return primaryResult;
}

/** Unified server-side email dispatcher returning boolean success status. */
export async function dispatchEmail(
  to: string,
  subject: string,
  text: string,
  html?: string,
  options?: DispatchEmailOptions
): Promise<boolean> {
  const result = await dispatchEmailDetailed(to, subject, text, html, options);
  return result.ok;
}

function resolveEventCategory(changeEvent: IChangeEvent): 'schema' | 'security' | 'mixed' {
  if (changeEvent.category === 'security' || changeEvent.category === 'mixed') {
    return changeEvent.category;
  }
  const hasSec = changeEvent.changes?.some(
    (c: any) => c.category === 'security' || c.kind === 'tool_poisoning_suspected'
  );
  if (hasSec) {
    const hasSchema = changeEvent.changes?.some(
      (c: any) => c.category !== 'security' && c.kind !== 'tool_poisoning_suspected'
    );
    return hasSchema ? 'mixed' : 'security';
  }
  return 'schema';
}

/** Formats the email alert subject and plaintext message body. */
export function renderAlert(
  projectName: string,
  depName: string,
  changeEvent: IChangeEvent
): AlertContent {
  const category = resolveEventCategory(changeEvent);
  const subjectPrefix =
    category === 'security'
      ? `[Unbrekt SECURITY ALERT - ${changeEvent.risk.toUpperCase()}] Tool-poisoning risk in ${depName} (${projectName})`
      : category === 'mixed'
      ? `[Unbrekt SECURITY & DRIFT - ${changeEvent.risk.toUpperCase()}] Poisoning & schema drift in ${depName} (${projectName})`
      : `[Unbrekt Alert - ${changeEvent.risk.toUpperCase()}] Breaking changes in ${depName} (${projectName})`;

  const changesList = changeEvent.changes
    .map((c: any) => {
      const catTag = c.category === 'security' || c.kind === 'tool_poisoning_suspected' ? 'SECURITY' : 'SCHEMA';
      const pathTag = c.path ? ` (${c.path})` : '';
      return `- [${catTag}][${c.severity.toUpperCase()}] ${c.tool}${pathTag}: ${c.detail}`;
    })
    .join('\n');

  const agentsList = changeEvent.affectedAgents.length > 0
    ? changeEvent.affectedAgents.join(', ')
    : 'None directly mapped';

  const summaryHeadline =
    category === 'security'
      ? 'Unbrekt detected suspected tool poisoning or prompt-injection metadata in your dependency.'
      : category === 'mixed'
      ? 'Unbrekt detected both suspected tool-poisoning security risks and schema drift in your dependency.'
      : 'Unbrekt detected breaking schema changes in your MCP/AI dependency.';

  const recommendedAction =
    category === 'security' || category === 'mixed'
      ? 'Audit or quarantine the flagged tool description/parameter metadata before agents load it, and update schemas where applicable.'
      : 'Update agent prompts, tool schemas, or integration handlers before deployment.';

  const body = `${summaryHeadline}

Project: ${projectName}
Dependency: ${depName}
Category: ${category.toUpperCase()}
Risk Level: ${changeEvent.risk.toUpperCase()} (Confidence: ${changeEvent.confidence}%)
Affected Agents: ${agentsList}

Detected Findings:
${changesList}

Recommended Action:
${recommendedAction}
`;

  return { subject: subjectPrefix, body };
}

/** Dispatches the email alert via configured SMTP/Resend transport. */
export async function sendAlert(
  userEmail: string,
  projectName: string,
  depName: string,
  changeEvent: IChangeEvent
): Promise<void> {
  const runtime = await getEffectiveRuntimeConfig();
  const { subject, body } = renderAlert(projectName, depName, changeEvent);
  const sent = await dispatchEmail(userEmail, subject, body, undefined, {
    from: runtime.emailFrom,
    replyTo: runtime.emailReplyTo
  });
  if (!sent) {
    throw new Error('Failed to deliver email alert via SMTP or Resend.');
  }
}

/** Sends password reset email containing one-time reset link. */
export async function sendPasswordResetEmail(
  userEmail: string,
  resetToken: string
): Promise<void> {
  const runtime = await getEffectiveRuntimeConfig();
  const resetLink = `${config.APP_URL}/reset-password?token=${encodeURIComponent(resetToken)}`;
  const safeResetLinkHtml = escapeHtml(resetLink);
  const subject = '[Unbrekt] Password Reset Request';
  const body = `You requested a password reset for your Unbrekt account.

Click the following link to reset your password (valid for 30 minutes):
${resetLink}

If you did not request this, please ignore this email. Your password will remain unchanged.
`;

  const html = `
    <div style="font-family: monospace, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; background: #F3F1EA; border: 1px solid #DCD8CB; border-radius: 12px; color: #0D0D0C;">
      <h2 style="margin-top: 0; text-transform: uppercase;">Unbrekt Password Reset</h2>
      <p>You requested a password reset for your Unbrekt account.</p>
      <p style="margin: 24px 0;">
        <a href="${safeResetLinkHtml}" style="background: #0D0D0C; color: #C8F031; padding: 12px 20px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block;">Reset Password</a>
      </p>
      <p style="font-size: 12px; color: #6B675C;">Or copy this link: <br/>${safeResetLinkHtml}</p>
      <p style="font-size: 12px; color: #6B675C;">This link expires in 30 minutes. If you did not request this, ignore this email.</p>
    </div>
  `;

  const sent = await dispatchEmail(userEmail, subject, body, html, {
    from: runtime.emailNoreplyFrom,
    replyTo: null
  });
  if (!sent) {
    throw new Error('Failed to dispatch password reset email. Please verify email configuration.');
  }
}

/** Sends 6-digit signup OTP verification email via Gmail SMTP or Resend. Never leaks OTP in response. */
export async function sendSignupOtpEmail(
  userEmail: string,
  otpCode: string,
  userName?: string
): Promise<void> {
  const runtime = await getEffectiveRuntimeConfig();
  const cleanName = (userName || '').replace(/[\r\n]/g, ' ').trim();
  const greeting = cleanName ? `Hello ${cleanName},` : 'Hello,';
  const safeGreetingHtml = escapeHtml(greeting);
  const safeOtpHtml = escapeHtml(otpCode);
  const subject = `[Unbrekt] Your Verification Code: ${otpCode}`;
  const body = `${greeting}

Your 6-digit verification code to complete your Unbrekt account registration is:

${otpCode}

This code will expire in 10 minutes. If you did not request this, please ignore this email.

Best regards,
Unbrekt Security Team
`;

  const html = `
    <div style="font-family: monospace, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; background: #F3F1EA; border: 1px solid #DCD8CB; border-radius: 12px; color: #0D0D0C;">
      <h2 style="margin-top: 0; text-transform: uppercase;">Verify Your Unbrekt Account</h2>
      <p>${safeGreetingHtml}</p>
      <p>Use the following 6-digit verification code to complete your registration:</p>
      <div style="background: #0D0D0C; color: #C8F031; font-size: 28px; font-weight: bold; letter-spacing: 8px; text-align: center; padding: 16px; border-radius: 8px; margin: 20px 0;">
        ${safeOtpHtml}
      </div>
      <p style="font-size: 12px; color: #6B675C;">This code expires in 10 minutes. Never share this code with anyone.</p>
    </div>
  `;

  const sent = await dispatchEmail(userEmail, subject, body, html, {
    from: runtime.emailNoreplyFrom,
    replyTo: null
  });
  if (!sent) {
    throw new Error('Failed to send verification code email. Please verify your email address.');
  }
}

/** Dispatches a non-blocking security alert email when an account is temporarily locked by brute-force protection. */
export async function sendAccountLockoutAlertEmail(
  userEmail: string,
  clientIp?: string,
  reason = 'multiple invalid sign-in attempts'
): Promise<void> {
  const runtime = await getEffectiveRuntimeConfig();
  const safeReason = escapeHtml(reason);
  const safeIp = escapeHtml(clientIp || 'Unknown IP');
  const subject = '[Unbrekt Security Alert] Temporary 15-Minute Account Lockout';
  const body = `Security Notice for ${userEmail}\n\nYour Unbrekt account was temporarily locked for 15 minutes due to ${reason}.\nSource IP: ${clientIp || 'Unknown'}\nTime (UTC): ${new Date().toISOString()}\n\nIf this was not you, we strongly recommend resetting your password and enabling Authenticator 2FA in Workspace Settings.\n`;

  const html = `
    <div style="font-family: monospace, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; background: #F3F1EA; border: 1px solid #DCD8CB; border-radius: 12px; color: #0D0D0C;">
      <h2 style="margin-top: 0; color: #D8341B; text-transform: uppercase;">Security Lockout Triggered</h2>
      <p>Your Unbrekt account was temporarily locked for <strong>15 minutes</strong> due to ${safeReason}.</p>
      <p style="font-size: 12px; color: #6B675C;">
        <strong>Source IP:</strong> ${safeIp}<br/>
        <strong>Timestamp (UTC):</strong> ${new Date().toISOString()}
      </p>
      <p style="font-size: 12px; color: #0D0D0C;">
        If this activity was not authorized by you, reset your password immediately and enable <strong>Authenticator 2FA</strong> in Settings.
      </p>
    </div>
  `;

  await dispatchEmail(userEmail, subject, body, html, {
    from: runtime.emailNoreplyFrom,
    replyTo: runtime.emailReplyTo
  }).catch(() => {});
}

/** Dispatches a formatted Slack Block Kit alert to the specified webhook URL. */
export async function sendSlackAlert(
  webhookUrl: string,
  projectName: string,
  depName: string,
  changeEvent: IChangeEvent
): Promise<boolean> {
  if (!webhookUrl) return false;

  const severityColor =
    changeEvent.risk === 'critical'
      ? '#D8341B'
      : changeEvent.risk === 'high'
      ? '#E56D00'
      : '#1F5A3A';

  const safeProjectName = sanitizeSlackText(projectName, 120);
  const safeDepName = sanitizeSlackText(depName, 120);
  const agentsList =
    changeEvent.affectedAgents.length > 0
      ? changeEvent.affectedAgents.slice(0, 20).map((a) => `\`${sanitizeSlackText(a, 80)}\``).join(', ')
      : '_None directly mapped_';

  const category = resolveEventCategory(changeEvent);
  const headerText =
    category === 'security'
      ? `🛡️ Security Alert (Poisoning): ${safeDepName}`
      : category === 'mixed'
      ? `🚨 Security & Schema Drift: ${safeDepName}`
      : `🚨 Schema Drift Detected: ${safeDepName}`;

  const fallbackText =
    category === 'security'
      ? `[Unbrekt SECURITY ALERT - ${changeEvent.risk.toUpperCase()}] Tool-poisoning risk in ${safeDepName} (${safeProjectName})`
      : `[Unbrekt Alert - ${changeEvent.risk.toUpperCase()}] Contract drift in ${safeDepName} (${safeProjectName})`;

  const changesList = changeEvent.changes
    .slice(0, 15)
    .map((c: any) => {
      const catTag = c.category === 'security' || c.kind === 'tool_poisoning_suspected' ? 'SECURITY' : 'SCHEMA';
      const pathTag = c.path ? ` (${sanitizeSlackText(c.path, 80)})` : '';
      return `• *[${catTag}][${String(c.severity || 'medium').toUpperCase()}]* \`${sanitizeSlackText(c.tool, 80)}${pathTag}\`: ${sanitizeSlackText(c.detail, 240)}`;
    })
    .join('\n') || '_No change details recorded._';

  const payload = {
    text: fallbackText,
    attachments: [
      {
        color: severityColor,
        blocks: [
          {
            type: 'header',
            text: {
              type: 'plain_text',
              text: headerText.slice(0, 150),
              emoji: true
            }
          },
          {
            type: 'section',
            fields: [
              {
                type: 'mrkdwn',
                text: `*Project:*\n${safeProjectName}`
              },
              {
                type: 'mrkdwn',
                text: `*Risk Level:*\n\`${changeEvent.risk.toUpperCase()}\` (${changeEvent.confidence}% confidence)`
              },
              {
                type: 'mrkdwn',
                text: `*Affected Agents:*\n${agentsList}`
              },
              {
                type: 'mrkdwn',
                text: `*Category:*\n\`${category.toUpperCase()}\``
              }
            ]
          },
          {
            type: 'section',
            text: {
              type: 'mrkdwn',
              text: `*Detected Tool Findings:*\n${changesList}`
            }
          },
          {
            type: 'context',
            elements: [
              {
                type: 'mrkdwn',
                text: '🛡️ *Unbrekt Guard v2.1* · MCP Contract Drift, Poisoning & Canary Surveillance'
              }
            ]
          }
        ]
      }
    ]
  };

  try {
    await validateSafeSlackWebhookUrlAsync(webhookUrl);
    const res = await safePinnedRequest(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      timeoutMs: 10000,
      blockPrivate: true
    });

    if (res.status >= 200 && res.status < 300) {
      console.log(`[SLACK] Alert delivered successfully to webhook`);
      return true;
    }
    console.warn(`[SLACK] Webhook returned status ${res.status}: ${res.statusText}`);
    return false;
  } catch (err: any) {
    console.warn(`[SLACK] Webhook delivery failed: ${err.message}`);
    return false;
  }
}

/** Sends a test ping to verify a Slack webhook URL is active and valid. */
export async function sendSlackTestNotification(webhookUrl: string, projectName: string): Promise<boolean> {
  if (!webhookUrl) return false;

  const payload = {
    text: `✅ Unbrekt Slack Integration Connected for ${projectName}`,
    attachments: [
      {
        color: '#C8F031',
        blocks: [
          {
            type: 'section',
            text: {
              type: 'mrkdwn',
              text: `*Unbrekt Alert Channel Connected*\nProject *${projectName}* is now broadcasting breaking MCP schema drift and agent impact alerts directly to this channel.`
            }
          }
        ]
      }
    ]
  };

  try {
    await validateSafeSlackWebhookUrlAsync(webhookUrl);
    const res = await safePinnedRequest(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      timeoutMs: 10000,
      blockPrivate: true
    });
    return res.status >= 200 && res.status < 300;
  } catch (err: any) {
    console.warn(`[SLACK TEST] Failed: ${err.message}`);
    return false;
  }
}

