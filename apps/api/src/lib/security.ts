import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { config } from '../config.js';
import { Project, type IProject, type WorkspaceRole } from '../models/Project.js';
import { decryptToken, encryptToken } from './crypto.js';

export type { WorkspaceRole };

export const WORKSPACE_ROLE_RANK: Record<WorkspaceRole, number> = {
  viewer: 1,
  editor: 2,
  admin: 3,
  owner: 4
};

/** Builds a MongoDB filter matching projects owned by `userId` OR shared via `members`. */
export function buildAccessibleProjectFilter(userId: string): Record<string, any> {
  return { $or: [{ userId }, { 'members.userId': userId }] };
}

/** Resolves caller's effective role on a project, or null if not owner or team member. */
export function resolveProjectCallerRole(
  project: { userId?: any; members?: Array<{ userId?: any; role?: string }> } | null | undefined,
  userId: string
): WorkspaceRole | null {
  if (!project) return null;
  if (!project.userId || String(project.userId) === String(userId)) {
    return 'owner';
  }
  const member = Array.isArray(project.members)
    ? project.members.find((m) => String(m?.userId) === String(userId))
    : undefined;
  if (member && (member.role === 'admin' || member.role === 'editor' || member.role === 'viewer')) {
    return member.role;
  }
  return null;
}

export function hasMinimumWorkspaceRole(role: WorkspaceRole, minRole: WorkspaceRole): boolean {
  return WORKSPACE_ROLE_RANK[role] >= WORKSPACE_ROLE_RANK[minRole];
}

/** Validates strict 24-character hex MongoDB ObjectId format. */
export function isValidObjectId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[a-fA-F0-9]{24}$/.test(value) &&
    mongoose.Types.ObjectId.isValid(value)
  );
}

/** Prevents leaking internal Mongoose/driver/stack messages in production 500 responses while preserving explicit user-safe error classes. */
export function safeErrorMessage(err: unknown, fallback: string): string {
  if ((err as any)?.isUserSafe === true && typeof (err as any)?.message === 'string' && (err as any).message.trim()) {
    return (err as any).message.trim();
  }
  if (config.NODE_ENV === 'production') {
    return fallback;
  }
  const msg = (err as any)?.message;
  return typeof msg === 'string' && msg.trim() ? msg : fallback;
}

/** Escapes special HTML characters before interpolating untrusted values into HTML email bodies. */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/\//g, '&#x2F;');
}

/** Constant-time string comparison via SHA-256 digests so lengths never leak timing info. */
export function timingSafeCompareStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export type ProjectAccessResult =
  | { ok: true; project: IProject; role: WorkspaceRole }
  | { ok: false; status: 403 | 404; error: string };

/**
 * Verifies project existence, team membership, and minimum workspace RBAC role.
 * Returns 404 for invalid formats, non-existent IDs, and non-member users (anti-enumeration),
 * and 403 when an authenticated member lacks sufficient permissions (e.g. `viewer` on a write route).
 */
export async function verifyProjectOwnership(
  projectId: unknown,
  userId: string,
  minRole: WorkspaceRole = 'viewer'
): Promise<ProjectAccessResult> {
  if (!isValidObjectId(projectId)) {
    return { ok: false, status: 404, error: 'Project not found.' };
  }

  const project = await Project.findOne({
    _id: projectId,
    $or: [{ userId }, { 'members.userId': userId }]
  });
  if (!project) {
    return { ok: false, status: 404, error: 'Project not found.' };
  }

  const role = resolveProjectCallerRole(project, userId);
  if (!role) {
    return { ok: false, status: 404, error: 'Project not found.' };
  }

  if (!hasMinimumWorkspaceRole(role, minRole)) {
    return {
      ok: false,
      status: 403,
      error: `Insufficient workspace permissions (${role} cannot perform this action; requires ${minRole}).`
    };
  }

  return { ok: true, project, role };
}

const ENCRYPTED_FORMAT_REGEX = /^[a-f0-9]{24}:[a-f0-9]{32}:[a-f0-9]+$/i;

/** Encrypts a Slack webhook URL for safe storage in MongoDB (no-op if empty or already encrypted). */
export function encryptWebhookUrl(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (ENCRYPTED_FORMAT_REGEX.test(trimmed)) return trimmed;
  return encryptToken(trimmed);
}

