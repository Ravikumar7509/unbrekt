import crypto from 'node:crypto';
import type { MCPTool, MCPToolInputSchema, MCPToolProperty } from './types.js';

const CANONICAL_ARRAY_SET_KEYS = new Set(['required']);
const MAX_CANONICAL_DEPTH = 16;

function uniqueSortedStrings(arr: unknown[]): string[] {
  const seen = new Set<string>();
  for (const item of arr) {
    if (typeof item === 'string') seen.add(item);
  }
  return Array.from(seen).sort();
}

/**
 * Returns a non-mutating canonical clone of a JSON Schema node so semantically equivalent
 * ordering (`required: ["b","a"]` vs `["a","b"]`, union `type` arrays, sorted keys) hashes identically.
 */
export function canonicalizeSchemaNode<T extends MCPToolProperty | MCPToolInputSchema>(
  node: T | undefined,
  depth = 0
): T | undefined {
  if (!node || typeof node !== 'object' || depth > MAX_CANONICAL_DEPTH) {
    return node;
  }

  const clone: Record<string, any> = {};
  for (const key of Object.keys(node).sort()) {
    const val = (node as Record<string, any>)[key];
    if (val === undefined) continue;

    if (CANONICAL_ARRAY_SET_KEYS.has(key) && Array.isArray(val)) {
      clone[key] = uniqueSortedStrings(val);
      continue;
    }

    if (key === 'type' && Array.isArray(val)) {
      clone[key] = uniqueSortedStrings(val);
      continue;
    }

    if (
      (key === 'properties' ||
        key === '$defs' ||
        key === 'definitions' ||
        key === 'patternProperties' ||
        key === 'dependentSchemas') &&
      val &&
      typeof val === 'object' &&
      !Array.isArray(val)
    ) {
      const nestedMap: Record<string, any> = {};
      for (const nestedKey of Object.keys(val).sort()) {
        const nestedVal = val[nestedKey];
        if (nestedVal !== undefined) {
          nestedMap[nestedKey] = canonicalizeSchemaNode(nestedVal, depth + 1);
        }
      }
      clone[key] = nestedMap;
      continue;
    }

    if (
      (key === 'additionalProperties' || key === 'propertyNames' || key === 'not' || key === 'contains') &&
      val &&
      typeof val === 'object' &&
      !Array.isArray(val)
    ) {
      clone[key] = canonicalizeSchemaNode(val, depth + 1);
      continue;
    }

    if (key === 'items') {
      if (Array.isArray(val)) {
        clone[key] = val.map((item) => canonicalizeSchemaNode(item, depth + 1));
      } else if (val && typeof val === 'object') {
        clone[key] = canonicalizeSchemaNode(val, depth + 1);
      } else {
        clone[key] = val;
      }
      continue;
    }

    if ((key === 'prefixItems' || key === 'anyOf' || key === 'oneOf' || key === 'allOf') && Array.isArray(val)) {
      clone[key] = val.map((item) => canonicalizeSchemaNode(item, depth + 1));
      continue;
    }

    clone[key] = val;
  }

  return clone as T;
}

/** Normalizes a tool contract canonically prior to hashing or diffing. */
export function canonicalizeTool(tool: MCPTool): MCPTool {
  return {
    ...tool,
    ...(tool.inputSchema ? { inputSchema: canonicalizeSchemaNode(tool.inputSchema) } : {}),
    ...(tool.outputSchema ? { outputSchema: canonicalizeSchemaNode(tool.outputSchema) } : {})
  };
}

/** Returns canonically sorted tools list. */
export function canonicalizeTools(tools: MCPTool[]): MCPTool[] {
  return [...tools].map(canonicalizeTool).sort((a, b) => a.name.localeCompare(b.name));
}

/** Normalizes object keys alphabetically to ensure consistent JSON formatting. */
export function deterministicStringify(obj: any): string {
  if (obj === null || typeof obj !== 'object') {
    return JSON.stringify(obj);
  }

  if (Array.isArray(obj)) {
    return '[' + obj.map((item) => (item === undefined ? 'null' : deterministicStringify(item))).join(',') + ']';
  }

  const sortedKeys = Object.keys(obj)
    .filter((key) => obj[key] !== undefined)
    .sort();
  const entries = sortedKeys.map(
    (key) => `${JSON.stringify(key)}:${deterministicStringify(obj[key])}`
  );
  return '{' + entries.join(',') + '}';
}

/** Computes a deterministic SHA-256 hexadecimal hash from canonically normalized tool contracts. */
export function calculateToolsHash(tools: MCPTool[]): string {
  const sortedTools = canonicalizeTools(tools);
  const payload = deterministicStringify(sortedTools);
  return crypto.createHash('sha256').update(payload).digest('hex');
}
