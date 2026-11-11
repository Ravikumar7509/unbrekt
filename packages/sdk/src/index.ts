import {
  analyzeToolsSecurity,
  calculateToolsHash,
  diffSnapshots,
  type ChangeItem,
  type DiffResult,
  type MCPTool,
  type SecurityFinding
} from '@unbrekt/core';

export type GuardMode = 'enforce' | 'monitor';
export type BlockingSeverity = 'medium' | 'high' | 'critical';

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
  /** Initial trusted baseline tool schemas. When omitted and `pinFirstSnapshot` is true, the first verified `tools/list` becomes baseline. */
  baselineTools?: MCPTool[];
  /** Optional SHA-256 contract hash expected when no baseline array is supplied. */
  baselineHash?: string;
  /** Automatically pin the first verified snapshot as baseline in memory when `baselineTools` is not provided (default: `true`). */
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

export interface McpClientLike {
  listTools: (...args: any[]) => Promise<{ tools?: MCPTool[] } | MCPTool[]>;
  callTool?: (params: { name: string; arguments?: Record<string, any> }, ...rest: any[]) => Promise<any>;
}

const DEFAULT_API_URL = 'https://api.unbrekt.com';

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
        'User-Agent': 'unbrekt-sdk/2.1.0'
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
 */
export function createUnbrektGuard(options: UnbrektGuardOptions = {}) {
  const mode: GuardMode = options.mode === 'monitor' ? 'monitor' : 'enforce';
  const pinFirstSnapshot = options.pinFirstSnapshot !== false;
  const failOnSecurity = options.failOnSecurity !== false;
  const failOnDrift = options.failOnDrift !== false;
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
  let lastResult: GuardVerificationResult | null = null;
  let lastTools: MCPTool[] | undefined = baselineTools;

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
    }

    const hasSecurityBlock = blockingSecurityFindings.length > 0;
    const hasDriftBlock = blockingDriftChanges.length > 0 || hashMismatchOnly;
    const allowed = mode === 'monitor' || (!hasSecurityBlock && !hasDriftBlock);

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
    const toolsToVerify = currentTools ?? lastTools;
    if (!toolsToVerify) {
      return {
        allowed: true,
        mode,
        hash: baselineHash || '',
        baselineHash,
        toolCount: 0,
        securityFindings: [],
        blockingSecurityFindings: [],
        blockingDriftChanges: []
      };
    }

    const result = await guardToolsList(toolsToVerify);

    // Explicitly re-check targeted tool if monitor/custom severities still flagged tool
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

  /** Manually updates or sets the trusted baseline tool snapshot. */
  function setBaseline(tools: MCPTool[]): string {
    baselineTools = JSON.parse(JSON.stringify(tools));
    baselineHash = calculateToolsHash(baselineTools!);
    lastTools = baselineTools;
    return baselineHash;
  }

  return {
    guardToolsList,
    guardToolCall,
    wrapToolCaller,
    wrapMcpClient,
    setBaseline,
    getBaselineHash: () => baselineHash,
    getLastResult: () => lastResult
  };
}
