import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import {
  analyzeToolsSecurity,
  calculateToolsHash,
  diffSnapshots,
  fetchApiTools,
  fetchMCPTools,
  fetchOpenAITools,
  normalizeOpenAITools,
  validateSafeTargetUrlAsync,
  type MCPTool,
  type RiskLevel
} from '@unbrekt/core';
import { safeErrorMessage } from '../lib/security.js';

const publicRouter = Router();

const MAX_PLAYGROUND_JSON_BYTES = 128 * 1024;
const MAX_PLAYGROUND_TOOLS = 100;

const playgroundLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: 429,
  message: {
    error: 'Playground rate limit exceeded. Sign up free or run `npx @unbrekt/cli scan` locally for unlimited scans.'
  }
});

const playgroundScanSchema = z.object({
  mode: z.enum(['json', 'url']).default('json'),
  type: z.enum(['mcp', 'openai', 'api']).default('mcp'),
  url: z.string().max(500).optional(),
  toolsJson: z.string().max(MAX_PLAYGROUND_JSON_BYTES).optional(),
  baselineJson: z.string().max(MAX_PLAYGROUND_JSON_BYTES).optional()
});

function parseToolsPayload(rawText: string): MCPTool[] {
  if (Buffer.byteLength(rawText, 'utf8') > MAX_PLAYGROUND_JSON_BYTES) {
    throw new Error('Playground JSON payload exceeds the 128 KB sandbox limit.');
  }

  let parsed: any;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Invalid JSON syntax. Provide an array of MCP/OpenAI tools or a { "tools": [...] } object.');
  }

  let rawList: any[] = [];
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (Array.isArray(parsed?.result?.tools)) {
    rawList = parsed.result.tools;
  } else if (Array.isArray(parsed?.tools)) {
    rawList = parsed.tools;
  } else if (Array.isArray(parsed?.functions)) {
    rawList = parsed.functions;
  } else {
    throw new Error('Expected a tool array `[...]` or an object with `.tools` / `.result.tools`.');
  }

  if (rawList.length === 0) {
    throw new Error('Tool array is empty.');
  }

  const normalized = normalizeOpenAITools(rawList.slice(0, MAX_PLAYGROUND_TOOLS)).map((t: any, idx: number) => ({
    ...t,
    name: typeof t?.name === 'string' && t.name.trim() ? t.name.trim() : `tool_${idx + 1}`,
    inputSchema: t?.inputSchema || rawList[idx]?.inputSchema || { type: 'object', properties: {} },
    ...(rawList[idx]?.outputSchema ? { outputSchema: rawList[idx].outputSchema } : {}),
    ...(rawList[idx]?.annotations ? { annotations: rawList[idx].annotations } : {})
  }));

  return normalized;
}

function summarizeRisk(
  securityFindings: ReturnType<typeof analyzeToolsSecurity>,
  diff: ReturnType<typeof diffSnapshots> | null
): RiskLevel {
  const rank: Record<RiskLevel, number> = { none: 0, low: 1, medium: 2, high: 3, critical: 4 };
  let best: RiskLevel = 'none';
  for (const f of securityFindings) {
    if (rank[f.severity] > rank[best]) best = f.severity;
  }
  if (diff && rank[diff.risk] > rank[best]) {
    best = diff.risk;
  }
  return best;
}

/**
 * Unauthenticated sandbox scanner powering the live Landing Page security & drift playground.
 * Strictly ephemeral (zero database storage) and SSRF-locked against internal/private endpoints.
 */
publicRouter.post('/playground-scan', playgroundLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = playgroundScanSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid playground payload.' });
      return;
    }

    const { mode, type, url, toolsJson, baselineJson } = parse.data;
    let tools: MCPTool[] = [];

    if (mode === 'url') {
      const targetUrl = (url || '').trim();
      if (!targetUrl) {
        res.status(400).json({ error: 'Public endpoint URL is required for URL scan mode.' });
        return;
      }

      try {
        await validateSafeTargetUrlAsync(targetUrl, { blockPrivate: true });
      } catch (ssrfErr: any) {
        res.status(400).json({ error: ssrfErr?.message || 'Target URL is not permitted.' });
        return;
      }

      try {
        if (type === 'openai') {
          tools = await fetchOpenAITools(targetUrl, undefined, 10000, { blockPrivate: true });
        } else if (type === 'api') {
          tools = await fetchApiTools(targetUrl, undefined, 10000, { blockPrivate: true });
        } else {
          tools = await fetchMCPTools(targetUrl, undefined, 10000, { blockPrivate: true });
        }
      } catch (fetchErr: any) {
        const rawMsg = typeof fetchErr?.message === 'string' ? fetchErr.message.trim() : '';
        const cleanMsg =
          rawMsg && rawMsg.length <= 260 && !rawMsg.includes('\n    at ')
            ? rawMsg
            : 'Unable to reach or parse the target endpoint. Verify the URL and protocol type.';
        res.status(400).json({ error: cleanMsg });
        return;
      }
    } else {
      const jsonInput = (toolsJson || '').trim();
      if (!jsonInput) {
        res.status(400).json({ error: 'Paste a tool schema JSON snippet to run instant analysis.' });
        return;
      }
      try {
        tools = parseToolsPayload(jsonInput);
      } catch (parseErr: any) {
        res.status(400).json({ error: parseErr.message || 'Invalid tool JSON payload.' });
        return;
      }
    }

    const boundedTools = tools.slice(0, MAX_PLAYGROUND_TOOLS);
    const hash = calculateToolsHash(boundedTools);
    const securityFindings = analyzeToolsSecurity(boundedTools);

    let diff: ReturnType<typeof diffSnapshots> | null = null;
    if (baselineJson && baselineJson.trim()) {
      try {
        const baselineTools = parseToolsPayload(baselineJson.trim());
        diff = diffSnapshots(baselineTools, boundedTools);
      } catch (baseErr: any) {
        res.status(400).json({ error: `Baseline JSON error: ${baseErr.message}` });
        return;
      }
    }

    const overallRisk = summarizeRisk(securityFindings, diff);
    const hasSecurity = securityFindings.length > 0 || diff?.category === 'security' || diff?.category === 'mixed';
    const hasSchema = Boolean(diff && diff.changes.some((c) => c.category !== 'security'));
    const category = hasSecurity && hasSchema ? 'mixed' : hasSecurity ? 'security' : hasSchema ? 'schema' : 'clean';

    res.status(200).json({
      hash,
      toolCount: boundedTools.length,
      overallRisk,
      category,
      securityFindings,
      diff,
      tools: boundedTools.map((t) => ({
        name: t.name,
        description: (t.description || '').slice(0, 220),
        paramCount: t.inputSchema?.properties ? Object.keys(t.inputSchema.properties).length : 0,
        requiredCount: Array.isArray(t.inputSchema?.required) ? t.inputSchema.required.length : 0
      }))
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Playground scan failed.') });
  }
});

export default publicRouter;
