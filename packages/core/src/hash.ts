import crypto from 'node:crypto';
import type { MCPTool } from './types.js';

/** Normalizes object keys alphabetically to ensure consistent JSON formatting. */
export function deterministicStringify(obj: any): string {
  if (obj === null || typeof obj !== 'object') {
    return JSON.stringify(obj);
  }

  if (Array.isArray(obj)) {
    return '[' + obj.map(deterministicStringify).join(',') + ']';
  }

  const sortedKeys = Object.keys(obj).sort();
  const entries = sortedKeys.map(
    (key) => `${JSON.stringify(key)}:${deterministicStringify(obj[key])}`
  );
  return '{' + entries.join(',') + '}';
}

/** Computes a deterministic SHA-256 hexadecimal hash from the tools list. */
export function calculateToolsHash(tools: MCPTool[]): string {
  // Sort tools by tool name deterministically
  const sortedTools = [...tools].sort((a, b) => a.name.localeCompare(b.name));
  const payload = deterministicStringify(sortedTools);
  return crypto.createHash('sha256').update(payload).digest('hex');
}
