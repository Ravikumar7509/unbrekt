import type { MCPTool } from './types.js';

/** Validates outbound target URL against SSRF (Server-Side Request Forgery) vectors. */
export function validateSafeTargetUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid endpoint URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS endpoint protocols are permitted.');
  }

  const host = parsed.hostname.toLowerCase();

  // Always block cloud metadata endpoints and 0.0.0.0
  if (
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    host === '0.0.0.0' ||
    host.startsWith('169.254.')
  ) {
    throw new Error('Access to internal cloud metadata or reserved addresses is forbidden.');
  }

  // In production mode, block loopback and private RFC1918 intranet ranges
  if (process.env.NODE_ENV === 'production') {
    const isPrivateOrLoopback =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '[::1]' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);

    if (isPrivateOrLoopback) {
      throw new Error('Scanning private or loopback network addresses is blocked in production.');
    }
  }

  return parsed;
}

/** Normalizes OpenAI Function Calling / Assistant tools array into canonical MCPTool format. */
export function normalizeOpenAITools(data: any): MCPTool[] {
  const toolsArray = Array.isArray(data) ? data : data.tools || data.functions || [];
  return toolsArray.map((t: any) => {
    if (t.function) {
      return {
        name: t.function.name,
        description: t.function.description || '',
        inputSchema: t.function.parameters || { type: 'object' },
        strict: t.function.strict ?? false
      };
    }
    return {
      name: t.name || 'unnamed_tool',
      description: t.description || '',
      inputSchema: t.parameters || t.inputSchema || { type: 'object' },
      strict: t.strict ?? false
    };
  });
}

/** Fetches tools from an OpenAI Structured Outputs or Function Schema endpoint. */
export async function fetchOpenAITools(
  urlOrJson: string,
  authToken?: string,
  timeoutMs: number = 20000
): Promise<MCPTool[]> {
  if (urlOrJson.startsWith('http://') || urlOrJson.startsWith('https://')) {
    validateSafeTargetUrl(urlOrJson);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (authToken) {
        headers['Authorization'] = authToken.startsWith('Bearer ') ? authToken : `Bearer ${authToken}`;
      }

      const res = await fetch(urlOrJson, { headers, signal: controller.signal });
      if (!res.ok) {
        throw new Error(`OpenAI Schema endpoint returned ${res.status}: ${res.statusText}`);
      }
      const data = await res.json();
      return normalizeOpenAITools(data);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  // Parse raw JSON input
  const parsed = JSON.parse(urlOrJson);
  return normalizeOpenAITools(parsed);
}

/** Fetches and normalizes OpenAPI or SaaS REST API contract tools */
export async function fetchApiTools(
  url: string,
  authToken?: string,
  timeoutMs: number = 20000
): Promise<MCPTool[]> {
  validateSafeTargetUrl(url);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (authToken) {
      headers['Authorization'] = authToken.startsWith('Bearer ') ? authToken : `Bearer ${authToken}`;
    }

    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) {
      throw new Error(`API endpoint returned ${res.status}: ${res.statusText}`);
    }

    const data = await res.json();
    if (Array.isArray(data.tools)) return data.tools;
    if (data.paths) {
      // OpenAPI 3.0 specification
      return Object.entries(data.paths).map(([path, methods]: any) => ({
        name: path.replace(/[\/{}]/g, '_').replace(/^_/, ''),
        description: `API route ${path}`,
        inputSchema: { type: 'object', properties: methods }
      }));
    }

    return [
      {
        name: 'api_contract',
        description: 'REST API version contract',
        inputSchema: { type: 'object', properties: data }
      }
    ];
  } finally {
    clearTimeout(timeoutId);
  }
}

/** Sends a JSON-RPC tools/list request to the MCP server and returns parsed tools with timeout protection. */
export async function fetchMCPTools(
  url: string,
  authToken?: string,
  timeoutMs: number = 20000
): Promise<MCPTool[]> {
  validateSafeTargetUrl(url);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream'
    };

    if (authToken) {
      headers['Authorization'] = authToken.startsWith('Bearer ')
        ? authToken
        : `Bearer ${authToken}`;
    }

    const body = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: {}
    });

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`MCP Server responded with status ${response.status}: ${response.statusText}`);
    }

    const data = await response.json();

    // Standard MCP JSON-RPC format: { jsonrpc: '2.0', id: 1, result: { tools: [...] } }
    if (data?.result?.tools && Array.isArray(data.result.tools)) {
      return data.result.tools;
    }

    // Direct format support: { tools: [...] }
    if (data?.tools && Array.isArray(data.tools)) {
      return data.tools;
    }

    // Direct array format: [...]
    if (Array.isArray(data)) {
      return data;
    }

    throw new Error('Invalid MCP tools/list response format');
  } catch (err: any) {
    if (err.name === 'AbortError') {
      throw new Error(`MCP Server request timed out after ${timeoutMs / 1000} seconds`);
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}
