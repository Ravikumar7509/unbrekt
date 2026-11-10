import nodemailer from 'nodemailer';
import { validateSafeTargetUrl } from '@unbrekt/core';
import { config } from '../config.js';
import type { IChangeEvent } from '../models/ChangeEvent.js';

export interface AlertContent {
  subject: string;
  body: string;
}

/** Validates that a Slack or outbound webhook URL is safe against SSRF and uses HTTPS. */
export function validateSafeSlackWebhookUrl(webhookUrl: string): URL {
  const parsed = validateSafeTargetUrl(webhookUrl);
  const host = parsed.hostname.toLowerCase();

  if (
    parsed.protocol !== 'https:' &&
    !(config.NODE_ENV !== 'production' && (host === 'localhost' || host === '127.0.0.1'))
  ) {
    throw new Error('Slack Webhook URL must use HTTPS.');
  }

  // Block internal/private ranges unconditionally for webhooks even in development unless explicitly hooks.slack.com
  const isPrivateHost =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);

  if (isPrivateHost) {
    throw new Error('Private or loopback addresses are not permitted for Slack webhooks.');
  }

  return parsed;
}

/** Creates a Gmail SMTP transporter if SMTP_USER and SMTP_PASS are configured. */
function getSmtpTransporter() {
  if (!config.SMTP_USER || !config.SMTP_PASS) return null;
  return nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: config.SMTP_USER.trim(),
      pass: config.SMTP_PASS.replace(/\s+/g, '')
    }
  });
}

/** Unified server-side email dispatcher supporting Gmail SMTP (Nodemailer) and Resend API. */
export async function dispatchEmail(
  to: string,
  subject: string,
  text: string,
  html?: string
): Promise<boolean> {
  const safeTo = to.replace(/[\r\n]/g, '').trim();
  const safeSubject = subject.replace(/[\r\n]/g, ' ').trim();
  // 1. Primary: Gmail SMTP via App Password (works for any recipient without custom domain)
  const transporter = getSmtpTransporter();
  if (transporter) {
    try {
      await transporter.sendMail({
        from: `"Unbrekt Security" <${config.SMTP_USER}>`,
        to: safeTo,
        subject: safeSubject,
        text,
        ...(html ? { html } : {})
      });
      console.log(`[EMAIL] Sent via Gmail SMTP to ${safeTo}`);
      return true;
    } catch (err: any) {
      console.error(`[EMAIL] Gmail SMTP error: ${err.message}`);
    }
  }

  // 2. Secondary: Resend API if configured
  if (config.RESEND_API_KEY) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.RESEND_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: config.EMAIL_FROM || 'onboarding@resend.dev',
          to,
          subject,
          text,
          ...(html ? { html } : {})
        })
      });

      if (res.ok) {
        console.log(`[EMAIL] Sent via Resend to ${to}`);
        return true;
      }
      const errorData = await res.json().catch(() => ({} as any));
      console.warn(
        `[EMAIL] Resend API responded with error: ${errorData?.message || res.statusText}`
      );
    } catch (err: any) {
      console.warn(`[EMAIL] Resend error: ${err.message}`);
    }
  }

  return false;
}

/** Formats the email alert subject and plaintext message body. */
export function renderAlert(
  projectName: string,
  depName: string,
  changeEvent: IChangeEvent
): AlertContent {
  const subject = `[Unbrekt Alert - ${changeEvent.risk.toUpperCase()}] Breaking changes in ${depName} (${projectName})`;

  const changesList = changeEvent.changes
    .map((c) => `- [${c.severity.toUpperCase()}] ${c.tool}: ${c.detail}`)
    .join('\n');

  const agentsList = changeEvent.affectedAgents.length > 0
    ? changeEvent.affectedAgents.join(', ')
    : 'None directly mapped';

  const body = `Unbrekt detected breaking changes in your MCP dependency.

Project: ${projectName}
Dependency: ${depName}
Risk Level: ${changeEvent.risk.toUpperCase()} (Confidence: ${changeEvent.confidence}%)
Affected Agents: ${agentsList}

Detected Changes:
${changesList}

Recommended Action:
Update agent prompts, tool schemas, or integration handlers before deployment.
`;

  return { subject, body };
}

