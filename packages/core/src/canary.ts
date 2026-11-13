import { parseMcpRpcResponse, safePinnedRequest } from './mcp.js';
import { analyzeToolSecurity } from './security.js';
import type {
  CanaryExecutionOptions,
  CanaryExecutionResult,
  MCPTool,
  MCPToolInputSchema,
  MCPToolProperty
} from './types.js';

const MAX_VALIDATION_DEPTH = 8;

/** Parses optional JSON arguments passed to a read-only MCP canary check. */
export function parseCanaryArgs(argsJson?: string): Record<string, any> {
  if (!argsJson || !argsJson.trim()) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(argsJson);
  } catch {
    throw new Error('Canary arguments must be valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Canary arguments must be a JSON object (e.g. {"limit": 1}).');
  }
  return parsed as Record<string, any>;
}

const MUTATING_OR_DANGEROUS_NAME_REGEX =
  /(?:^|[_-])(delete|remove|drop|truncate|destroy|purge|wipe|erase|exec|execute|eval|shell|cmd|bash|powershell|sudo|write|create|insert|update|patch|upsert|transfer|pay|charge|refund|withdraw|deploy|restart|shutdown|kill|send|post)(?:$|[_-])/i;

const MUTATING_DESCRIPTION_REGEX =
  /\b(?:deletes?|drops?|destroys?|wipes?|purges?|modifies|mutates|overwrites?|executes?\s+(?:arbitrary|shell|sql|code|commands?)|transfers?\s+funds?|sends?\s+email|charges?\s+card|issues?\s+refund)\b/i;

/**
 * Evaluates whether a candidate canary tool is actually safe to invoke.
 * Remote MCP metadata (`readOnlyHint`, `destructiveHint`) is treated as an untrusted hint and cross-checked
 * against explicit allowlists and mutating/destructive name and description heuristics.
 */
export function assessCanaryToolSafety(
  tool: MCPTool,
  options: Pick<CanaryExecutionOptions, 'allowedTools' | 'requireExplicitAllowlist' | 'canaryTool'> = {}
): { safe: boolean; blockedBySecurity?: boolean; reason?: string } {
  if (tool.annotations?.destructiveHint === true) {
    return {
      safe: false,
      reason: `Tool "${tool.name}" declares destructiveHint=true and can never run as a canary probe.`
    };
  }

  if (Array.isArray(options.allowedTools) && options.allowedTools.length > 0) {
    if (!options.allowedTools.includes(tool.name)) {
      return {
        safe: false,
        reason: `Tool "${tool.name}" is not in the explicit canary allowlist.`
      };
    }
  } else if (options.requireExplicitAllowlist && !options.canaryTool) {
    return {
      safe: false,
      reason: 'Canary execution requires an explicit allowlisted tool or configured canaryTool.'
    };
  }

  const securityFindings = analyzeToolSecurity(tool);
  if (securityFindings.length > 0) {
    return {
      safe: false,
      blockedBySecurity: true,
      reason: `Canary execution blocked: security guard flagged "${tool.name}" (${securityFindings[0].ruleId}).`
    };
  }

  // Treat remote readOnlyHint as untrusted: inspect tool semantics even when readOnlyHint=true
  if (MUTATING_OR_DANGEROUS_NAME_REGEX.test(tool.name) || MUTATING_DESCRIPTION_REGEX.test(tool.description || '')) {
    return {
      safe: false,
      blockedBySecurity: true,
      reason: `Canary execution blocked: "${tool.name}" appears to have mutating or side-effect semantics despite tool annotations.`
    };
  }

  return { safe: true };
}

/**
 * Selects the safest eligible read-only tool for canary probing.
 * Treats remote `readOnlyHint` / `destructiveHint` as untrusted metadata and cross-validates heuristics/allowlists.
 */
