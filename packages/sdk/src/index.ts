import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  analyzeToolsSecurity,
  calculateToolsHash,
  deterministicStringify,
  diffSnapshots,
  type ChangeItem,
  type DiffResult,
  type MCPTool,
  type SecurityFinding
} from '@unbrekt/core';

export type GuardMode = 'enforce' | 'monitor';
export type BlockingSeverity = 'medium' | 'high' | 'critical';
export type BaselineTrustStatus = 'none' | 'pending_approval' | 'approved';

export interface PersistedBaselineRecord {
  version: number;
  status: Exclude<BaselineTrustStatus, 'none'>;
  hash: string;
  tools: MCPTool[];
  approvedBy?: string;
  approvedAt?: string;
  savedAt: string;
  signature?: string;
}

export interface BaselineStore {
  load: () => PersistedBaselineRecord | null | Promise<PersistedBaselineRecord | null>;
  save: (record: PersistedBaselineRecord) => void | Promise<void>;
}

export interface CloudPushConfig {
  /** Scoped Unbrekt CLI API key (`ubk_...`). */
  apiKey: string;
  /** Target project name or ObjectId in Unbrekt Cloud. */
  project: string;
  /** Dependency name inside the Unbrekt project. */
  dep: string;
  /** Optional Unbrekt API origin (defaults to `https://api.unbrekt.com`). */
  apiUrl?: string;
  /** Optional descriptor stored for traceability (defaults to `sdk://<project>/<dep>`). */
  url?: string;
  transport?: 'http' | 'stdio' | 'inline';
  type?: 'mcp' | 'openai' | 'api';
}

export interface UnbrektGuardOptions {
  /** `enforce` (default) throws before poisoned/drifted calls execute; `monitor` emits telemetry and lets execution proceed. */
  mode?: GuardMode;
  /** Initial trusted baseline tool schemas. When omitted and `pinFirstSnapshot` is true, first clean snapshot becomes pending baseline. */
  baselineTools?: MCPTool[];
  /** Optional SHA-256 contract hash expected when no baseline array is supplied. */
  baselineHash?: string;
  /** Optional file path storing signed/persistent baseline state across restarts. */
  baselineFile?: string;
  /** Optional custom baseline store adapter (overrides `baselineFile`). */
  baselineStore?: BaselineStore;
  /** Optional HMAC-SHA256 signing secret protecting persisted baseline integrity against tampering. */
  baselineSigningSecret?: string;
  /** Require an explicitly approved baseline before allowing tool calls in enforce mode (default: `false`). */
  requireApprovedBaseline?: boolean;
  /** Whether initial `baselineTools` / `baselineHash` is already trusted (default: `true`; set `false` to require `approveBaseline()`). */
  approvedBaseline?: boolean;
  /** Automatically pin the first verified snapshot as baseline when no baseline is loaded (default: `true`). */
  pinFirstSnapshot?: boolean;
  /** Block/flag high/critical tool-poisoning findings (default: `true`). */
  failOnSecurity?: boolean;
  /** Block/flag high/critical schema drift against baseline (default: `true`). */
  failOnDrift?: boolean;
  /** Minimum severities treated as blocking violations (default: `['high', 'critical']`). */
  blockSeverities?: BlockingSeverity[];
  /** Non-blocking violation callback invoked whenever security risks or blocking drift occur. */
  onViolation?: (result: GuardVerificationResult) => void | Promise<void>;
  /** Optional Unbrekt Cloud telemetry target for non-blocking `/api/cli/push` reporting. */
  cloudPush?: CloudPushConfig;
}

export interface GuardVerificationResult {
  allowed: boolean;
  mode: GuardMode;
  hash: string;
  baselineHash?: string;
  baselineStatus: BaselineTrustStatus;
  unreviewedChanges: boolean;
  toolCount: number;
  securityFindings: SecurityFinding[];
  diff?: DiffResult;
  blockingSecurityFindings: SecurityFinding[];
  blockingDriftChanges: ChangeItem[];
  blockedReason?: string;
}

/** Raised in `enforce` mode when deterministic MCP tool-poisoning or prompt-injection rules trigger. */
export class UnbrektSecurityError extends Error {
  readonly code = 'UNBREKT_SECURITY_BLOCKED';
  readonly findings: SecurityFinding[];
  readonly toolName?: string;