/** Dispatches the email alert via configured SMTP/Resend transport. */
export async function sendAlert(
  userEmail: string,
  projectName: string,
  depName: string,
  changeEvent: IChangeEvent
): Promise<void> {
  const { subject, body } = renderAlert(projectName, depName, changeEvent);
  const sent = await dispatchEmail(userEmail, subject, body);
  if (!sent) {
    throw new Error('Failed to deliver email alert via SMTP or Resend.');
  }
}

/** Sends password reset email containing one-time reset link. */
export async function sendPasswordResetEmail(
  userEmail: string,
  resetToken: string
): Promise<void> {
  const resetLink = `${config.APP_URL}/reset-password?token=${resetToken}`;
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
        <a href="${resetLink}" style="background: #0D0D0C; color: #C8F031; padding: 12px 20px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block;">Reset Password</a>
      </p>
      <p style="font-size: 12px; color: #6B675C;">Or copy this link: <br/>${resetLink}</p>
      <p style="font-size: 12px; color: #6B675C;">This link expires in 30 minutes. If you did not request this, ignore this email.</p>
    </div>
  `;

  const sent = await dispatchEmail(userEmail, subject, body, html);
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
  const greeting = userName ? `Hello ${userName},` : 'Hello,';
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
      <p>${greeting}</p>
      <p>Use the following 6-digit verification code to complete your registration:</p>
      <div style="background: #0D0D0C; color: #C8F031; font-size: 28px; font-weight: bold; letter-spacing: 8px; text-align: center; padding: 16px; border-radius: 8px; margin: 20px 0;">
        ${otpCode}
      </div>
      <p style="font-size: 12px; color: #6B675C;">This code expires in 10 minutes. Never share this code with anyone.</p>
    </div>
  `;

  const sent = await dispatchEmail(userEmail, subject, body, html);
  if (!sent) {
    throw new Error('Failed to send verification code email. Please verify your email address.');
  }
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

  const agentsList =
    changeEvent.affectedAgents.length > 0
      ? changeEvent.affectedAgents.map((a) => `\`${a}\``).join(', ')
      : '_None directly mapped_';

  const changesList = changeEvent.changes
    .map((c) => `• *[${c.severity.toUpperCase()}]* \`${c.tool}\`: ${c.detail}`)
    .join('\n');

  const payload = {
    text: `[Unbrekt Alert - ${changeEvent.risk.toUpperCase()}] Breaking changes in ${depName} (${projectName})`,
    attachments: [
      {
        color: severityColor,
        blocks: [
          {
            type: 'header',
            text: {
              type: 'plain_text',
              text: `🚨 Schema Drift Detected: ${depName}`,
              emoji: true
            }
          },
          {
            type: 'section',
            fields: [
              {
                type: 'mrkdwn',
                text: `*Project:*\n${projectName}`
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
                text: `*Status:*\nActive Drift`
              }
            ]
          },
          {
            type: 'section',
            text: {
              type: 'mrkdwn',
              text: `*Detected Tool Changes:*\n${changesList}`
            }
          },
          {
            type: 'context',
            elements: [
              {
                type: 'mrkdwn',
                text: '🛡️ *Unbrekt AgentGuard* · Continuous MCP Schema Surveillance'
              }
            ]
          }
        ]
      }
    ]
  };

  try {
    validateSafeSlackWebhookUrl(webhookUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal: controller.signal
      });

      if (res.ok) {
        console.log(`[SLACK] Alert delivered successfully to webhook`);
        return true;
      }
      console.warn(`[SLACK] Webhook returned status ${res.status}: ${res.statusText}`);
      return false;
    } finally {
      clearTimeout(timer);
    }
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
    validateSafeSlackWebhookUrl(webhookUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal: controller.signal
      });
      return res.ok;
    } finally {
      clearTimeout(timer);
    }
  } catch (err: any) {
    console.warn(`[SLACK TEST] Failed: ${err.message}`);
    return false;
  }
}

