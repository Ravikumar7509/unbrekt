import { lookup as dnsLookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import type { MCPTool } from './types.js';

const MAX_SCAN_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB max response payload
const MAX_DISCOVERED_TOOLS = 250; // Cap maximum tools per endpoint to prevent DB/memory DoS

const ALWAYS_BLOCKED_RANGES = new BlockList();
ALWAYS_BLOCKED_RANGES.addSubnet('0.0.0.0', 8, 'ipv4');
ALWAYS_BLOCKED_RANGES.addSubnet('169.254.0.0', 16, 'ipv4'); // Link-local & cloud metadata (AWS/GCP/Azure)
ALWAYS_BLOCKED_RANGES.addAddress('100.100.100.200', 'ipv4'); // Alibaba Cloud metadata
ALWAYS_BLOCKED_RANGES.addSubnet('224.0.0.0', 4, 'ipv4'); // Multicast
ALWAYS_BLOCKED_RANGES.addSubnet('240.0.0.0', 4, 'ipv4'); // Reserved / broadcast
ALWAYS_BLOCKED_RANGES.addSubnet('::', 128, 'ipv6'); // Unspecified
ALWAYS_BLOCKED_RANGES.addSubnet('fe80::', 10, 'ipv6'); // Link-local
ALWAYS_BLOCKED_RANGES.addSubnet('ff00::', 8, 'ipv6'); // Multicast
ALWAYS_BLOCKED_RANGES.addAddress('fd00:ec2::254', 'ipv6'); // AWS EC2 IPv6 metadata

const PRIVATE_RANGES = new BlockList();
PRIVATE_RANGES.addSubnet('127.0.0.0', 8, 'ipv4'); // Loopback
PRIVATE_RANGES.addSubnet('10.0.0.0', 8, 'ipv4'); // RFC1918
PRIVATE_RANGES.addSubnet('172.16.0.0', 12, 'ipv4'); // RFC1918
PRIVATE_RANGES.addSubnet('192.168.0.0', 16, 'ipv4'); // RFC1918
PRIVATE_RANGES.addSubnet('100.64.0.0', 10, 'ipv4'); // CGNAT / shared address space
PRIVATE_RANGES.addSubnet('192.0.0.0', 24, 'ipv4'); // IETF protocol assignments
PRIVATE_RANGES.addSubnet('192.0.2.0', 24, 'ipv4'); // TEST-NET-1
PRIVATE_RANGES.addSubnet('198.18.0.0', 15, 'ipv4'); // Benchmarking
PRIVATE_RANGES.addSubnet('198.51.100.0', 24, 'ipv4'); // TEST-NET-2
PRIVATE_RANGES.addSubnet('203.0.113.0', 24, 'ipv4'); // TEST-NET-3
PRIVATE_RANGES.addSubnet('::1', 128, 'ipv6'); // IPv6 loopback
PRIVATE_RANGES.addSubnet('fc00::', 7, 'ipv6'); // Unique Local Addresses (fc00:: - fdff::)
PRIVATE_RANGES.addSubnet('::', 96, 'ipv6'); // Deprecated IPv4-compatible IPv6
PRIVATE_RANGES.addSubnet('2001::', 32, 'ipv6'); // Teredo
PRIVATE_RANGES.addSubnet('2002::', 16, 'ipv6'); // 6to4

/** Extracts embedded dotted or hex IPv4 from IPv4-mapped/compatible IPv6 forms (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:0001). */
function extractEmbeddedIpv4FromIpv6(cleanIp: string): string | null {
  const lower = cleanIp.toLowerCase();
  const dottedMapped = /^(?:::ffff:|0:0:0:0:0:ffff:|::)(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(lower);
  if (dottedMapped && isIP(dottedMapped[1]) === 4) {
    return dottedMapped[1];
  }
  const hexMapped = /^(?:::ffff:|0:0:0:0:0:ffff:)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower);
  if (hexMapped) {
    const hi = parseInt(hexMapped[1], 16);
    const lo = parseInt(hexMapped[2], 16);
    const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    if (isIP(ipv4) === 4) return ipv4;
  }
  return null;
}

function normalizeIpHost(ip: string): { addr: string; family: 'ipv4' | 'ipv6'; embeddedIpv4?: string } | null {
  const clean = ip.split('%')[0]?.trim().replace(/^\[|\]$/g, '');
  if (!clean) return null;
  const familyNum = isIP(clean);
  if (familyNum === 4) return { addr: clean, family: 'ipv4' };
  if (familyNum === 6) {
    const embeddedIpv4 = extractEmbeddedIpv4FromIpv6(clean) ?? undefined;
    return { addr: clean, family: 'ipv6', embeddedIpv4 };
  }
  return null;
}

function isLoopbackHostOrIp(host: string): boolean {
  const clean = host.split('%')[0]?.toLowerCase().replace(/^\[|\]$/g, '');
  if (clean === 'localhost' || clean === '::1') return true;
  if (clean.startsWith('127.') && isIP(clean) === 4) return true;
  const embedded = extractEmbeddedIpv4FromIpv6(clean);
  return Boolean(embedded && embedded.startsWith('127.'));
}

/** Checks whether a literal IP address falls inside forbidden metadata/multicast or private ranges. */
export function assertAllowedTargetIp(ip: string, blockPrivate: boolean): void {
  const parsed = normalizeIpHost(ip);
  if (!parsed) {
    throw new Error('Target address is not a valid IP.');
  }

  if (
    ALWAYS_BLOCKED_RANGES.check(parsed.addr, parsed.family) ||
    (parsed.embeddedIpv4 && ALWAYS_BLOCKED_RANGES.check(parsed.embeddedIpv4, 'ipv4'))
  ) {
    throw new Error('Access to internal cloud metadata or reserved network addresses is forbidden.');
  }

  if (
    blockPrivate &&
    (PRIVATE_RANGES.check(parsed.addr, parsed.family) ||
      (parsed.embeddedIpv4 && PRIVATE_RANGES.check(parsed.embeddedIpv4, 'ipv4')))
  ) {
    throw new Error('Access to private or loopback network addresses is forbidden.');
  }
}

export interface TargetUrlValidationOptions {
  blockPrivate?: boolean;
  /** Require HTTPS protocol (enforced automatically for remote production targets unless allowInsecureHttp is true). */
  requireHttps?: boolean;
  /** Explicit policy exception allowing plaintext HTTP targets in production (disallowed when false). */
  allowInsecureHttp?: boolean;
}

/** Synchronously validates outbound URL syntax, protocol, obfuscated IP encodings, and hostname literals against SSRF. */
export function validateSafeTargetUrl(
  rawUrl: string,
  options: TargetUrlValidationOptions = {}
): URL {
  const blockPrivate = options.blockPrivate ?? process.env.NODE_ENV === 'production';

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid endpoint URL format.');
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const allowInsecurePolicy =
    options.allowInsecureHttp === true || process.env.ALLOW_INSECURE_HTTP_DEPS === 'true';
  const productionRequiresHttps =
    process.env.NODE_ENV === 'production' &&
    !allowInsecurePolicy &&
    (!isLoopbackHostOrIp(host) || blockPrivate);
  const requireHttps = options.requireHttps ?? productionRequiresHttps;

  if (requireHttps && parsed.protocol !== 'https:') {
    throw new Error('HTTPS endpoint URL is required in production (or when auth tokens are configured).');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS endpoint protocols are permitted.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in target URLs are not permitted.');
  }

  // Block alternate IP encodings (pure decimal, hex, octal) and internal DNS suffixes
  if (
    /^\d+$/.test(host) ||
    /^0x[0-9a-f]+/i.test(host) ||
    /^0\d+\./.test(host) ||
    host.endsWith('.internal') ||
    host.endsWith('.local') ||
    host.endsWith('.localhost')
  ) {
    throw new Error('Access to internal or obfuscated network addresses is forbidden.');
  }

  if (host === 'metadata.google.internal') {
    throw new Error('Access to cloud metadata hostnames is forbidden.');
  }

  if (isIP(host)) {
    assertAllowedTargetIp(host, blockPrivate);
  } else if (
    blockPrivate &&
    (host === 'localhost' || host.startsWith('127.'))
  ) {
    throw new Error('Access to private or loopback network addresses is forbidden.');
  }

  return parsed;
}

/**
 * Resolves hostname DNS records and validates every returned IPv4/IPv6 address against SSRF rules.
 * Prevents DNS-rebinding and domain-aliasing tricks (e.g., nip.io / internal A records).
 */
export async function validateSafeTargetUrlAsync(
  rawUrl: string,
  options: TargetUrlValidationOptions = {}
): Promise<{ url: URL; addresses: Array<{ address: string; family: 4 | 6 }> }> {
  const blockPrivate = options.blockPrivate ?? process.env.NODE_ENV === 'production';
  const parsed = validateSafeTargetUrl(rawUrl, {
    blockPrivate,
    requireHttps: options.requireHttps,
    allowInsecureHttp: options.allowInsecureHttp
  });
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  const ipFamily = isIP(host);
  if (ipFamily === 4 || ipFamily === 6) {
    assertAllowedTargetIp(host, blockPrivate);
    return { url: parsed, addresses: [{ address: host, family: ipFamily }] };
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dnsLookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error(`Unable to resolve target hostname: ${host}`);
  }

  if (!records || records.length === 0) {
    throw new Error(`No DNS records found for target hostname: ${host}`);
  }

  const verified: Array<{ address: string; family: 4 | 6 }> = [];
  for (const rec of records) {
    assertAllowedTargetIp(rec.address, blockPrivate);
    const fam = isIP(rec.address);
    if (fam === 4 || fam === 6) {
      verified.push({ address: rec.address, family: fam });
    }
  }

  if (verified.length === 0) {
    throw new Error(`No valid IP addresses resolved for hostname: ${host}`);
  }

  return { url: parsed, addresses: verified };
}

export interface SafePinnedRequestOptions {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  blockPrivate?: boolean;
  requireHttps?: boolean;
  allowInsecureHttp?: boolean;
}

export interface SafePinnedResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  text: string;
}