  constructor(message: string, findings: SecurityFinding[], toolName?: string) {
    super(message);
    this.name = 'UnbrektSecurityError';
    this.findings = findings;
    this.toolName = toolName;
  }
}

/** Raised in `enforce` mode when an MCP server's tool schemas drift in a breaking way from its pinned baseline. */
export class UnbrektDriftError extends Error {
  readonly code = 'UNBREKT_DRIFT_BLOCKED';
  readonly diff: DiffResult;
  readonly toolName?: string;

  constructor(message: string, diff: DiffResult, toolName?: string) {
    super(message);
    this.name = 'UnbrektDriftError';
    this.diff = diff;
    this.toolName = toolName;
  }
}

/** Raised when baseline integrity signature fails or an approved baseline is required before tool execution. */
export class UnbrektBaselineError extends Error {
  readonly code = 'UNBREKT_BASELINE_UNTRUSTED';

  constructor(message: string) {
    super(message);
    this.name = 'UnbrektBaselineError';
  }
}

export interface McpClientLike {
  listTools: (...args: any[]) => Promise<{ tools?: MCPTool[] } | MCPTool[]>;
  callTool?: (params: { name: string; arguments?: Record<string, any> }, ...rest: any[]) => Promise<any>;
}

const DEFAULT_API_URL = 'https://api.unbrekt.com';