/** Decrypts a stored Slack webhook URL (backward-compatible with legacy plaintext https:// entries). */
export function decryptWebhookUrl(stored?: string | null): string {
  const trimmed = (stored || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  try {
    return decryptToken(trimmed).trim();
  } catch {
    return '';
  }
}

/** Returns a safe masked representation of a Slack webhook URL so secrets are never leaked in JSON responses. */
export function maskSlackWebhook(storedOrPlain?: string | null): string {
  const plain = decryptWebhookUrl(storedOrPlain);
  if (!plain) return '';
  const suffix = plain.slice(-4);
  try {
    const parsed = new URL(plain);
    return `${parsed.origin}/services/••••${suffix}`;
  } catch {
    return `https://hooks.slack.com/••••${suffix}`;
  }
}

/** Returns true when client submits back the masked placeholder unchanged. */
export function isMaskedWebhookPlaceholder(value?: string | null): boolean {
  if (!value) return false;
  return value.includes('••••') || value.includes('****');
}

/** Masks webhook recipient values in alert logs when channel is Slack. */
export function maskAlertRecipient(channel: string, recipient: string): string {
  if (channel === 'slack') {
    return maskSlackWebhook(recipient) || '••••';
  }
  return recipient;
}

/** Sanitizes a Project document/object so raw Slack webhook URLs and GitHub PATs are masked/omitted before sending to clients. */
export function sanitizeProjectForResponse<
  T extends { slackWebhookUrl?: string; encryptedGithubToken?: string; toObject?: () => any }
>(proj: T, callerUserId?: string): any {
  const plain = typeof proj.toObject === 'function' ? proj.toObject() : { ...proj };
  const rawWebhook = (plain.slackWebhookUrl || '').trim();
  const rawGithubToken = (plain.encryptedGithubToken || '').trim();
  delete plain.encryptedGithubToken;

  let githubTokenMasked = '';
  if (rawGithubToken) {
    try {
      const decrypted = decryptToken(rawGithubToken);
      githubTokenMasked = decrypted.length >= 4 ? `ghp_••••${decrypted.slice(-4)}` : 'ghp_••••';
    } catch {
      githubTokenMasked = 'ghp_••••';
    }
  }

  const callerRole = callerUserId
    ? resolveProjectCallerRole(plain, callerUserId) || 'viewer'
    : undefined;

  return {
    ...plain,
    slackWebhookUrl: maskSlackWebhook(rawWebhook),
    hasSlackWebhook: Boolean(rawWebhook),
    hasGithubToken: Boolean(rawGithubToken),
    githubAuthMode: plain.githubAuthMode === 'app' ? 'app' : 'pat',
    membersCount: Array.isArray(plain.members) ? plain.members.length : 0,
    ...(callerRole ? { callerRole } : {}),
    ...(githubTokenMasked ? { githubToken: githubTokenMasked } : { githubToken: '' })
  };
}

/** Sanitizes a Dependency document/object so encrypted Bearer tokens and OAuth secrets are never exposed to clients. */
export function sanitizeDependencyForResponse<T extends { toObject?: () => any }>(dep: T): any {
  const plain = typeof dep?.toObject === 'function' ? dep.toObject() : { ...dep };
  const hasAuthToken = Boolean(plain.encryptedAuthToken);
  const hasOAuthAccessToken = Boolean(plain.encryptedOAuthAccessToken);
  const hasOAuthRefreshToken = Boolean(plain.encryptedOAuthRefreshToken);
  delete plain.encryptedAuthToken;
  delete plain.encryptedOAuthAccessToken;
  delete plain.encryptedOAuthRefreshToken;

  let sanitizedOAuthConfig: Record<string, any> | undefined;
  if (plain.oauthConfig && typeof plain.oauthConfig === 'object') {
    const { encryptedClientSecret, ...rest } = plain.oauthConfig;
    sanitizedOAuthConfig = {
      ...rest,
      hasClientSecret: Boolean(encryptedClientSecret)
    };
  }

  return {
    ...plain,
    authType: plain.authType || (hasAuthToken ? 'bearer' : 'none'),
    hasAuthToken,
    hasOAuthAccessToken,
    hasOAuthRefreshToken,
    ...(sanitizedOAuthConfig ? { oauthConfig: sanitizedOAuthConfig } : {})
  };
}