function normalizeHeaders(rawHeaders: http.IncomingHttpHeaders): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, val] of Object.entries(rawHeaders)) {
    if (typeof val === 'string') {
      result[key.toLowerCase()] = val;
    } else if (Array.isArray(val) && val.length > 0) {
      result[key.toLowerCase()] = val.join(', ');
    }
  }
  return result;
}

/**
 * Executes an outbound HTTP/HTTPS request pinned to DNS-validated IP addresses
 * with redirects rejected and response byte size bounded against memory DoS.
 */
export async function safePinnedRequest(
  rawUrl: string,
  options: SafePinnedRequestOptions = {}
): Promise<SafePinnedResponse> {
  const { url, addresses } = await validateSafeTargetUrlAsync(rawUrl, {
    blockPrivate: options.blockPrivate,
    requireHttps: options.requireHttps,
    allowInsecureHttp: options.allowInsecureHttp
  });

  const timeoutMs = options.timeoutMs ?? 20000;
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { ...(options.headers || {}) };
  if (options.body !== undefined && !headers['Content-Length'] && !headers['content-length']) {
    headers['Content-Length'] = String(Buffer.byteLength(options.body, 'utf8'));
  }

  const transport = url.protocol === 'https:' ? https : http;
  const primary = addresses[0];

  return await new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err: Error) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    };

    const req = transport.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port ? Number(url.port) : undefined,
        path: `${url.pathname}${url.search}`,
        method,
        headers,
        lookup: (_hostname, opts: any, cb) => {
          if (opts?.all) {
            cb(null, addresses);
          } else {
            cb(null, primary.address, primary.family);
          }
        }
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const statusText = res.statusMessage || '';
        const resHeaders = normalizeHeaders(res.headers);

        if (status >= 300 && status < 400) {
          res.resume();
          fail(new Error('HTTP redirects are disabled on outbound security requests.'));
          return;
        }

        const contentLengthHeader = res.headers['content-length'];
        const contentLength = Array.isArray(contentLengthHeader)
          ? contentLengthHeader[0]
          : contentLengthHeader;
        if (contentLength && parseInt(contentLength, 10) > MAX_SCAN_RESPONSE_BYTES) {
          res.destroy();
          fail(new Error('Endpoint response exceeds maximum allowed size (2MB).'));
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;

        res.on('data', (chunk: Buffer) => {
          totalBytes += chunk.length;
          if (totalBytes > MAX_SCAN_RESPONSE_BYTES) {
            res.destroy();
            fail(new Error('Endpoint response payload exceeds maximum allowed size (2MB).'));
            return;
          }
          chunks.push(chunk);
        });

        res.on('end', () => {
          if (!settled) {
            settled = true;
            resolve({
              status,
              statusText,
              headers: resHeaders,
              text: Buffer.concat(chunks, totalBytes).toString('utf8')
            });
          }
        });

        res.on('error', (err) => {
          fail(err);
        });
      }
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Request timed out after ${timeoutMs / 1000} seconds`));
    });

    req.on('error', (err) => {
      fail(err);
    });

    if (options.body !== undefined) {
      req.write(options.body);
    }
    req.end();
  });
}

/** Parses bounded JSON response text. */
function parseBoundedJson(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Endpoint did not return valid JSON.');
  }
}

interface ParsedSseEvent {
  event: string;
  data: string;
}

function parseSseFrames(rawText: string): ParsedSseEvent[] {
  const normalized = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n\n+/);
  const events: ParsedSseEvent[] = [];

  for (const block of blocks) {
    if (!block.trim()) continue;
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith(':')) continue;
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length > 0) {
      const joined = dataLines.join('\n').trim();
      if (joined && joined !== '[DONE]') {
        events.push({ event: eventName, data: joined });
      }
    }
  }

  return events;
}

/** Parses either raw JSON or SSE (`text/event-stream`) MCP JSON-RPC responses into a decoded payload object. */
export function parseMcpRpcResponse(text: string, contentType?: string): any {
  const clean = text.replace(/^\uFEFF/, '').trim();
  if (!clean) {
    return null;
  }

  const looksLikeSse =
    Boolean(contentType?.toLowerCase().includes('text/event-stream')) ||
    /^event:/m.test(clean) ||
    /^data:/m.test(clean);

  if (!looksLikeSse && (clean.startsWith('{') || clean.startsWith('['))) {
    return parseBoundedJson(clean);
  }

  if (looksLikeSse) {
    const frames = parseSseFrames(clean);
    const parsedObjects: any[] = [];
    for (const frame of frames) {
      try {
        parsedObjects.push(JSON.parse(frame.data));
      } catch {
        // Skip non-JSON SSE control/heartbeat messages
      }
    }

    if (parsedObjects.length === 0) {
      throw new Error('MCP SSE response did not contain any valid JSON-RPC payload.');
    }

    const withTools = parsedObjects.find(
      (obj) => Array.isArray(obj?.result?.tools) || Array.isArray(obj?.tools)
    );
    if (withTools) return withTools;

    const withError = parsedObjects.find((obj) => obj?.error);
    if (withError) return withError;

    const withResult = parsedObjects.find((obj) => obj?.result !== undefined);
    if (withResult) return withResult;

    return parsedObjects[parsedObjects.length - 1];
  }

  return parseBoundedJson(clean);
}

/** Normalizes OpenAI Function Calling / Assistant tools array into canonical MCPTool format. */
export function normalizeOpenAITools(data: any): MCPTool[] {
  const toolsArray = Array.isArray(data) ? data : data.tools || data.functions || [];
  return toolsArray.slice(0, MAX_DISCOVERED_TOOLS).map((t: any) => {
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
  timeoutMs: number = 20000,
  requestOptions: TargetUrlValidationOptions = {}
): Promise<MCPTool[]> {
  const trimmed = urlOrJson.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (authToken) {
      headers['Authorization'] = authToken.startsWith('Bearer ') ? authToken : `Bearer ${authToken}`;
    }

    const res = await safePinnedRequest(trimmed, {
      method: 'GET',
      headers,
      timeoutMs,
      blockPrivate: requestOptions.blockPrivate,
      allowInsecureHttp: requestOptions.allowInsecureHttp,
      requireHttps: requestOptions.requireHttps ?? (process.env.NODE_ENV === 'production' && Boolean(authToken) ? true : undefined)
    });

    if (res.status < 200 || res.status >= 300) {
      throw new Error(`OpenAI Schema endpoint returned ${res.status}: ${res.statusText}`);
    }
    const data = parseBoundedJson(res.text);
    return normalizeOpenAITools(data);
  }

  if (Buffer.byteLength(trimmed, 'utf8') > MAX_SCAN_RESPONSE_BYTES) {
    throw new Error('Inline OpenAI schema payload exceeds maximum allowed size (2MB).');
  }
  const parsed = JSON.parse(trimmed);
  return normalizeOpenAITools(parsed);
}

/** Fetches and normalizes OpenAPI or SaaS REST API contract tools */
export async function fetchApiTools(
  url: string,
  authToken?: string,
  timeoutMs: number = 20000,
  requestOptions: TargetUrlValidationOptions = {}
): Promise<MCPTool[]> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (authToken) {
    headers['Authorization'] = authToken.startsWith('Bearer ') ? authToken : `Bearer ${authToken}`;
  }

  const res = await safePinnedRequest(url, {
    method: 'GET',
    headers,
    timeoutMs,
    blockPrivate: requestOptions.blockPrivate,
    allowInsecureHttp: requestOptions.allowInsecureHttp,
    requireHttps: requestOptions.requireHttps ?? (process.env.NODE_ENV === 'production' && Boolean(authToken) ? true : undefined)
  });

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`API endpoint returned ${res.status}: ${res.statusText}`);
  }

  const data = parseBoundedJson(res.text);
  if (Array.isArray(data.tools)) return data.tools.slice(0, MAX_DISCOVERED_TOOLS);
  if (data.paths) {
    // OpenAPI 3.0 specification
    return Object.entries(data.paths)
      .slice(0, MAX_DISCOVERED_TOOLS)
      .map(([path, methods]: any) => ({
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
}

function extractToolsFromParsedPayload(data: any): MCPTool[] | null {
  if (data?.result?.tools && Array.isArray(data.result.tools)) {
    return data.result.tools.slice(0, MAX_DISCOVERED_TOOLS);
  }
  if (data?.tools && Array.isArray(data.tools)) {
    return data.tools.slice(0, MAX_DISCOVERED_TOOLS);
  }
  if (Array.isArray(data)) {
    return data.slice(0, MAX_DISCOVERED_TOOLS);
  }
  return null;
}

/** Legacy HTTP+SSE MCP transport (2024-11-05): GET SSE -> endpoint event -> initialize & tools/list POSTs. */
async function fetchMCPToolsViaLegacySse(
  rawUrl: string,
  baseHeaders: Record<string, string>,
  timeoutMs: number,
  requireHttps: boolean | undefined,
  blockPrivate?: boolean,
  allowInsecureHttp?: boolean
): Promise<MCPTool[]> {
  const { url: baseUrl, addresses } = await validateSafeTargetUrlAsync(rawUrl, {
    requireHttps,
    blockPrivate,
    allowInsecureHttp
  });
  const transport = baseUrl.protocol === 'https:' ? https : http;
  const primary = addresses[0];

  return await new Promise<MCPTool[]>((resolve, reject) => {
    let settled = false;
    let totalBytes = 0;
    let sseBuffer = '';
    let endpointHandled = false;
    let resRef: http.IncomingMessage | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (resRef && !resRef.destroyed) {
        resRef.destroy();
      }
      if (!req.destroyed) {
        req.destroy();
      }
    };

    const fail = (err: Error) => {
      if (!settled) {
        settled = true;
        cleanup();
        reject(err);
      }
    };

    const succeed = (tools: MCPTool[]) => {
      if (!settled) {
        settled = true;
        cleanup();
        resolve(tools);
      }
    };

    const getHeaders: Record<string, string> = {
      Accept: 'text/event-stream'
    };
    if (baseHeaders['Authorization']) {
      getHeaders['Authorization'] = baseHeaders['Authorization'];
    }

    const req = transport.request(
      {
        protocol: baseUrl.protocol,
        hostname: baseUrl.hostname,
        port: baseUrl.port ? Number(baseUrl.port) : undefined,
        path: `${baseUrl.pathname}${baseUrl.search}`,
        method: 'GET',
        headers: getHeaders,
        lookup: (_hostname, opts: any, cb) => {
          if (opts?.all) {
            cb(null, addresses);
          } else {
            cb(null, primary.address, primary.family);
          }
        }
      },
      (res) => {
        resRef = res;
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          fail(new Error('HTTP redirects are disabled on outbound security requests.'));
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          fail(new Error(`Legacy MCP SSE endpoint responded with status ${status}: ${res.statusMessage || ''}`));
          return;
        }

        res.on('data', (chunk: Buffer) => {
          totalBytes += chunk.length;
          if (totalBytes > MAX_SCAN_RESPONSE_BYTES) {
            fail(new Error('MCP SSE response payload exceeds maximum allowed size (2MB).'));
            return;
          }

          sseBuffer += chunk.toString('utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

          let boundaryIdx: number;
          while ((boundaryIdx = sseBuffer.indexOf('\n\n')) !== -1) {
            const rawBlock = sseBuffer.slice(0, boundaryIdx);
            sseBuffer = sseBuffer.slice(boundaryIdx + 2);
            const frames = parseSseFrames(rawBlock);

            for (const frame of frames) {
              if (frame.event === 'endpoint' && !endpointHandled) {
                endpointHandled = true;
                let resolvedEndpoint: URL;
                try {
                  resolvedEndpoint = new URL(frame.data.trim(), baseUrl);
                } catch {
                  fail(new Error('Invalid legacy MCP SSE endpoint path received.'));
                  return;
                }
                if (resolvedEndpoint.origin !== baseUrl.origin) {
                  fail(new Error('Cross-origin legacy MCP SSE endpoint redirect is forbidden.'));
                  return;
                }

                const postUrl = resolvedEndpoint.toString();
                (async () => {
                  const postHeaders: Record<string, string> = {
                    'Content-Type': 'application/json',
                    Accept: 'application/json, text/event-stream'
                  };
                  if (baseHeaders['Authorization']) {
                    postHeaders['Authorization'] = baseHeaders['Authorization'];
                  }

                  await safePinnedRequest(postUrl, {
                    method: 'POST',
                    headers: postHeaders,
                    body: JSON.stringify({
                      jsonrpc: '2.0',
                      id: 1,
                      method: 'initialize',
                      params: {
                        protocolVersion: '2025-03-26',
                        capabilities: {},
                        clientInfo: { name: 'unbrekt', version: '2.1.0' }
                      }
                    }),
                    timeoutMs,
                    blockPrivate,
                    requireHttps
                  });

                  await safePinnedRequest(postUrl, {
                    method: 'POST',
                    headers: postHeaders,
                    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
                    timeoutMs,
                    blockPrivate,
                    requireHttps
                  }).catch(() => {});

                  const listRes = await safePinnedRequest(postUrl, {
                    method: 'POST',
                    headers: postHeaders,
                    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
                    timeoutMs,
                    blockPrivate,
                    requireHttps
                  });

                  if (listRes.status >= 200 && listRes.status < 300 && listRes.text.trim()) {
                    try {
                      const parsed = parseMcpRpcResponse(listRes.text, listRes.headers['content-type']);
                      const inlineTools = extractToolsFromParsedPayload(parsed);
                      if (inlineTools) {
                        succeed(inlineTools);
                      }
                    } catch {
                      // Wait for tools/list result on SSE stream
                    }
                  }
                })().catch((err) => fail(err instanceof Error ? err : new Error(String(err))));
              } else if (frame.event === 'message' || frame.data.trim().startsWith('{')) {
                try {
                  const msg = JSON.parse(frame.data);
                  const tools = extractToolsFromParsedPayload(msg);
                  if (tools && (msg?.id === 2 || msg?.id === undefined || Array.isArray(msg?.result?.tools))) {
                    succeed(tools);
                    return;
                  }
                  if (msg?.id === 2 && msg?.error) {
                    fail(new Error(`MCP RPC error (${msg.error.code ?? 'unknown'}): ${msg.error.message || 'Unknown error'}`));
                    return;
                  }
                } catch {
                  // Ignore non-JSON heartbeat events
                }
              }
            }
          }
        });

        res.on('end', () => {
          if (!settled) {
            fail(new Error('Legacy MCP SSE stream ended before returning tools/list response.'));
          }
        });

        res.on('error', (err) => fail(err));
      }
    );

    timer = setTimeout(() => {
      fail(new Error(`Request timed out after ${timeoutMs / 1000} seconds`));
    }, timeoutMs);

    req.on('error', (err) => fail(err));
    req.end();
  });
}

/** Sends MCP Streamable HTTP (`application/json` & `text/event-stream`), initialize handshake, or legacy HTTP+SSE requests. */
export async function fetchMCPTools(
  url: string,
  authToken?: string,
  timeoutMs: number = 20000,
  requestOptions: TargetUrlValidationOptions = {}
): Promise<MCPTool[]> {
  const blockPrivate = requestOptions.blockPrivate;
  const allowInsecureHttp = requestOptions.allowInsecureHttp;
  const requireHttps =
    requestOptions.requireHttps ??
    (process.env.NODE_ENV === 'production' && Boolean(authToken) ? true : undefined);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    'MCP-Protocol-Version': '2025-03-26'
  };

  if (authToken) {
    headers['Authorization'] = authToken.startsWith('Bearer ')
      ? authToken
      : `Bearer ${authToken}`;
  }

  const toolsListBody = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/list',
    params: {}
  });

  // 1. Fast stateless POST tools/list attempt
  const directResponse = await safePinnedRequest(url, {
    method: 'POST',
    headers,
    body: toolsListBody,
    timeoutMs,
    blockPrivate,
    allowInsecureHttp,
    requireHttps
  });

  if (directResponse.status >= 200 && directResponse.status < 300) {
    const data = parseMcpRpcResponse(directResponse.text, directResponse.headers['content-type']);
    const tools = extractToolsFromParsedPayload(data);
    if (tools) {
      return tools;
    }
    if (!data?.error) {
      throw new Error('Invalid MCP tools/list response format');
    }
  }

  // 2. Legacy HTTP+SSE endpoint detection (server rejects POST on GET-only /sse route with 405)
  if (directResponse.status === 405) {
    return await fetchMCPToolsViaLegacySse(url, headers, timeoutMs, requireHttps, blockPrivate, allowInsecureHttp);
  }

  // 3. Stateful Streamable HTTP initialize + Mcp-Session-Id handshake fallback
  const initResponse = await safePinnedRequest(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 0,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'unbrekt', version: '2.1.0' }
      }
    }),
    timeoutMs,
    blockPrivate,
    allowInsecureHttp,
    requireHttps
  });

  if (initResponse.status === 405) {
    return await fetchMCPToolsViaLegacySse(url, headers, timeoutMs, requireHttps, blockPrivate, allowInsecureHttp);
  }

  if (initResponse.status < 200 || initResponse.status >= 300) {
    // If URL ends in /sse and returned 404/406 on POST, try legacy HTTP+SSE GET stream as final fallback
    const parsedTarget = new URL(url);
    if (
      (initResponse.status === 404 || initResponse.status === 406) &&
      parsedTarget.pathname.toLowerCase().endsWith('/sse')
    ) {
      return await fetchMCPToolsViaLegacySse(url, headers, timeoutMs, requireHttps, blockPrivate, allowInsecureHttp);
    }
    throw new Error(
      `MCP Server responded with status ${initResponse.status}: ${initResponse.statusText}`
    );
  }

  const sessionHeaders: Record<string, string> = { ...headers };
  const sessionId = initResponse.headers['mcp-session-id'];
  if (sessionId) {
    sessionHeaders['Mcp-Session-Id'] = sessionId;
  }

  // Best-effort initialized notification (standard MCP lifecycle)
  await safePinnedRequest(url, {
    method: 'POST',
    headers: sessionHeaders,
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    timeoutMs,
    blockPrivate,
    allowInsecureHttp,
    requireHttps
  }).catch(() => {});

  const sessionToolsResponse = await safePinnedRequest(url, {
    method: 'POST',
    headers: sessionHeaders,
    body: toolsListBody,
    timeoutMs,
    blockPrivate,
    allowInsecureHttp,
    requireHttps
  });

  if (sessionToolsResponse.status < 200 || sessionToolsResponse.status >= 300) {
    throw new Error(
      `MCP Server responded with status ${sessionToolsResponse.status}: ${sessionToolsResponse.statusText}`
    );
  }

  const sessionData = parseMcpRpcResponse(
    sessionToolsResponse.text,
    sessionToolsResponse.headers['content-type']
  );

  if (sessionData?.error) {
    throw new Error(
      `MCP RPC error (${sessionData.error.code ?? 'unknown'}): ${sessionData.error.message || 'Unknown error'}`
    );
  }

  const sessionTools = extractToolsFromParsedPayload(sessionData);
  if (sessionTools) {
    return sessionTools;
  }

  throw new Error('Invalid MCP tools/list response format');
}
