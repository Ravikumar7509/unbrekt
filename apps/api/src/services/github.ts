import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import type { MCPTool } from '@unbrekt/core';
import { config } from '../config.js';
import { decryptToken } from '../lib/crypto.js';
import type { IChangeEvent } from '../models/ChangeEvent.js';
import type { IProject } from '../models/Project.js';
import type { IDependency } from '../models/Dependency.js';
import { OAuthCode } from '../models/OAuthCode.js';

const installationTokenCache = new Map<number, { token: string; expiresAtMs: number }>();
const consumedGithubAppNonces = new Map<string, number>();

/** Normalizes multiline PEM private keys supplied with literal `\n` escapes in .env variables. */
export function normalizeGithubPrivateKey(raw?: string): string {
  return (raw || '').replace(/\\n/g, '\n').trim();
}

/** Returns true when optional GitHub App credentials (ID + PEM key) are configured on this server. */
export function isGithubAppConfigured(): boolean {
  return Boolean(
    (config.GITHUB_APP_ID || '').trim() &&
      normalizeGithubPrivateKey(config.GITHUB_APP_PRIVATE_KEY)
  );
}

function encodeBase64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/** Generates a short-lived RS256 GitHub App JWT signed with the configured RSA private key. */
export function createGithubAppJwt(
  appIdOverride?: string,
  privateKeyOverride?: string
): string {
  const appId = (appIdOverride || config.GITHUB_APP_ID || '').trim();
  const privateKey = normalizeGithubPrivateKey(privateKeyOverride || config.GITHUB_APP_PRIVATE_KEY);
  if (!appId || !privateKey) {
    throw new Error('GitHub App credentials (GITHUB_APP_ID / GITHUB_APP_PRIVATE_KEY) are not configured.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = encodeBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = encodeBase64Url(
    JSON.stringify({
      iat: nowSec - 60,
      exp: nowSec + 540,
      iss: appId
    })
  );
  const signingInput = `${header}.${payload}`;
  const signature = crypto.createSign('RSA-SHA256').update(signingInput, 'utf8').sign(privateKey);
  return `${signingInput}.${encodeBase64Url(signature)}`;
}

/** Exchanges a GitHub App JWT for a short-lived scoped installation access token (cached until 2 min prior to expiry). */
export async function getGithubAppInstallationToken(
  installationId: number,
  options?: { appId?: string; privateKey?: string; skipCache?: boolean }
): Promise<{ token: string; expiresAt?: string }> {
  if (!Number.isInteger(installationId) || installationId <= 0) {
    throw new Error('Invalid GitHub App installation ID.');
  }

  const useCache = !options?.skipCache && !options?.appId && !options?.privateKey;
  if (useCache) {
    const cached = installationTokenCache.get(installationId);
    if (cached && cached.expiresAtMs - Date.now() > 120_000) {
      return {
        token: cached.token,
        expiresAt: new Date(cached.expiresAtMs).toISOString()
      };
    }
  }

  const appJwt = createGithubAppJwt(options?.appId, options?.privateKey);
  const res = await fetch(
    `https://api.github.com/app/installations/${encodeURIComponent(String(installationId))}/access_tokens`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${appJwt}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'Unbrekt-Security-API'
      },
      signal: AbortSignal.timeout(10_000)
    }
  );

  const data = (await res.json().catch(() => ({}))) as {
    token?: string;
    expires_at?: string;
    message?: string;
  };
  if (!res.ok || !data.token) {
    throw new Error(
      data.message || `Failed to obtain GitHub App installation token (HTTP ${res.status}).`
    );
  }

  const expiresAtMs = data.expires_at
    ? new Date(data.expires_at).getTime()
    : Date.now() + 55 * 60 * 1000;
  if (useCache && Number.isFinite(expiresAtMs)) {
    installationTokenCache.set(installationId, { token: data.token, expiresAtMs });
  }

  return { token: data.token, expiresAt: data.expires_at };
}