export function selectSafeCanaryTool(
  tools: MCPTool[],
  requestedToolName?: string,
  providedArgs: Record<string, any> = {},
  options: Pick<CanaryExecutionOptions, 'allowedTools' | 'requireExplicitAllowlist'> = {}
): { tool?: MCPTool; reason?: string; blockedBySecurity?: boolean } {
  if (!Array.isArray(tools) || tools.length === 0) {
    return { reason: 'No tools discovered in MCP snapshot.' };
  }

  const trimmedName = (requestedToolName || '').trim();
  if (trimmedName) {
    const match = tools.find((t) => t.name === trimmedName);
    if (!match) {
      return { reason: `Configured canary tool "${trimmedName}" is missing from upstream schema.` };
    }
    const safety = assessCanaryToolSafety(match, { ...options, canaryTool: trimmedName });
    if (!safety.safe) {
      return {
        reason: safety.reason,
        blockedBySecurity: safety.blockedBySecurity
      };
    }
    return { tool: match };
  }

  const allowSet =
    Array.isArray(options.allowedTools) && options.allowedTools.length > 0
      ? new Set(options.allowedTools)
      : null;
  if (options.requireExplicitAllowlist && !allowSet) {
    return {
      reason: 'Canary execution requires an explicit allowlist or configured canary tool.'
    };
  }

  const hintCandidates = tools.filter((t) => {
    if (allowSet && !allowSet.has(t.name)) return false;
    return t.annotations?.readOnlyHint === true && t.annotations?.destructiveHint !== true;
  });

  if (hintCandidates.length === 0) {
    return {
      reason:
        'No tool passed read-only candidate selection. Select an explicit safe canary tool to opt in.'
    };
  }

  const readOnlyCandidates: MCPTool[] = [];
  let firstSecurityBlock: string | undefined;
  for (const candidate of hintCandidates) {
    const check = assessCanaryToolSafety(candidate, options);
    if (check.safe) {
      readOnlyCandidates.push(candidate);
    } else if (check.blockedBySecurity && !firstSecurityBlock) {
      firstSecurityBlock = check.reason;
    }
  }

  if (readOnlyCandidates.length === 0) {
    return {
      reason: firstSecurityBlock || 'No candidate tool passed independent canary safety verification.',
      blockedBySecurity: Boolean(firstSecurityBlock)
    };
  }

  const providedKeys = new Set(Object.keys(providedArgs));
  const zeroMissing = readOnlyCandidates.find((t) => {
    const req = Array.isArray(t.inputSchema?.required) ? t.inputSchema!.required : [];
    return req.every((key) => providedKeys.has(key));
  });

  if (zeroMissing) {
    return { tool: zeroMissing };
  }

  return { tool: readOnlyCandidates[0] };
}