/** Default durable filesystem baseline store using atomic write+rename. */
export function createFileBaselineStore(filePath: string): BaselineStore {
  const resolved = path.resolve(filePath);
  return {
    load(): PersistedBaselineRecord | null {
      if (!fs.existsSync(resolved)) {
        return null;
      }
      const raw = fs.readFileSync(resolved, 'utf8');
      if (!raw.trim()) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.tools)) {
        throw new UnbrektBaselineError(`Invalid persisted Unbrekt baseline format at ${resolved}.`);
      }
      return parsed as PersistedBaselineRecord;
    },
    save(record: PersistedBaselineRecord): void {
      const dir = path.dirname(resolved);
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${resolved}.tmp-${process.pid}-${Date.now()}`;
      fs.writeFileSync(tmp, JSON.stringify(record, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, resolved);
    }
  };
}

function computeBaselineSignature(
  record: Omit<PersistedBaselineRecord, 'signature'>,
  secret: string
): string {
  const payload = deterministicStringify({
    version: record.version,
    status: record.status,
    hash: record.hash,
    tools: record.tools,
    approvedBy: record.approvedBy || null,
    approvedAt: record.approvedAt || null
  });
  return crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

async function pushTelemetryBestEffort(config: CloudPushConfig, tools: MCPTool[]): Promise<void> {
  if (!config.apiKey?.trim()) return;
  const baseUrl = (config.apiUrl || DEFAULT_API_URL).replace(/\/+$/, '');
  const endpoint = `${baseUrl}/api/cli/push`;
  const payload = {
    project: config.project,
    dep: config.dep,
    url: config.url || `sdk://${config.project}/${config.dep}`,
    transport: config.transport || 'inline',
    type: config.type || 'mcp',
    tools
  };

  try {
    await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey.trim()}`,
        'User-Agent': 'unbrekt-sdk/2.2.0'
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4000)
    });
  } catch {
    // Non-blocking runtime telemetry: never break agent inference on transient network issues
  }
}

function isBlockingSeverity(sev: string, allowed: Set<BlockingSeverity>): boolean {
  return sev === 'critical' || sev === 'high' || sev === 'medium'
    ? allowed.has(sev)
    : false;
}

/**
 * Creates a stateful runtime guardrail protecting AI agents against MCP rug-pulls,
 * hidden prompt-injection descriptions, and breaking tool contract drift.
 * Supports durable file/custom baseline persistence and HMAC integrity protection across restarts.
 */
export function createUnbrektGuard(options: UnbrektGuardOptions = {}) {
  const mode: GuardMode = options.mode === 'monitor' ? 'monitor' : 'enforce';
  const pinFirstSnapshot = options.pinFirstSnapshot !== false;
  const failOnSecurity = options.failOnSecurity !== false;
  const failOnDrift = options.failOnDrift !== false;
  const requireApprovedBaseline = Boolean(options.requireApprovedBaseline);
  const signingSecret = options.baselineSigningSecret?.trim() || '';
  const store: BaselineStore | undefined =
    options.baselineStore || (options.baselineFile ? createFileBaselineStore(options.baselineFile) : undefined);

  const severities = new Set<BlockingSeverity>(
    options.blockSeverities && options.blockSeverities.length > 0
      ? options.blockSeverities
      : ['high', 'critical']
  );

  let baselineTools: MCPTool[] | undefined = options.baselineTools
    ? JSON.parse(JSON.stringify(options.baselineTools))
    : undefined;
  let baselineHash: string | undefined =
    options.baselineHash || (baselineTools ? calculateToolsHash(baselineTools) : undefined);
  let baselineStatus: BaselineTrustStatus =
    options.baselineTools || options.baselineHash
      ? options.approvedBaseline === false
        ? 'pending_approval'
        : 'approved'
      : 'none';
  let baselineApprovedBy: string | undefined;
  let baselineApprovedAt: string | undefined;
  let lastResult: GuardVerificationResult | null = null;
  let lastTools: MCPTool[] | undefined = baselineTools;
  let loadPromise: Promise<void> | null = null;

  async function persistCurrentBaseline(): Promise<void> {
    if (!store || !baselineTools || !baselineHash || baselineStatus === 'none') return;
    const baseRecord: Omit<PersistedBaselineRecord, 'signature'> = {
      version: 1,
      status: baselineStatus,
      hash: baselineHash,
      tools: baselineTools,
      ...(baselineApprovedBy ? { approvedBy: baselineApprovedBy } : {}),
      ...(baselineApprovedAt ? { approvedAt: baselineApprovedAt } : {}),
      savedAt: new Date().toISOString()
    };
    const record: PersistedBaselineRecord = signingSecret
      ? { ...baseRecord, signature: computeBaselineSignature(baseRecord, signingSecret) }
      : baseRecord;
    await Promise.resolve(store.save(record));
  }

  async function ensureLoaded(): Promise<void> {
    if (!store) return;
    if (!loadPromise) {
      loadPromise = (async () => {
        const persisted = await Promise.resolve(store.load());
        if (!persisted) return;

        const calculated = calculateToolsHash(persisted.tools);
        if (calculated !== persisted.hash) {
          throw new UnbrektBaselineError('Persisted baseline tools hash does not match stored contract hash.');
        }

        if (signingSecret) {
          const { signature, ...unsigned } = persisted;
          if (!signature) {
            throw new UnbrektBaselineError('Persisted baseline is missing required HMAC integrity signature.');
          }
          const expected = computeBaselineSignature(unsigned, signingSecret);
          if (!timingSafeHexEqual(signature, expected)) {
            throw new UnbrektBaselineError('Persisted baseline integrity signature verification failed.');
          }
        }

        if (!baselineTools) {
          baselineTools = JSON.parse(JSON.stringify(persisted.tools));
          baselineHash = persisted.hash;
          baselineStatus = persisted.status === 'approved' ? 'approved' : 'pending_approval';
          baselineApprovedBy = persisted.approvedBy;
          baselineApprovedAt = persisted.approvedAt;
          lastTools = baselineTools;
        }
      })();
    }
    try {
      await loadPromise;
    } catch (err) {
      loadPromise = null;
      throw err;
    }
  }

  async function notifyViolation(result: GuardVerificationResult, tools: MCPTool[]): Promise<void> {
    if (options.onViolation) {
      await Promise.resolve(options.onViolation(result)).catch(() => {});
    }
    if (options.cloudPush) {
      void pushTelemetryBestEffort(options.cloudPush, tools);
    }
  }

  /** Verifies an entire `tools/list` snapshot against security rules and the pinned baseline contract. */
  async function guardToolsList(
    tools: MCPTool[],
    opts: { pushToCloud?: boolean } = {}
  ): Promise<GuardVerificationResult> {
    await ensureLoaded();

    const normalizedTools = Array.isArray(tools) ? tools : [];
    lastTools = normalizedTools;

    const hash = calculateToolsHash(normalizedTools);
    const securityFindings = analyzeToolsSecurity(normalizedTools);
    const blockingSecurityFindings = failOnSecurity
      ? securityFindings.filter((f) => isBlockingSeverity(f.severity, severities))
      : [];

    let diff: DiffResult | undefined;
    let blockingDriftChanges: ChangeItem[] = [];
    let hashMismatchOnly = false;
    let newlyPinned = false;

    if (baselineTools) {
      diff = diffSnapshots(baselineTools, normalizedTools);
      blockingDriftChanges = failOnDrift
        ? diff.changes.filter(
            (c) => c.category !== 'security' && isBlockingSeverity(c.severity, severities)
          )
        : [];
    } else if (baselineHash && hash !== baselineHash) {
      hashMismatchOnly = failOnDrift;
      blockingDriftChanges = failOnDrift
        ? [
            {
              tool: '*',
              kind: 'schema_modified',
              severity: 'high',
              category: 'schema',
              detail: `Contract hash mismatch against pinned baseline (${baselineHash.slice(0, 12)} != ${hash.slice(0, 12)}).`
            }
          ]
        : [];
    } else if (pinFirstSnapshot && blockingSecurityFindings.length === 0) {
      baselineTools = JSON.parse(JSON.stringify(normalizedTools));
      baselineHash = hash;
      baselineStatus = 'pending_approval';
      newlyPinned = true;
      await persistCurrentBaseline();
    }

    if (requireApprovedBaseline && baselineStatus !== 'approved') {
      const msg =
        baselineStatus === 'pending_approval'
          ? 'Baseline contract is pending explicit human approval before runtime enforcement can proceed.'
          : 'No approved baseline contract exists for this MCP guard.';
      if (mode === 'enforce') {
        throw new UnbrektBaselineError(msg);
      }
    }

    const hasSecurityBlock = blockingSecurityFindings.length > 0;
    const hasDriftBlock = blockingDriftChanges.length > 0 || hashMismatchOnly;
    const unreviewedChanges = Boolean((diff && diff.hasChanges) || newlyPinned || baselineStatus === 'pending_approval');
    const allowed =
      mode === 'monitor' ||
      (!hasSecurityBlock && !hasDriftBlock && (!requireApprovedBaseline || baselineStatus === 'approved'));

    let blockedReason: string | undefined;
    if (hasSecurityBlock) {
      blockedReason = `Blocked by Unbrekt security firewall: ${blockingSecurityFindings[0].detail}`;
    } else if (hasDriftBlock) {
      blockedReason = `Blocked by Unbrekt contract guard: ${blockingDriftChanges[0]?.detail || 'Breaking drift detected.'}`;
    }

    const result: GuardVerificationResult = {
      allowed,
      mode,
      hash,
      baselineHash,
      baselineStatus,
      unreviewedChanges,
      toolCount: normalizedTools.length,
      securityFindings,
      diff,
      blockingSecurityFindings,
      blockingDriftChanges,
      blockedReason
    };
    lastResult = result;

    if (hasSecurityBlock || hasDriftBlock) {
      await notifyViolation(result, normalizedTools);
    } else if (opts.pushToCloud && options.cloudPush) {
      void pushTelemetryBestEffort(options.cloudPush, normalizedTools);
    }

    if (mode === 'enforce') {
      if (hasSecurityBlock) {
        throw new UnbrektSecurityError(
          blockedReason!,
          blockingSecurityFindings,
          blockingSecurityFindings[0]?.tool
        );
      }
      if (hasDriftBlock) {
        const effectiveDiff: DiffResult = diff || {
          hasChanges: true,
          risk: 'high',
          confidence: 95,
          category: 'schema',
          changes: blockingDriftChanges
        };
        throw new UnbrektDriftError(blockedReason!, effectiveDiff, blockingDriftChanges[0]?.tool);
      }
    }

    return result;
  }

  /** Verifies safety & contract integrity before executing a specific tool call (`tools/call`). */
  async function guardToolCall(
    toolName: string,
    currentTools?: MCPTool[]
  ): Promise<GuardVerificationResult> {
    await ensureLoaded();

    const toolsToVerify = currentTools ?? lastTools;
    if (!toolsToVerify) {
      if (requireApprovedBaseline && mode === 'enforce') {
        throw new UnbrektBaselineError(
          `Cannot invoke "${toolName}" before an approved baseline contract is loaded.`
        );
      }
      return {
        allowed: true,
        mode,
        hash: baselineHash || '',
        baselineHash,
        baselineStatus,
        unreviewedChanges: baselineStatus !== 'approved',
        toolCount: 0,
        securityFindings: [],
        blockingSecurityFindings: [],
        blockingDriftChanges: []
      };
    }

    const result = await guardToolsList(toolsToVerify);

    if (mode === 'enforce' && !result.allowed) {
      const targetSec = result.blockingSecurityFindings.find((f) => f.tool === toolName);
      if (targetSec) {
        throw new UnbrektSecurityError(
          `Blocked poisoned tool "${toolName}": ${targetSec.detail}`,
          result.blockingSecurityFindings,
          toolName
        );
      }
      const targetDrift = result.blockingDriftChanges.find((c) => c.tool === toolName || c.tool === '*');
      if (targetDrift && result.diff) {
        throw new UnbrektDriftError(
          `Blocked drifted tool "${toolName}": ${targetDrift.detail}`,
          result.diff,
          toolName
        );
      }
    }

    return result;
  }

  /** Wraps an arbitrary async tool executor `(toolName, args) => Promise<result>` with pre-call security & drift verification. */
  function wrapToolCaller<TArgs = Record<string, any>, TResult = unknown>(
    caller: (toolName: string, args: TArgs) => Promise<TResult>,
    getTools?: () => MCPTool[] | Promise<MCPTool[]>
  ): (toolName: string, args: TArgs) => Promise<TResult> {
    return async (toolName: string, args: TArgs): Promise<TResult> => {
      const freshTools = getTools ? await Promise.resolve(getTools()) : undefined;
      await guardToolCall(toolName, freshTools);
      return await caller(toolName, args);
    };
  }

  /** Wraps an MCP SDK-compatible client (`listTools` / `callTool`) transparently enforcing tool-contract checks. */
  function wrapMcpClient<T extends McpClientLike>(client: T): T {
    return new Proxy(client, {
      get(target, prop, receiver) {
        if (prop === 'listTools') {
          return async (...args: any[]) => {
            const raw = await target.listTools(...args);
            const tools: MCPTool[] = Array.isArray(raw) ? raw : raw?.tools || [];
            await guardToolsList(tools);
            return raw;
          };
        }
        if (prop === 'callTool' && typeof target.callTool === 'function') {
          return async (params: { name: string; arguments?: Record<string, any> }, ...rest: any[]) => {
            if (params?.name) {
              await guardToolCall(params.name);
            }
            return await target.callTool!(params, ...rest);
          };
        }
        const value = Reflect.get(target, prop, receiver);
        return typeof value === 'function' ? value.bind(target) : value;
      }
    });
  }

  /** Manually updates or sets the baseline tool snapshot (explicitly approved by default) and persists if configured. */
  async function setBaseline(
    tools: MCPTool[],
    opts: { approve?: boolean; approvedBy?: string } = {}
  ): Promise<string> {
    baselineTools = JSON.parse(JSON.stringify(tools));
    baselineHash = calculateToolsHash(baselineTools!);
    baselineStatus = opts.approve === false ? 'pending_approval' : 'approved';
    if (baselineStatus === 'approved') {
      baselineApprovedBy = opts.approvedBy || 'programmatic';
      baselineApprovedAt = new Date().toISOString();
    }
    lastTools = baselineTools;
    await persistCurrentBaseline();
    return baselineHash;
  }

  /** Explicitly approves the current baseline snapshot and persists signed approval metadata. */
  async function approveBaseline(
    approvedByOrOpts: string | { approvedBy?: string; note?: string } = 'operator'
  ): Promise<string> {
    await ensureLoaded();
    if (!baselineTools || !baselineHash) {
      throw new UnbrektBaselineError('No pinned baseline snapshot exists to approve.');
    }
    const approvedBy =
      typeof approvedByOrOpts === 'string'
        ? approvedByOrOpts
        : approvedByOrOpts?.approvedBy || 'operator';
    baselineStatus = 'approved';
    baselineApprovedBy = approvedBy;
    baselineApprovedAt = new Date().toISOString();
    await persistCurrentBaseline();
    return baselineHash;
  }

  return {
    guardToolsList,
    guardToolCall,
    wrapToolCaller,
    wrapMcpClient,
    setBaseline,
    approveBaseline,
    ready: ensureLoaded,
    getBaselineHash: () => baselineHash,
    getBaselineStatus: () => ({
      status: baselineStatus,
      hash: baselineHash,
      approvedBy: baselineApprovedBy,
      approvedAt: baselineApprovedAt
    }),
    getLastResult: () => lastResult
  };
}