/** Verifies GitHub webhook `X-Hub-Signature-256` HMAC-SHA256 digest in constant time. */
export function verifyGithubWebhookSignature(
  rawBody: Buffer,
  signatureHeader?: string,
  secretOverride?: string
): boolean {
  const secret = (secretOverride || config.GITHUB_APP_WEBHOOK_SECRET || '').trim();
  if (!secret || !signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const providedHex = signatureHeader.slice(7).trim();
  if (!/^[a-f0-9]{64}$/i.test(providedHex)) {
    return false;
  }
  const expectedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return crypto.timingSafeEqual(
    Buffer.from(providedHex.toLowerCase(), 'hex'),
    Buffer.from(expectedHex.toLowerCase(), 'hex')
  );
}

/** Signs short-lived CSRF/ownership state bound to (projectId, userId) for GitHub App install redirects. */
export function signGithubAppSetupState(payload: {
  projectId: string;
  userId: string;
}): string {
  return jwt.sign(
    {
      purpose: 'gh_app_install',
      projectId: payload.projectId,
      userId: payload.userId,
      nonce: crypto.randomBytes(12).toString('hex')
    },
    config.JWT_SECRET,
    { expiresIn: '15m' }
  );
}

/** Verifies and decodes a GitHub App installation state JWT. Returns null if expired or tampered. */
export function verifyGithubAppSetupState(
  token: string
): { projectId: string; userId: string; nonce: string } | null {
  try {
    const decoded = jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'] }) as any;
    if (
      decoded?.purpose !== 'gh_app_install' ||
      typeof decoded?.projectId !== 'string' ||
      typeof decoded?.userId !== 'string' ||
      typeof decoded?.nonce !== 'string' ||
      decoded.nonce.trim().length < 16
    ) {
      return null;
    }
    return {
      projectId: decoded.projectId,
      userId: decoded.userId,
      nonce: decoded.nonce.trim()
    };
  } catch {
    return null;
  }
}

/**
 * Atomically marks a GitHub App installation state nonce as consumed (single-use within 15m TTL).
 * Returns true if fresh and now consumed, false if replayed.
 */
export async function consumeGithubAppSetupNonce(
  nonce: string,
  userId: string
): Promise<boolean> {
  const normalizedNonce = nonce.trim();
  if (!normalizedNonce) return false;

  const now = Date.now();
  for (const [key, exp] of consumedGithubAppNonces.entries()) {
    if (exp <= now) consumedGithubAppNonces.delete(key);
  }
  if (consumedGithubAppNonces.size > 10000) {
    consumedGithubAppNonces.clear();
  }

  const nonceHash = crypto.createHash('sha256').update(normalizedNonce, 'utf8').digest('hex');
  if (consumedGithubAppNonces.has(nonceHash)) {
    return false;
  }

  const expiresAtMs = now + 15 * 60 * 1000;
  if (mongoose.connection.readyState === 1 && mongoose.Types.ObjectId.isValid(userId)) {
    try {
      await OAuthCode.create({
        codeHash: `gh_app_state:${nonceHash}`,
        userId: new mongoose.Types.ObjectId(userId),
        expiresAt: new Date(expiresAtMs)
      });
    } catch (err: any) {
      if (err?.code === 11000) {
        consumedGithubAppNonces.set(nonceHash, expiresAtMs);
        return false;
      }
      throw err;
    }
  }

  consumedGithubAppNonces.set(nonceHash, expiresAtMs);
  return true;
}

/** Signs a verified installation setupToken binding an installationId to (projectId, userId). */
export function signGithubAppSetupToken(payload: {
  projectId: string;
  userId: string;
  installationId: number;
}): string {
  return jwt.sign(
    {
      purpose: 'gh_app_verified_setup',
      projectId: payload.projectId,
      userId: payload.userId,
      installationId: payload.installationId
    },
    config.JWT_SECRET,
    { expiresIn: '15m' }
  );
}

/** Verifies a signed setupToken proving GitHub App installation ownership for (projectId, userId, installationId). */
export function verifyGithubAppSetupToken(
  token: string,
  expected: { projectId: string; userId: string; installationId: number }
): boolean {
  try {
    const decoded = jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'] }) as any;
    return (
      decoded?.purpose === 'gh_app_verified_setup' &&
      decoded?.projectId === expected.projectId &&
      decoded?.userId === expected.userId &&
      Number(decoded?.installationId) === expected.installationId
    );
  } catch {
    return false;
  }
}

/** Fetches metadata for a GitHub App installation using App JWT. Returns null when unreachable/not found. */
export async function getGithubAppInstallationMetadata(installationId: number): Promise<{
  id: number;
  account?: { id?: number; login?: string; type?: string };
  repositorySelection?: 'all' | 'selected';
} | null> {
  if (!Number.isInteger(installationId) || installationId <= 0 || !isGithubAppConfigured()) {
    return null;
  }
  try {
    const appJwt = createGithubAppJwt();
    const res = await fetch(
      `https://api.github.com/app/installations/${encodeURIComponent(String(installationId))}`,
      {
        headers: {
          Authorization: `Bearer ${appJwt}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'Unbrekt-Security-API'
        },
        signal: AbortSignal.timeout(8000)
      }
    );
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as any;
    if (!data || !Number(data.id)) return null;
    return {
      id: Number(data.id),
      account: data.account
        ? {
            id: typeof data.account.id === 'number' ? data.account.id : Number(data.account.id),
            login: typeof data.account.login === 'string' ? data.account.login : undefined,
            type: typeof data.account.type === 'string' ? data.account.type : undefined
          }
        : undefined,
      repositorySelection: data.repository_selection
    };
  } catch {
    return null;
  }
}

/**
 * Verifies whether a GitHub App installation is actually installed/authorized on a given `owner/repo`.
 * Returns `true` if authorized, `false` if definitively unauthorized/mismatch, or `null` if network error.
 */
export async function verifyGithubAppInstallationRepoAccess(
  installationId: number,
  repoSlug: string
): Promise<boolean | null> {
  const parsed = validateGithubRepoSlug(repoSlug);
  if (!parsed || !Number.isInteger(installationId) || installationId <= 0 || !isGithubAppConfigured()) {
    return false;
  }
  try {
    const appJwt = createGithubAppJwt();
    const res = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repoName)}/installation`,
      {
        headers: {
          Authorization: `Bearer ${appJwt}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'Unbrekt-Security-API'
        },
        signal: AbortSignal.timeout(8000)
      }
    );
    if (res.status === 404 || res.status === 403) {
      return false;
    }
    if (!res.ok) {
      return null;
    }
    const data = (await res.json().catch(() => null)) as any;
    return Number(data?.id) === installationId;
  } catch {
    return null;
  }
}

/** Verifies whether a Personal Access Token has push or admin permissions on `owner/repo`. */
export async function verifyGithubPatRepoPushAccess(
  patToken: string,
  repoSlug: string
): Promise<boolean> {
  const parsed = validateGithubRepoSlug(repoSlug);
  const clean = (patToken || '').trim();
  if (!parsed || !clean) return false;
  try {
    const res = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repoName)}`,
      {
        headers: {
          Authorization: `Bearer ${clean}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'Unbrekt-Security-API'
        },
        signal: AbortSignal.timeout(8000)
      }
    );
    if (!res.ok) return false;
    const data = (await res.json().catch(() => null)) as any;
    return Boolean(
      data?.permissions?.admin ||
        data?.permissions?.maintain ||
        data?.permissions?.push
    );
  } catch {
    return false;
  }
}

/** Resolves the effective GitHub API token for a project (explicit override > GitHub App installation > encrypted PAT). */
export async function resolveProjectGithubToken(
  project: Pick<IProject, 'githubAuthMode' | 'githubInstallationId' | 'encryptedGithubToken'>,
  explicitOverride?: string
): Promise<string | undefined> {
  if (explicitOverride && explicitOverride.trim() && !explicitOverride.includes('••••')) {
    return explicitOverride.trim();
  }

  if (
    project.githubAuthMode === 'app' &&
    typeof project.githubInstallationId === 'number' &&
    project.githubInstallationId > 0 &&
    isGithubAppConfigured()
  ) {
    const inst = await getGithubAppInstallationToken(project.githubInstallationId);
    return inst.token;
  }

  if (project.encryptedGithubToken) {
    try {
      const dec = decryptToken(project.encryptedGithubToken);
      if (dec) return dec;
    } catch {
      // Ignore corrupt PAT
    }
  }

  return undefined;
}

export interface PrChangedFileSummary {
  path: string;
  action: 'created' | 'updated';
  summary: string;
}

export interface RepoRemediationFile extends PrChangedFileSummary {
  content: string;
  previousContent?: string;
}

export interface PrResult {
  success: boolean;
  prUrl: string;
  prNumber: number;
  branchName: string;
  title: string;
  patchDiff: string;
  changedFiles?: PrChangedFileSummary[];
  simulated?: boolean;
}

export interface CreateGitHubPrOptions {
  githubToken?: string;
  fromTools?: MCPTool[];
  toTools?: MCPTool[];
  repoSources?: Array<{ path: string; content: string }>;
}

export interface DiscoveredAgentMapping {
  name: string;
  tools: string[];
  sourceFiles: string[];
  confidence: number;
  kind: 'mcp_config' | 'agent_code';
}

export interface RepoDiscoveryResult {
  repo: string;
  defaultBranch: string;
  scannedFiles: string[];
  discoveredAgents: DiscoveredAgentMapping[];
  matchedSources: Array<{ path: string; content: string }>;
  rateLimited?: boolean;
  authRequired?: boolean;
  warning?: string;
}

function diffJsonLines(oldLines: string[], newLines: string[]): string[] {
  let prefix = 0;
  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  ) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix++;
  }

  const out: string[] = [];
  const contextBefore = oldLines.slice(Math.max(0, prefix - 2), prefix);
  for (const line of contextBefore) {
    out.push(` ${line}`);
  }

  const removedSlice = oldLines.slice(prefix, oldLines.length - suffix);
  const addedSlice = newLines.slice(prefix, newLines.length - suffix);

  for (const line of removedSlice) {
    out.push(`-${line}`);
  }
  for (const line of addedSlice) {
    out.push(`+${line}`);
  }

  const contextAfter = oldLines.slice(
    oldLines.length - suffix,
    Math.min(oldLines.length, oldLines.length - suffix + 2)
  );
  for (const line of contextAfter) {
    out.push(` ${line}`);
  }

  if (out.length === 0) {
    for (const line of newLines.slice(0, 20)) {
      out.push(` ${line}`);
    }
  }

  return out;
}

/** Generates a real snapshot-backed unified diff patch for detected contract changes or poisoning risks. */
export function generateUnifiedDiff(
  dependencyName: string,
  changeEvent: IChangeEvent,
  fromTools: MCPTool[] = [],
  toTools: MCPTool[] = []
): string {
  const safeDep = dependencyName.replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 64) || 'dependency';
  const lines: string[] = [
    `--- a/.unbrekt/contracts/${safeDep}.mcp.json`,
    `+++ b/.unbrekt/contracts/${safeDep}.mcp.json`
  ];

  const fromMap = new Map(fromTools.map((t) => [t.name, t]));
  const toMap = new Map(toTools.map((t) => [t.name, t]));
  const toolNames = Array.from(new Set((changeEvent.changes || []).map((c) => c.tool)));

  for (const toolName of toolNames) {
    const toolChanges = (changeEvent.changes || []).filter((c) => c.tool === toolName);
    const oldTool = fromMap.get(toolName);
    const newTool = toMap.get(toolName);

    lines.push(`@@ tool: ${toolName} @@`);
    for (const c of toolChanges) {
      const catTag = c.category === 'security' || c.kind === 'tool_poisoning_suspected' ? 'SECURITY' : 'SCHEMA';
      const pathPart = c.path ? ` (${c.path})` : '';
      lines.push(`# [${catTag}][${c.severity.toUpperCase()}] ${c.detail}${pathPart}`);
    }

    if (oldTool && newTool) {
      const oldLines = JSON.stringify(oldTool, null, 2).split('\n');
      const newLines = JSON.stringify(newTool, null, 2).split('\n');
      lines.push(...diffJsonLines(oldLines, newLines));
    } else if (!oldTool && newTool) {
      for (const line of JSON.stringify(newTool, null, 2).split('\n')) {
        lines.push(`+${line}`);
      }
    } else if (oldTool && !newTool) {
      for (const line of JSON.stringify(oldTool, null, 2).split('\n')) {
        lines.push(`-${line}`);
      }
    } else {
      for (const c of toolChanges) {
        lines.push(`- "${toolName}": { "kind": "${c.kind}", "status": "baseline" }`);
        lines.push(`+ "${toolName}": { "kind": "${c.kind}", "path": ${JSON.stringify(c.path || null)}, "action": "review_required" }`);
      }
    }
  }

  const hasSecurityIssue =
    changeEvent.category === 'security' ||
    changeEvent.category === 'mixed' ||
    (changeEvent.changes || []).some(
      (c) => c.category === 'security' || c.kind === 'tool_poisoning_suspected'
    );

  if (hasSecurityIssue) {
    lines.push('@@ security-quarantine-checklist @@');
    lines.push('# ACTION REQUIRED: Poisoned or prompt-injection metadata detected.');
    lines.push('# Verify upstream MCP maintainer integrity before loading updated tool descriptions into agent prompts.');
  }

  return lines.join('\n');
}

const GITHUB_OWNER_REGEX = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const GITHUB_REPO_NAME_REGEX = /^[A-Za-z0-9_.-]{1,100}$/;

/** Validates GitHub owner/repo slug to prevent API path injection. */
export function validateGithubRepoSlug(rawRepo: string): { owner: string; repoName: string; slug: string } | null {
  const trimmed = rawRepo.trim();
  const parts = trimmed.split('/');
  if (parts.length !== 2) return null;
  const [owner, repoName] = parts;
  if (
    !GITHUB_OWNER_REGEX.test(owner) ||
    !GITHUB_REPO_NAME_REGEX.test(repoName) ||
    repoName === '.' ||
    repoName.includes('..')
  ) {
    return null;
  }
  return { owner, repoName, slug: `${owner}/${repoName}` };
}

function encodeGithubPath(filePath: string): string {
  return filePath
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function sanitizeIdentifier(raw: string, fallback = 'Tool'): string {
  const cleaned = raw
    .replace(/[^a-zA-Z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `T_${cleaned}` : cleaned;
}

function toPascalCase(raw: string, fallback = 'Tool'): string {
  const parts = raw
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1));
  const joined = parts.join('') || fallback;
  return /^[0-9]/.test(joined) ? `Tool${joined}` : joined;
}

function jsonSchemaPropToTs(prop: any, depth = 0): string {
  if (!prop || typeof prop !== 'object' || depth > 4) return 'unknown';
  if (Array.isArray(prop.enum) && prop.enum.length > 0 && prop.enum.length <= 12) {
    return prop.enum
      .map((val: any) => (typeof val === 'string' ? JSON.stringify(val) : String(val)))
      .join(' | ');
  }
  const types = Array.isArray(prop.type) ? prop.type : prop.type ? [prop.type] : [];
  if (types.length > 1) {
    return types
      .map((t: string) => jsonSchemaPropToTs({ ...prop, type: t }, depth + 1))
      .join(' | ');
  }
  const t = types[0];
  if (t === 'string') return 'string';
  if (t === 'number' || t === 'integer') return 'number';
  if (t === 'boolean') return 'boolean';
  if (t === 'null') return 'null';
  if (t === 'array') {
    const itemTs = prop.items ? jsonSchemaPropToTs(prop.items, depth + 1) : 'unknown';
    return itemTs.includes('|') ? `Array<${itemTs}>` : `${itemTs}[]`;
  }
  if (t === 'object' || prop.properties) {
    const props = prop.properties && typeof prop.properties === 'object' ? prop.properties : {};
    const required = new Set<string>(Array.isArray(prop.required) ? prop.required : []);
    const entries = Object.entries(props);
    if (entries.length === 0) return 'Record<string, unknown>';
    const fields = entries.map(([key, schema]) => {
      const safeKey = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
      const opt = required.has(key) ? '' : '?';
      return `${safeKey}${opt}: ${jsonSchemaPropToTs(schema, depth + 1)}`;
    });
    return `{ ${fields.join('; ')} }`;
  }
  return 'unknown';
}

function generateTypescriptContracts(
  dependencyName: string,
  tools: MCPTool[],
  quarantinedTools: Set<string>
): string {
  const safeConst = sanitizeIdentifier(dependencyName, 'Mcp').toUpperCase();
  const lines: string[] = [
    `// Auto-generated by Unbrekt Change Intelligence for "${dependencyName.replace(/\*\//g, '')}"`,
    '// Do not embed untrusted upstream tool descriptions into executable prompts without verification.',
    ''
  ];

  const activeTools = tools.filter((t) => !quarantinedTools.has(t.name));
  const targetTools = activeTools.length > 0 ? activeTools : tools;

  for (const tool of targetTools.slice(0, 60)) {
    const ifaceName = `${toPascalCase(tool.name)}Input`;
    const schema = (tool.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : {}) as Record<string, any>;
    const props = schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
    const required = new Set<string>(Array.isArray(schema.required) ? schema.required : []);
    const entries = Object.entries(props);

    lines.push(`export interface ${ifaceName} {`);
    if (entries.length === 0) {
      lines.push('  [key: string]: unknown;');
    } else {
      for (const [key, propSchema] of entries) {
        const safeKey = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
        const opt = required.has(key) ? '' : '?';
        lines.push(`  ${safeKey}${opt}: ${jsonSchemaPropToTs(propSchema)};`);
      }
    }
    lines.push('}');
    lines.push('');
  }

  const toolNamesList = targetTools.map((t) => JSON.stringify(t.name)).join(', ');
  lines.push(`export const ${safeConst}_TOOL_NAMES = [${toolNamesList}] as const;`);

  if (quarantinedTools.size > 0) {
    const qList = Array.from(quarantinedTools).map((n) => JSON.stringify(n)).join(', ');
    lines.push(`export const ${safeConst}_QUARANTINED_TOOLS = [${qList}] as const;`);
  }

  return `${lines.join('\n')}\n`;
}

/** Builds multi-file remediation artifacts (.mcp.json contract, .d.ts types, security quarantine manifest, and synced source patches). */
export function generateRemediationFiles(params: {
  dependencyName: string;
  changeEvent: IChangeEvent;
  fromTools?: MCPTool[];
  toTools?: MCPTool[];
  repoSources?: Array<{ path: string; content: string }>;
  isSecurityEvent: boolean;
  safePrimaryTool: string;
  uniqueSuffix: string;
}): { files: RepoRemediationFile[]; multiFilePatchDiff: string } {
  const {
    dependencyName,
    changeEvent,
    fromTools = [],
    toTools = [],
    repoSources = [],
    isSecurityEvent,
    safePrimaryTool,
    uniqueSuffix
  } = params;

  const safeDep = dependencyName.replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 64) || 'dependency';
  const existingByPath = new Map(repoSources.map((s) => [s.path, s.content]));
  const files: RepoRemediationFile[] = [];

  const quarantinedTools = new Set<string>(
    (changeEvent.changes || [])
      .filter((c) => c.category === 'security' || c.kind === 'tool_poisoning_suspected')
      .map((c) => c.tool)
  );

  const canonicalTools: MCPTool[] =
    toTools.length > 0
      ? toTools
      : Array.from(new Set((changeEvent.changes || []).map((c) => c.tool))).map((toolName) => ({
          name: toolName,
          description: isSecurityEvent && quarantinedTools.has(toolName)
            ? '[QUARANTINED_BY_UNBREKT]'
            : 'Reviewed MCP contract stub',
          inputSchema: { type: 'object', properties: {} }
        }));

  const mcpContractPath = `.unbrekt/contracts/${safeDep}.mcp.json`;
  const contractPayload = {
    dependency: dependencyName,
    risk: changeEvent.risk,
    category: changeEvent.category || (isSecurityEvent ? 'security' : 'schema'),
    quarantinedTools: Array.from(quarantinedTools),
    tools: canonicalTools.map((t) =>
      quarantinedTools.has(t.name)
        ? {
            name: t.name,
            quarantined: true,
            inputSchema: t.inputSchema || { type: 'object', properties: {} }
          }
        : t
    )
  };
  const mcpContractContent = `${JSON.stringify(contractPayload, null, 2)}\n`;
  files.push({
    path: mcpContractPath,
    action: existingByPath.has(mcpContractPath) ? 'updated' : 'created',
    previousContent: existingByPath.get(mcpContractPath),
    summary: `Canonical MCP tool contract snapshot (${canonicalTools.length} tools)`,
    content: mcpContractContent
  });

  const dtsPath = `.unbrekt/contracts/${safeDep}.d.ts`;
  const dtsContent = generateTypescriptContracts(dependencyName, canonicalTools, quarantinedTools);
  files.push({
    path: dtsPath,
    action: existingByPath.has(dtsPath) ? 'updated' : 'created',
    previousContent: existingByPath.get(dtsPath),
    summary: 'Generated TypeScript input interfaces & allowlisted tool constants',
    content: dtsContent
  });

  if (isSecurityEvent) {
    const quarantinePath = '.unbrekt/security-quarantine.json';
    let mergedQuarantine: Record<string, any> = {};
    const prevQuarantine = existingByPath.get(quarantinePath);
    if (prevQuarantine) {
      try {
        mergedQuarantine = JSON.parse(prevQuarantine);
      } catch {
        mergedQuarantine = {};
      }
    }
    mergedQuarantine[dependencyName] = {
      risk: changeEvent.risk,
      quarantinedTools: Array.from(quarantinedTools),
      findings: (changeEvent.changes || [])
        .filter((c) => c.category === 'security' || c.kind === 'tool_poisoning_suspected')
        .map((c) => ({
          tool: c.tool,
          severity: c.severity,
          path: c.path || null,
          detail: c.detail
        })),
      affectedAgents: changeEvent.affectedAgents || [],
      actionRequired: 'Block quarantined tools from entering agent system prompts until upstream audit completes.'
    };
    files.push({
      path: quarantinePath,
      action: existingByPath.has(quarantinePath) ? 'updated' : 'created',
      previousContent: prevQuarantine,
      summary: `Security quarantine policy blocking ${quarantinedTools.size || 1} untrusted tool(s)`,
      content: `${JSON.stringify(mergedQuarantine, null, 2)}\n`
    });
  }

  // Update annotated source files carrying explicit `@unbrekt-sync:<dep>` region markers without guessing syntax edits
  const startMarker = `// @unbrekt-sync:${safeDep}:start`;
  const endMarker = `// @unbrekt-sync:${safeDep}:end`;
  for (const src of repoSources) {
    if (src.path.startsWith('.unbrekt/')) continue;
    const startIdx = src.content.indexOf(startMarker);
    const endIdx = src.content.indexOf(endMarker);
    if (startIdx !== -1 && endIdx > startIdx) {
      const safeConst = sanitizeIdentifier(safeDep, 'Mcp').toUpperCase();
      const allowedList = canonicalTools
        .filter((t) => !quarantinedTools.has(t.name))
        .map((t) => JSON.stringify(t.name))
        .join(', ');
      const replacementBlock = `${startMarker}\nexport const ${safeConst}_ACTIVE_TOOLS = [${allowedList}] as const;\n${endMarker}`;
      const nextContent =
        src.content.slice(0, startIdx) +
        replacementBlock +
        src.content.slice(endIdx + endMarker.length);
      if (nextContent !== src.content) {
        files.push({
          path: src.path,
          action: 'updated',
          previousContent: src.content,
          summary: `Synced @unbrekt-sync:${safeDep} tool allowlist constants`,
          content: nextContent
        });
      }
    }
  }

  const singlePatch = generateUnifiedDiff(dependencyName, changeEvent, fromTools, toTools);
  const diffSections: string[] = [singlePatch];

  for (const file of files) {
    if (file.path === mcpContractPath) continue;
    const oldLines = (file.previousContent || '').split('\n');
    const newLines = file.content.trimEnd().split('\n');
    diffSections.push(
      `--- ${file.previousContent !== undefined ? `a/${file.path}` : '/dev/null'}\n+++ b/${file.path}\n@@ -1,${file.previousContent !== undefined ? oldLines.length : 0} +1,${newLines.length} @@`
    );
    if (file.previousContent !== undefined) {
      diffSections.push(...diffJsonLines(oldLines, newLines));
    } else {
      for (const l of newLines) {
        diffSections.push(`+${l}`);
      }
    }
  }

  const multiFilePatchDiff = diffSections.join('\n');

  // Always retain the reviewable patch file artifact under .unbrekt/patches/
  files.push({
    path: `.unbrekt/patches/${safePrimaryTool}-${uniqueSuffix}.patch`,
    action: 'created',
    summary: 'Unified contract & security remediation patch artifact',
    content: `${multiFilePatchDiff}\n`
  });

  return { files, multiFilePatchDiff };
}

function escapeRegexLiteral(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function inferAgentNameFromFile(filePath: string, content: string): string {
  const explicitMatch =
    content.match(/(?:agentName|AGENT_NAME)\s*[:=]\s*["'`]([A-Za-z0-9 _.-]{2,48})["'`]/) ||
    content.match(/class\s+([A-Za-z0-9_]{2,48}Agent)\b/) ||
    content.match(/(?:new|create)\s*Agent\s*\(\s*\{\s*name\s*:\s*["'`]([A-Za-z0-9 _.-]{2,48})["'`]/);
  if (explicitMatch?.[1]) {
    return explicitMatch[1].trim();
  }
  const base = filePath.split('/').pop() || 'Agent';
  const stem = base.replace(/\.[^.]+$/, '');
  return stem
    .split(/[-_.]/)
    .filter(Boolean)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join('');
}

const IGNORED_PATH_SEGMENTS = [
  'node_modules/',
  '.git/',
  'dist/',
  'build/',
  '.next/',
  'coverage/',
  '.venv/',
  'venv/',
  '__pycache__/',
  'vendor/',
  '.unbrekt/patches/'
];

function classifyDiscoveryPriority(pathStr: string): number {
  const lower = pathStr.toLowerCase();
  if (IGNORED_PATH_SEGMENTS.some((seg) => lower.includes(seg) || lower.startsWith(seg))) {
    return 0;
  }
  if (
    lower.endsWith('mcp.json') ||
    lower.endsWith('claude_desktop_config.json') ||
    lower.endsWith('cline_mcp_settings.json') ||
    lower.endsWith('mcp-servers.json') ||
    lower.endsWith('mcp.config.json')
  ) {
    return 3;
  }
  const isCodeExt = /\.(?:ts|tsx|js|jsx|mjs|py)$/.test(lower);
  if (!isCodeExt) return 0;
  if (
    /(?:agent|assistant|bot|mcp|tool|workflow|copilot|llm|chain|crew|orchestrat)/.test(lower)
  ) {
    return 2;
  }
  return 1;
}

async function fetchGithubFileText(
  ownerSeg: string,
  repoSeg: string,
  filePath: string,
  ref: string,
  headers: Record<string, string>
): Promise<string | null> {
  const res = await fetch(
    `https://api.github.com/repos/${ownerSeg}/${repoSeg}/contents/${encodeGithubPath(filePath)}?ref=${encodeURIComponent(ref)}`,
    { headers, signal: AbortSignal.timeout(10000) }
  );
  if (!res.ok) return null;
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('application/json') || !contentType) {
    const data = (await res.json().catch(() => null)) as any;
    if (data && typeof data.content === 'string') {
      if (data.encoding === 'base64') {
        return Buffer.from(data.content.replace(/\n/g, ''), 'base64').toString('utf8');
      }
      return data.content;
    }
  }
  return await res.text().catch(() => null);
}

/**
 * Opt-in read-only scanner that inspects MCP configuration files (`mcp.json`, `claude_desktop_config.json`, etc.)
 * and agent source files in a GitHub repository to infer Agent -> Tool blast-radius mappings.
 */
export async function discoverAgentsFromGithubRepo(
  repoSlug: string,
  knownToolNames: string[] = [],
  githubToken?: string
): Promise<RepoDiscoveryResult> {
  const validated = validateGithubRepoSlug(repoSlug);
  if (!validated) {
    throw new Error('Invalid GitHub repository slug. Expected format: owner/repository.');
  }

  const ownerSeg = encodeURIComponent(validated.owner);
  const repoSeg = encodeURIComponent(validated.repoName);
  const ghHeaders: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Unbrekt-Security-API'
  };
  if (githubToken?.trim()) {
    ghHeaders.Authorization = `Bearer ${githubToken.trim()}`;
  }

  const repoRes = await fetch(`https://api.github.com/repos/${ownerSeg}/${repoSeg}`, {
    headers: ghHeaders,
    signal: AbortSignal.timeout(10000)
  });

  if (repoRes.status === 401 || repoRes.status === 404) {
    return {
      repo: validated.slug,
      defaultBranch: 'main',
      scannedFiles: [],
      discoveredAgents: [],
      matchedSources: [],
      authRequired: true,
      warning: githubToken
        ? `Repository "${validated.slug}" was not found or the Project GitHub PAT lacks read access.`
        : `Repository "${validated.slug}" may be private. Configure a read-only Project GitHub PAT in Integrations to scan private repos.`
    };
  }

  if (repoRes.status === 403) {
    const remaining = repoRes.headers.get('x-ratelimit-remaining');
    const isRateLimit = remaining === '0';
    return {
      repo: validated.slug,
      defaultBranch: 'main',
      scannedFiles: [],
      discoveredAgents: [],
      matchedSources: [],
      rateLimited: isRateLimit,
      authRequired: !isRateLimit,
      warning: isRateLimit
        ? 'GitHub unauthenticated API rate limit exceeded. Add a Project GitHub PAT in Integrations for higher limits.'
        : 'GitHub denied repository access. Verify your Project GitHub PAT permissions.'
    };
  }

  if (!repoRes.ok) {
    throw new Error(`GitHub repository lookup failed with HTTP ${repoRes.status}.`);
  }

  const repoInfo = (await repoRes.json().catch(() => ({}))) as { default_branch?: string };
  const defaultBranch = repoInfo.default_branch || 'main';

  const treeRes = await fetch(
    `https://api.github.com/repos/${ownerSeg}/${repoSeg}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`,
    { headers: ghHeaders, signal: AbortSignal.timeout(12000) }
  );

  if (!treeRes.ok) {
    return {
      repo: validated.slug,
      defaultBranch,
      scannedFiles: [],
      discoveredAgents: [],
      matchedSources: [],
      warning: `Could not list files on branch "${defaultBranch}" (HTTP ${treeRes.status}).`
    };
  }

  const treeData = (await treeRes.json().catch(() => ({}))) as {
    tree?: Array<{ path?: string; type?: string; size?: number }>;
  };

  const candidatePaths = (Array.isArray(treeData.tree) ? treeData.tree : [])
    .filter(
      (item) =>
        item &&
        item.type === 'blob' &&
        typeof item.path === 'string' &&
        (item.size === undefined || item.size <= 100 * 1024)
    )
    .map((item) => ({
      path: item.path as string,
      priority: classifyDiscoveryPriority(item.path as string)
    }))
    .filter((item) => item.priority > 0)
    .sort((a, b) => b.priority - a.priority || a.path.localeCompare(b.path))
    .slice(0, 25);

  const uniqueKnownTools = Array.from(
    new Set(knownToolNames.map((t) => t.trim()).filter((t) => t.length >= 2 && t.length <= 120))
  ).slice(0, 150);

  const agentAccumulator = new Map<
    string,
    {
      name: string;
      tools: Set<string>;
      sourceFiles: Set<string>;
      confidence: number;
      kind: 'mcp_config' | 'agent_code';
    }
  >();

  const upsertDiscovered = (
    rawName: string,
    tools: string[],
    sourcePath: string,
    confidence: number,
    kind: 'mcp_config' | 'agent_code'
  ) => {
    const cleanName = rawName.trim().slice(0, 100);
    if (!cleanName) return;
    const key = cleanName.toLowerCase();
    let existing = agentAccumulator.get(key);
    if (!existing) {
      existing = {
        name: cleanName,
        tools: new Set<string>(),
        sourceFiles: new Set<string>(),
        confidence,
        kind
      };
      agentAccumulator.set(key, existing);
    }
    for (const tool of tools) {
      if (tool.trim()) existing.tools.add(tool.trim());
    }
    existing.sourceFiles.add(sourcePath);
    if (confidence > existing.confidence) existing.confidence = confidence;
    if (kind === 'mcp_config') existing.kind = 'mcp_config';
  };

  const scannedFiles: string[] = [];
  const matchedSources: Array<{ path: string; content: string }> = [];

  for (const candidate of candidatePaths) {
    const content = await fetchGithubFileText(
      ownerSeg,
      repoSeg,
      candidate.path,
      defaultBranch,
      ghHeaders
    );
    if (content === null) continue;
    scannedFiles.push(candidate.path);

    const lowerPath = candidate.path.toLowerCase();
    if (lowerPath.endsWith('.json')) {
      try {
        const parsed = JSON.parse(content);
        const serverMap =
          (parsed?.mcpServers && typeof parsed.mcpServers === 'object' && !Array.isArray(parsed.mcpServers)
            ? parsed.mcpServers
            : parsed?.servers && typeof parsed.servers === 'object' && !Array.isArray(parsed.servers)
              ? parsed.servers
              : null) as Record<string, any> | null;

        if (serverMap) {
          for (const [serverKey, serverCfg] of Object.entries(serverMap)) {
            const explicitTools = Array.isArray(serverCfg?.tools)
              ? serverCfg.tools.filter((t: unknown): t is string => typeof t === 'string')
              : [];
            const matchedKnown = uniqueKnownTools.filter((tool) => {
              const rx = new RegExp(`\\b${escapeRegexLiteral(tool)}\\b`);
              return rx.test(content);
            });
            const allTools = Array.from(new Set([...explicitTools, ...matchedKnown]));
            const prettyAgent = toPascalCase(serverKey, serverKey) + 'Agent';
            upsertDiscovered(prettyAgent, allTools, candidate.path, 95, 'mcp_config');
          }
          matchedSources.push({ path: candidate.path, content });
          continue;
        }
      } catch {
        // Ignore malformed config JSON safely
      }
    }

    const matchedKnownInFile = uniqueKnownTools.filter((tool) => {
      const rx = new RegExp(`(?:["'\`]${escapeRegexLiteral(tool)}["'\`]|\\b${escapeRegexLiteral(tool)}\\b)`);
      return rx.test(content);
    });

    const hasSyncMarker = content.includes('@unbrekt-sync:');
    if (matchedKnownInFile.length > 0 || hasSyncMarker) {
      const inferredAgent = inferAgentNameFromFile(candidate.path, content);
      upsertDiscovered(
        inferredAgent,
        matchedKnownInFile,
        candidate.path,
        matchedKnownInFile.length >= 2 ? 92 : 85,
        'agent_code'
      );
      matchedSources.push({ path: candidate.path, content });
    }
  }

  const discoveredAgents: DiscoveredAgentMapping[] = Array.from(agentAccumulator.values())
    .map((entry) => ({
      name: entry.name,
      tools: Array.from(entry.tools).sort(),
      sourceFiles: Array.from(entry.sourceFiles).sort(),
      confidence: entry.confidence,
      kind: entry.kind
    }))
    .sort((a, b) => b.tools.length - a.tools.length || b.confidence - a.confidence);

  return {
    repo: validated.slug,
    defaultBranch,
    scannedFiles,
    discoveredAgents,
    matchedSources
  };
}

/** Creates a GitHub Pull Request with multi-file contract & security remediation artifacts using atomic Git Data API commits. */
export async function createGitHubPR(
  project: IProject,
  dependency: IDependency,
  changeEvent: IChangeEvent,
  githubTokenOrOptions?: string | CreateGitHubPrOptions
): Promise<PrResult> {
  const opts: CreateGitHubPrOptions =
    typeof githubTokenOrOptions === 'string'
      ? { githubToken: githubTokenOrOptions }
      : githubTokenOrOptions || {};

  const validatedRepo = project.githubRepo ? validateGithubRepoSlug(project.githubRepo) : null;
  const repo = validatedRepo?.slug || 'agent-fleet/production-agents';
  const timestamp = Date.now();
  const rawPrimaryTool = changeEvent.changes[0]?.tool || 'schema';
  const safePrimaryTool =
    rawPrimaryTool.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').slice(0, 40) || 'schema';
  const uniqueSuffix = `${timestamp.toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
  const isSecurityEvent =
    changeEvent.category === 'security' ||
    changeEvent.category === 'mixed' ||
    changeEvent.changes?.some((c) => c.kind === 'tool_poisoning_suspected');
  const branchName = `${isSecurityEvent ? 'unbrekt/quarantine' : 'unbrekt/fix'}-${safePrimaryTool}-${uniqueSuffix}`;
  const title = isSecurityEvent
    ? `[Unbrekt Security] Review & quarantine ${safePrimaryTool} contract (${dependency.name})`
    : `[Unbrekt Fix] Update ${safePrimaryTool} contract & TS types (${dependency.name})`;

  const token = opts.githubToken;
  let repoSources = opts.repoSources ? [...opts.repoSources] : [];

  const safeDep = dependency.name.replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 64) || 'dependency';

  // When a live GitHub token & repo are available, inspect existing contract/sync files before building PR files
  let resolvedDefaultBranch = 'main';
  let resolvedBaseSha = '';
  let resolvedBaseTreeSha = '';

  if (token && validatedRepo) {
    try {
      const ownerSeg = encodeURIComponent(validatedRepo.owner);
      const repoSeg = encodeURIComponent(validatedRepo.repoName);
      const ghHeaders = {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'Unbrekt-Security-API'
      };

      const repoInfoRes = await fetch(`https://api.github.com/repos/${ownerSeg}/${repoSeg}`, {
        headers: ghHeaders,
        signal: AbortSignal.timeout(10000)
      });
      if (repoInfoRes.ok) {
        const repoInfo = (await repoInfoRes.json().catch(() => ({}))) as { default_branch?: string };
        if (repoInfo.default_branch) {
          resolvedDefaultBranch = repoInfo.default_branch;
        }
      }

      const refRes = await fetch(
        `https://api.github.com/repos/${ownerSeg}/${repoSeg}/git/ref/heads/${encodeURIComponent(resolvedDefaultBranch)}`,
        { headers: ghHeaders, signal: AbortSignal.timeout(10000) }
      );

      if (refRes.ok) {
        const refData = (await refRes.json()) as { object?: { sha?: string } };
        resolvedBaseSha = refData?.object?.sha || '';
      }

      if (resolvedBaseSha) {
        const baseCommitRes = await fetch(
          `https://api.github.com/repos/${ownerSeg}/${repoSeg}/git/commits/${encodeURIComponent(resolvedBaseSha)}`,
          { headers: ghHeaders, signal: AbortSignal.timeout(10000) }
        );
        if (baseCommitRes.ok) {
          const baseCommitData = (await baseCommitRes.json().catch(() => ({}))) as {
            tree?: { sha?: string };
          };
          resolvedBaseTreeSha = baseCommitData?.tree?.sha || '';
        }

        const existingPathsToCheck = [
          `.unbrekt/contracts/${safeDep}.mcp.json`,
          `.unbrekt/contracts/${safeDep}.d.ts`,
          ...(isSecurityEvent ? ['.unbrekt/security-quarantine.json'] : [])
        ];
        for (const p of existingPathsToCheck) {
          if (repoSources.some((s) => s.path === p)) continue;
          const existingContent = await fetchGithubFileText(
            ownerSeg,
            repoSeg,
            p,
            resolvedDefaultBranch,
            ghHeaders
          );
          if (existingContent !== null) {
            repoSources.push({ path: p, content: existingContent });
          }
        }
      }
    } catch {
      // Non-blocking pre-flight lookup; proceed with remediation file build
    }
  }

  const { files: remediationFiles, multiFilePatchDiff } = generateRemediationFiles({
    dependencyName: dependency.name,
    changeEvent,
    fromTools: opts.fromTools,
    toTools: opts.toTools,
    repoSources,
    isSecurityEvent,
    safePrimaryTool,
    uniqueSuffix
  });

  const changedFilesSummary: PrChangedFileSummary[] = remediationFiles.map((f) => ({
    path: f.path,
    action: f.action,
    summary: f.summary
  }));

  const changesList = changeEvent.changes
    .map((c) => {
      const catTag = c.category === 'security' || c.kind === 'tool_poisoning_suspected' ? 'SECURITY' : 'SCHEMA';
      const pathTag = c.path ? ` (\`${c.path}\`)` : '';
      return `- **[${catTag}][${c.severity.toUpperCase()}]** \`${c.tool}\`${pathTag}: ${c.detail}`;
    })
    .join('\n');

  const filesMarkdown = changedFilesSummary
    .map((f) => `- **\`${f.action.toUpperCase()}\`** \`${f.path}\` — ${f.summary}`)
    .join('\n');

  const affectedAgentsList =
    changeEvent.affectedAgents.length > 0
      ? changeEvent.affectedAgents.map((a) => `\`${a}\``).join(', ')
      : '_None directly mapped_';

  const prBody = `## 🛡️ Unbrekt Multi-File Contract Remediation PR

### Summary
Unbrekt detected upstream **${isSecurityEvent ? 'security / contract' : 'schema'}** changes in dependency **\`${dependency.name}\`** affecting agents in this repository.

### Blast Radius & Impact
- **Dependency:** \`${dependency.name}\`
- **Category:** \`${(changeEvent.category || (isSecurityEvent ? 'security' : 'schema')).toUpperCase()}\`
- **Risk Level:** \`${changeEvent.risk.toUpperCase()}\` (${changeEvent.confidence}% confidence)
- **Affected Agents:** ${affectedAgentsList}

### Remediation Files Included
${filesMarkdown}

### Detected Findings
${changesList}

### Proposed Action
Review the updated \`.unbrekt/contracts/${safeDep}.mcp.json\`, generated TypeScript contracts in \`.unbrekt/contracts/${safeDep}.d.ts\`, and${isSecurityEvent ? ' `.unbrekt/security-quarantine.json`' : ''} patch artifacts before merging.

---
*Auto-generated by [Unbrekt Change Intelligence v2.1](https://unbrekt.com)*`;

  // If real GitHub token & resolved base commit are available, create an atomic multi-file commit via Git Data API
  if (token && validatedRepo && resolvedBaseSha) {
    try {
      const ownerSeg = encodeURIComponent(validatedRepo.owner);
      const repoSeg = encodeURIComponent(validatedRepo.repoName);
      const ghHeaders = {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'Unbrekt-Security-API',
        'Content-Type': 'application/json'
      };

      const treeEntries: Array<{ path: string; mode: '100644'; type: 'blob'; sha: string }> = [];
      for (const file of remediationFiles) {
        const blobRes = await fetch(`https://api.github.com/repos/${ownerSeg}/${repoSeg}/git/blobs`, {
          method: 'POST',
          headers: ghHeaders,
          body: JSON.stringify({
            content: Buffer.from(file.content, 'utf8').toString('base64'),
            encoding: 'base64'
          }),
          signal: AbortSignal.timeout(10000)
        });
        if (!blobRes.ok) {
          throw new Error(`Failed creating Git blob for ${file.path} (HTTP ${blobRes.status})`);
        }
        const blobData = (await blobRes.json()) as { sha?: string };
        if (!blobData.sha) {
          throw new Error(`Missing blob SHA for ${file.path}`);
        }
        treeEntries.push({
          path: file.path,
          mode: '100644',
          type: 'blob',
          sha: blobData.sha
        });
      }

      const treeRes = await fetch(`https://api.github.com/repos/${ownerSeg}/${repoSeg}/git/trees`, {
        method: 'POST',
        headers: ghHeaders,
        body: JSON.stringify({
          ...(resolvedBaseTreeSha ? { base_tree: resolvedBaseTreeSha } : {}),
          tree: treeEntries
        }),
        signal: AbortSignal.timeout(10000)
      });
      if (!treeRes.ok) {
        throw new Error(`Failed creating Git tree (HTTP ${treeRes.status})`);
      }
      const treeData = (await treeRes.json()) as { sha?: string };
      if (!treeData.sha) {
        throw new Error('Missing Git tree SHA');
      }

      const commitRes = await fetch(`https://api.github.com/repos/${ownerSeg}/${repoSeg}/git/commits`, {
        method: 'POST',
        headers: ghHeaders,
        body: JSON.stringify({
          message: title,
          tree: treeData.sha,
          parents: [resolvedBaseSha]
        }),
        signal: AbortSignal.timeout(10000)
      });
      if (!commitRes.ok) {
        throw new Error(`Failed creating Git commit (HTTP ${commitRes.status})`);
      }
      const commitData = (await commitRes.json()) as { sha?: string };
      if (!commitData.sha) {
        throw new Error('Missing Git commit SHA');
      }

      const refCreateRes = await fetch(`https://api.github.com/repos/${ownerSeg}/${repoSeg}/git/refs`, {
        method: 'POST',
        headers: ghHeaders,
        body: JSON.stringify({
          ref: `refs/heads/${branchName}`,
          sha: commitData.sha
        }),
        signal: AbortSignal.timeout(10000)
      });
      if (!refCreateRes.ok) {
        throw new Error(`Failed creating branch ref (HTTP ${refCreateRes.status})`);
      }

      const prRes = await fetch(`https://api.github.com/repos/${ownerSeg}/${repoSeg}/pulls`, {
        method: 'POST',
        headers: ghHeaders,
        body: JSON.stringify({
          title,
          head: branchName,
          base: resolvedDefaultBranch,
          body: prBody
        }),
        signal: AbortSignal.timeout(12000)
      });

      if (prRes.ok) {
        const prData = (await prRes.json()) as { html_url: string; number: number };
        return {
          success: true,
          prUrl: prData.html_url,
          prNumber: prData.number,
          branchName,
          title,
          patchDiff: multiFilePatchDiff,
          changedFiles: changedFilesSummary,
          simulated: false
        };
      }
    } catch (err: any) {
      console.warn(`[GITHUB PR] API call error: ${err.message}. Generating local multi-file patch preview.`);
    }
  }

  // Local patch preview fallback when GitHub token/repo are unconfigured
  const simulatedPrNumber = Math.floor(100 + Math.random() * 900);
  const prUrl = `https://github.com/${repo}/pull/${simulatedPrNumber}`;

  return {
    success: true,
    prUrl,
    prNumber: simulatedPrNumber,
    branchName,
    title,
    patchDiff: multiFilePatchDiff,
    changedFiles: changedFilesSummary,
    simulated: true
  };
}