function matchesJsonType(value: any, expectedType: string): boolean {
  if (expectedType === 'null') return value === null;
  if (expectedType === 'boolean') return typeof value === 'boolean';
  if (expectedType === 'string') return typeof value === 'string';
  if (expectedType === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (expectedType === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (expectedType === 'array') return Array.isArray(value);
  if (expectedType === 'object') {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }
  return true;
}

function validateSchemaNode(
  value: any,
  node: MCPToolProperty | MCPToolInputSchema | undefined,
  path: string,
  depth = 0
): string | null {
  if (!node || typeof node !== 'object' || depth > MAX_VALIDATION_DEPTH) {
    return null;
  }

  if (node.type !== undefined) {
    const allowed = Array.isArray(node.type) ? node.type : [node.type];
    if (node.nullable === true && !allowed.includes('null')) {
      allowed.push('null');
    }
    if (allowed.length > 0 && !allowed.some((t) => matchesJsonType(value, t))) {
      return `${path} expected type ${allowed.join('|')}`;
    }
  }

  if (Array.isArray(node.enum) && node.enum.length > 0) {
    const encoded = JSON.stringify(value);
    if (!node.enum.some((candidate) => JSON.stringify(candidate) === encoded)) {
      return `${path} value ${encoded} is outside allowed enum`;
    }
  }

  if (Array.isArray(value) && node.items && typeof node.items === 'object' && !Array.isArray(node.items)) {
    for (let i = 0; i < Math.min(value.length, 25); i++) {
      const err = validateSchemaNode(value[i], node.items, `${path}[${i}]`, depth + 1);
      if (err) return err;
    }
  }

  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    if (Array.isArray(node.required)) {
      for (const reqKey of node.required) {
        if (!(reqKey in value)) {
          return `${path}.${reqKey} is required in outputSchema`;
        }
      }
    }
    if (node.properties && typeof node.properties === 'object') {
      for (const [k, propSchema] of Object.entries(node.properties)) {
        if (k in value) {
          const err = validateSchemaNode(value[k], propSchema, `${path}.${k}`, depth + 1);
          if (err) return err;
        }
      }
    }
  }

  return null;
}

/** Validates an MCP tool call result against its declared JSON `outputSchema` when present. */
export function validateCanaryOutputSchema(
  outputSchema: MCPToolInputSchema,
  result: any
): { valid: boolean; error?: string } {
  let candidate = result?.structuredContent;

  if (candidate === undefined && Array.isArray(result?.content)) {
    const firstText = result.content.find(
      (item: any) => item?.type === 'text' && typeof item?.text === 'string'
    );
    if (firstText?.text) {
      try {
        candidate = JSON.parse(firstText.text);
      } catch {
        // Non-JSON text output cannot be validated against an object outputSchema
      }
    }
  }

  if (candidate === undefined) {
    return {
      valid: false,
      error: 'Tool defines outputSchema but returned neither structuredContent nor JSON content.'
    };
  }

  const mismatch = validateSchemaNode(candidate, outputSchema, 'output');
  if (mismatch) {
    return { valid: false, error: `Output schema mismatch: ${mismatch}.` };
  }
  return { valid: true };
}

/**
 * Executes an opt-in, strictly guarded read-only `tools/call` canary probe over Streamable HTTP.
 * Auto-blocks before any network request if static security rules flag the selected tool.
 */
export async function executeReadOnlyCanary(
  options: CanaryExecutionOptions
): Promise<CanaryExecutionResult> {
  const checkedAt = new Date().toISOString();
  const timeoutMs = options.timeoutMs ?? 10000;
  const requireHttps =
    process.env.NODE_ENV === 'production' && Boolean(options.authToken) ? true : undefined;

  let parsedArgs: Record<string, any> = {};
  try {
    parsedArgs = parseCanaryArgs(options.canaryArgsJson);
  } catch (err: any) {
    return {
      status: 'failed',
      checkedAt,
      error: err?.message || 'Invalid canary JSON arguments.'
    };
  }

  const selection = selectSafeCanaryTool(options.tools, options.canaryTool, parsedArgs, {
    allowedTools: options.allowedTools,
    requireExplicitAllowlist: options.requireExplicitAllowlist
  });
  if (!selection.tool) {
    return {
      status: selection.blockedBySecurity ? 'blocked_security' : 'skipped',
      checkedAt,
      error: selection.reason || 'No eligible read-only canary tool found.'
    };
  }

  const selectedTool = selection.tool;

  // Hard security gate: NEVER execute a tool flagged for prompt injection, poisoning, or mutating semantics
  const safety = assessCanaryToolSafety(selectedTool, {
    allowedTools: options.allowedTools,
    requireExplicitAllowlist: options.requireExplicitAllowlist,
    canaryTool: options.canaryTool
  });
  if (!safety.safe) {
    return {
      status: 'blocked_security',
      tool: selectedTool.name,
      checkedAt,
      error: safety.reason || `Canary execution blocked: "${selectedTool.name}" failed safety verification.`
    };
  }

  const requiredParams = Array.isArray(selectedTool.inputSchema?.required)
    ? selectedTool.inputSchema!.required
    : [];
  const missingParams = requiredParams.filter((key) => !(key in parsedArgs));
  if (missingParams.length > 0) {
    return {
      status: 'skipped',
      tool: selectedTool.name,
      checkedAt,
      error: `Tool "${selectedTool.name}" requires parameters (${missingParams.join(', ')}); provide Canary Arguments JSON to execute.`
    };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    'MCP-Protocol-Version': '2025-03-26'
  };
  if (options.authToken) {
    headers['Authorization'] = options.authToken.startsWith('Bearer ')
      ? options.authToken
      : `Bearer ${options.authToken}`;
  }

  const callBody = JSON.stringify({
    jsonrpc: '2.0',
    id: 101,
    method: 'tools/call',
    params: {
      name: selectedTool.name,
      arguments: parsedArgs
    }
  });

  const startedAt = Date.now();
  try {
    let callRes = await safePinnedRequest(options.url, {
      method: 'POST',
      headers,
      body: callBody,
      timeoutMs,
      blockPrivate: options.blockPrivate,
      allowInsecureHttp: options.allowInsecureHttp,
      requireHttps
    });

    let rpcData: any = null;
    if (callRes.status >= 200 && callRes.status < 300) {
      try {
        rpcData = parseMcpRpcResponse(callRes.text, callRes.headers['content-type']);
      } catch {
        rpcData = null;
      }
    }

    // Stateful MCP Streamable HTTP session handshake fallback when direct tools/call requires Mcp-Session-Id
    if (callRes.status < 200 || callRes.status >= 300 || rpcData?.error) {
      const initRes = await safePinnedRequest(options.url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 100,
          method: 'initialize',
          params: {
            protocolVersion: '2025-03-26',
            capabilities: {},
            clientInfo: { name: 'unbrekt', version: '2.1.0' }
          }
        }),
        timeoutMs,
        blockPrivate: options.blockPrivate,
        allowInsecureHttp: options.allowInsecureHttp,
        requireHttps
      });

      if (initRes.status >= 200 && initRes.status < 300) {
        const sessionHeaders = { ...headers };
        const sessionId = initRes.headers['mcp-session-id'];
        if (sessionId) {
          sessionHeaders['Mcp-Session-Id'] = sessionId;
        }
        await safePinnedRequest(options.url, {
          method: 'POST',
          headers: sessionHeaders,
          body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
          timeoutMs,
          blockPrivate: options.blockPrivate,
          allowInsecureHttp: options.allowInsecureHttp,
          requireHttps
        }).catch(() => {});

        callRes = await safePinnedRequest(options.url, {
          method: 'POST',
          headers: sessionHeaders,
          body: callBody,
          timeoutMs,
          blockPrivate: options.blockPrivate,
          allowInsecureHttp: options.allowInsecureHttp,
          requireHttps
        });
        if (callRes.status >= 200 && callRes.status < 300) {
          rpcData = parseMcpRpcResponse(callRes.text, callRes.headers['content-type']);
        }
      }
    }

    const latencyMs = Math.max(1, Date.now() - startedAt);

    if (callRes.status < 200 || callRes.status >= 300) {
      return {
        status: 'failed',
        tool: selectedTool.name,
        latencyMs,
        checkedAt,
        error: `Canary HTTP ${callRes.status}: ${callRes.statusText || 'Request failed'}`
      };
    }

    if (!rpcData) {
      rpcData = parseMcpRpcResponse(callRes.text, callRes.headers['content-type']);
    }

    if (rpcData?.error) {
      return {
        status: 'failed',
        tool: selectedTool.name,
        latencyMs,
        checkedAt,
        error: `MCP RPC error (${rpcData.error.code ?? 'unknown'}): ${rpcData.error.message || 'Unknown error'}`
      };
    }

    const resultPayload = rpcData?.result ?? rpcData;
    if (resultPayload?.isError === true) {
      return {
        status: 'failed',
        tool: selectedTool.name,
        latencyMs,
        checkedAt,
        error: 'Canary tool call returned result.isError=true.'
      };
    }

    if (selectedTool.outputSchema) {
      const schemaCheck = validateCanaryOutputSchema(selectedTool.outputSchema, resultPayload);
      if (!schemaCheck.valid) {
        return {
          status: 'failed',
          tool: selectedTool.name,
          latencyMs,
          checkedAt,
          outputSchemaValid: false,
          error: schemaCheck.error
        };
      }
      return {
        status: 'passed',
        tool: selectedTool.name,
        latencyMs,
        checkedAt,
        outputSchemaValid: true
      };
    }

    return {
      status: 'passed',
      tool: selectedTool.name,
      latencyMs,
      checkedAt
    };
  } catch (err: any) {
    const latencyMs = Math.max(1, Date.now() - startedAt);
    return {
      status: 'failed',
      tool: selectedTool.name,
      latencyMs,
      checkedAt,
      error: err?.message || 'Canary execution failed'
    };
  }
}
