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

/**
 * Selects the safest eligible read-only tool for canary probing.
 * Automatically refuses any tool marked with destructiveHint=true.
 */
export function selectSafeCanaryTool(
  tools: MCPTool[],
  requestedToolName?: string,
  providedArgs: Record<string, any> = {}
): { tool?: MCPTool; reason?: string } {
  if (!Array.isArray(tools) || tools.length === 0) {
    return { reason: 'No tools discovered in MCP snapshot.' };
  }

  const trimmedName = (requestedToolName || '').trim();
  if (trimmedName) {
    const match = tools.find((t) => t.name === trimmedName);
    if (!match) {
      return { reason: `Configured canary tool "${trimmedName}" is missing from upstream schema.` };
    }
    if (match.annotations?.destructiveHint === true) {
      return {
        reason: `Configured canary tool "${match.name}" has destructiveHint=true and cannot be probed.`
      };
    }
    return { tool: match };
  }

  const readOnlyCandidates = tools.filter(
    (t) => t.annotations?.readOnlyHint === true && t.annotations?.destructiveHint !== true
  );
  if (readOnlyCandidates.length === 0) {
    return {
      reason:
        'No tool advertises annotations.readOnlyHint=true. Select an explicit read-only canary tool to opt in.'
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

  if (Array.isArray(value) && node.items && !Array.isArray(node.items)) {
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
  const requireHttps = process.env.NODE_ENV === 'production' && Boolean(options.authToken);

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

  const selection = selectSafeCanaryTool(options.tools, options.canaryTool, parsedArgs);
  if (!selection.tool) {
    return {
      status: 'skipped',
      checkedAt,
      error: selection.reason || 'No eligible read-only canary tool found.'
    };
  }

  const selectedTool = selection.tool;

  // Hard security gate: NEVER execute a tool flagged for prompt injection or poisoning
  const securityFindings = analyzeToolSecurity(selectedTool);
  if (securityFindings.length > 0) {
    return {
      status: 'blocked_security',
      tool: selectedTool.name,
      checkedAt,
      error: `Canary execution blocked: security guard flagged "${selectedTool.name}" (${securityFindings[0].ruleId}).`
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
          requireHttps
        }).catch(() => {});

        callRes = await safePinnedRequest(options.url, {
          method: 'POST',
          headers: sessionHeaders,
          body: callBody,
          timeoutMs,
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
