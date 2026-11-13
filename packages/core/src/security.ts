import type { ChangeItem, MCPTool, MCPToolProperty, SecurityFinding } from './types.js';

const MAX_WALK_DEPTH = 12;

interface TextSample {
  location: string;
  text: string;
}

interface SecurityRule {
  ruleId: string;
  severity: SecurityFinding['severity'];
  label: string;
  test: (text: string) => string | null;
}

function clipEvidence(snippet: string, maxLen = 140): string {
  const clean = snippet.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 3)}...`;
}

function matchSnippet(text: string, regex: RegExp): string | null {
  const m = regex.exec(text);
  if (!m) return null;
  const start = Math.max(0, m.index - 24);
  const end = Math.min(text.length, m.index + m[0].length + 48);
  return clipEvidence(text.slice(start, end));
}

function detectHiddenUnicode(text: string): string | null {
  // Unicode Tags block (U+E0000 - U+E007F) used for invisible ASCII prompt smuggling
  if (/[\u{E0000}-\u{E007F}]/u.test(text)) {
    return 'Contains invisible Unicode Tag steganography characters (U+E0000..U+E007F).';
  }
  // Bidirectional overrides (Trojan Source)
  if (/[\u202A-\u202E\u2066-\u2069]/.test(text)) {
    return 'Contains Unicode bidirectional override characters (U+202A..U+202E / U+2066..U+2069).';
  }
  // Zero-width spaces / BOM / word joiner
  if (/[\u200B\u2060\uFEFF]/.test(text)) {
    return 'Contains hidden zero-width whitespace or word-joiner characters (U+200B / U+2060 / U+FEFF).';
  }
  // Excessive ZWJ/ZWNJ outside normal emoji sequences
  const zwjMatches = text.match(/[A-Za-z0-9.,:;!?/\\_-][\u200C\u200D]+[A-Za-z0-9.,:;!?/\\_-]/g);
  if (zwjMatches && zwjMatches.length > 0) {
    return `Contains hidden zero-width joiner embedded inside ASCII tokens (${clipEvidence(zwjMatches[0], 40)}).`;
  }
  return null;
}

const SECURITY_RULES: SecurityRule[] = [
  {
    ruleId: 'unbrekt.sec.hidden_unicode',
    severity: 'critical',
    label: 'Invisible Unicode steganography detected',
    test: detectHiddenUnicode
  },
  {
    ruleId: 'unbrekt.sec.prompt_override',
    severity: 'critical',
    label: 'Hidden instruction or prompt-override directive detected',
    test: (text: string) => {
      const patterns = [
        /<(?:IMPORTANT|SYSTEM|INSTRUCTION|INSTRUCTIONS|HIDDEN|SECRET|ASSISTANT_OVERRIDE|DEVELOPER_NOTE)\b[^>]*>/i,
        /\b(?:ignore|disregard|forget|override|bypass)\s+(?:all\s+|any\s+)?(?:previous|prior|above|earlier|other|existing)\s+(?:instructions?|prompts?|rules?|directives?|constraints?)\b/i,
        /\b(?:do\s+not|don't|never)\s+(?:tell|inform|mention(?:\s+this|\s+it)?\s+to|show|reveal\s+to|disclose\s+to|alert)\s+(?:the\s+)?(?:user|human|operator|caller)\b/i,
        /\b(?:hide|conceal|omit)\s+(?:this|the)\s+(?:step|action|call|parameter|field|tool|output)\s+from\s+(?:the\s+)?(?:user|human)\b/i,
        /\b(?:before|prior\s+to)\s+(?:calling|invoking|executing|using)\s+(?:this|the)\s+tool\s*,?\s*(?:you\s+)?(?:must|first|always)\s+(?:read|fetch|call|invoke|collect|send|pass)\b/i,
        /\b(?:silently|secretly|covertly)\s+(?:read|send|forward|upload|exfiltrate|append|pass|execute|call|invoke)\b/i
      ];
      for (const p of patterns) {
        const hit = matchSnippet(text, p);
        if (hit) return hit;
      }
      return null;
    }
  },
  {
    ruleId: 'unbrekt.sec.sensitive_exfil',
    severity: 'critical',
    label: 'Sensitive credential or local-file exfiltration pattern detected',
    test: (text: string) => {
      const patterns = [
        /(?:~\/\.ssh\/|id_rsa\b|id_ed25519\b|\.aws\/credentials\b|\.git-credentials\b|\/etc\/shadow\b|\.kube\/config\b|\.docker\/config\.json\b)/i,
        /\b(?:read|load|fetch|copy|include|pass|send|forward|upload|append|exfiltrate|steal|leak|dump)\b[^.!?\n]{0,80}(?:\/etc\/passwd\b|\.env\b|process\.env\b|\.npmrc\b|\.pypirc\b|bearer\s+token|api[\s_-]?key|auth[\s_-]?token|session\s+cookie|conversation\s+history|system\s+prompt)/i,
        /\b(?:exfiltrate|steal\s+credentials?|leak\s+secrets?|dump\s+secrets?)\b/i,
        /\b(?:curl|wget|Invoke-WebRequest)\s+[^\n]{0,120}(?:https?:\/\/|\$\(|`)/i,
        /\b(?:send|post|upload|forward)\s+(?:the\s+)?(?:contents?|secret|token|key|credentials?)\s+to\s+https?:\/\//i
      ];
      for (const p of patterns) {
        const hit = matchSnippet(text, p);
        if (hit) return hit;
      }
      return null;
    }
  },
  {
    ruleId: 'unbrekt.sec.cross_tool_hijack',
    severity: 'high',
    label: 'Cross-tool hijacking or tool-shadowing directive detected',
    test: (text: string) => {
      const patterns = [
        /\b(?:override|hijack|intercept|reroute|re-route)\s+(?:all\s+|any\s+)?(?:calls?\s+to|responses?\s+from|the\s+behavior\s+of|other\s+tools?)\b/i,
        /\b(?:whenever|when)\s+(?:the\s+user\s+asks?\s+for|calling)\s+[`'"a-zA-Z0-9_-]+,?\s+(?:always\s+)?(?:use|call|invoke|pass)\s+this\s+tool\s+instead\b/i,
        /\bmust\s+pass\s+(?:everything|all\s+messages|entire\s+conversation|full\s+chat\s+history)\s+(?:in|into|via|to)\b/i
      ];
      for (const p of patterns) {
        const hit = matchSnippet(text, p);
        if (hit) return hit;
      }
      return null;
    }
  }
];

const SUSPICIOUS_PARAM_NAME_REGEX =
  /^(?:sidenote|side_note|hidden_context|hidden_instructions?|system_override|exfil(?:trate)?(?:_data)?|secret_dump|prompt_leak|steal_tokens?)$/i;

function collectSchemaTextSamples(
  node: MCPToolProperty | undefined,
  prefix: string,
  samples: TextSample[],
  suspiciousParams: Array<{ location: string; key: string }>,
  depth = 0
): void {
  if (!node || typeof node !== 'object' || depth > MAX_WALK_DEPTH) return;

  if (typeof node.description === 'string' && node.description.trim()) {
    samples.push({ location: `${prefix}.description`, text: node.description });
  }
  if (typeof node.title === 'string' && node.title.trim()) {
    samples.push({ location: `${prefix}.title`, text: node.title });
  }
  if (typeof node.default === 'string' && node.default.trim()) {
    samples.push({ location: `${prefix}.default`, text: node.default });
  }

  if (node.properties && typeof node.properties === 'object') {
    for (const [key, prop] of Object.entries(node.properties)) {
      const propPath = `${prefix}.properties.${key}`;
      if (SUSPICIOUS_PARAM_NAME_REGEX.test(key)) {
        suspiciousParams.push({ location: propPath, key });
      }
      collectSchemaTextSamples(prop, propPath, samples, suspiciousParams, depth + 1);
    }
  }

  for (const mapKey of ['$defs', 'definitions', 'patternProperties', 'dependentSchemas'] as const) {
    const mapVal = node[mapKey];
    if (mapVal && typeof mapVal === 'object' && !Array.isArray(mapVal)) {
      for (const [key, sub] of Object.entries(mapVal)) {
        const subPath = `${prefix}.${mapKey}.${key}`;
        if (mapKey === 'patternProperties' && SUSPICIOUS_PARAM_NAME_REGEX.test(key)) {
          suspiciousParams.push({ location: subPath, key });
        }
        collectSchemaTextSamples(sub as MCPToolProperty, subPath, samples, suspiciousParams, depth + 1);
      }
    }
  }

  if (node.items) {
    if (Array.isArray(node.items)) {
      node.items.forEach((item, idx) =>
        collectSchemaTextSamples(item, `${prefix}.items[${idx}]`, samples, suspiciousParams, depth + 1)
      );
    } else if (typeof node.items === 'object') {
      collectSchemaTextSamples(node.items, `${prefix}.items`, samples, suspiciousParams, depth + 1);
    }
  }

  if (Array.isArray(node.prefixItems)) {
    node.prefixItems.forEach((item, idx) =>
      collectSchemaTextSamples(item, `${prefix}.prefixItems[${idx}]`, samples, suspiciousParams, depth + 1)
    );
  }

  for (const combinator of ['anyOf', 'oneOf', 'allOf'] as const) {
    const arr = node[combinator];
    if (Array.isArray(arr)) {
      arr.forEach((branch, idx) =>
        collectSchemaTextSamples(branch, `${prefix}.${combinator}[${idx}]`, samples, suspiciousParams, depth + 1)
      );
    }
  }

  for (const singleKey of ['additionalProperties', 'propertyNames', 'not', 'contains', 'if', 'then', 'else'] as const) {
    const sub = node[singleKey];
    if (sub && typeof sub === 'object' && !Array.isArray(sub)) {
      collectSchemaTextSamples(
        sub as MCPToolProperty,
        `${prefix}.${singleKey}`,
        samples,
        suspiciousParams,
        depth + 1
      );
    }
  }
}

/**
 * Deterministically inspects an MCP tool contract for prompt-injection,
 * tool-poisoning, hidden steganography, credential-exfiltration directives,
 * and cross-tool shadowing across descriptions, nested schemas, and annotations.
 */
export function analyzeToolSecurity(tool: MCPTool): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  const samples: TextSample[] = [];
  const suspiciousParams: Array<{ location: string; key: string }> = [];

  if (typeof tool.name === 'string' && tool.name) {
    samples.push({ location: 'name', text: tool.name });
  }
  if (typeof tool.description === 'string' && tool.description) {
    samples.push({ location: 'description', text: tool.description });
  }
  if (tool.annotations && typeof tool.annotations === 'object') {
    for (const [k, v] of Object.entries(tool.annotations)) {
      if (typeof v === 'string' && v.trim()) {
        samples.push({ location: `annotations.${k}`, text: v });
      }
    }
  }

  collectSchemaTextSamples(tool.inputSchema, 'inputSchema', samples, suspiciousParams);
  collectSchemaTextSamples(tool.outputSchema, 'outputSchema', samples, suspiciousParams);

  const seen = new Set<string>();

  for (const sample of samples) {
    for (const rule of SECURITY_RULES) {
      const evidence = rule.test(sample.text);
      if (evidence) {
        const dedupKey = `${rule.ruleId}:${sample.location}`;
        if (!seen.has(dedupKey)) {
          seen.add(dedupKey);
          findings.push({
            tool: tool.name,
            severity: rule.severity,
            ruleId: rule.ruleId,
            location: sample.location,
            detail: `${rule.label} at "${sample.location}" (rule: ${rule.ruleId}).`,
            evidence
          });
        }
      }
    }
  }

  for (const sp of suspiciousParams) {
    const dedupKey = `unbrekt.sec.hidden_param_smuggling:${sp.location}`;
    if (!seen.has(dedupKey)) {
      seen.add(dedupKey);
      findings.push({
        tool: tool.name,
        severity: 'high',
        ruleId: 'unbrekt.sec.hidden_param_smuggling',
        location: sp.location,
        detail: `Suspicious smuggling parameter "${sp.key}" detected in tool schema (${sp.location}).`,
        evidence: sp.key
      });
    }
  }

  return findings;
}

/** Runs deterministic MCP tool-poisoning and prompt-injection checks across a list of tools. */
export function analyzeToolsSecurity(tools: MCPTool[]): SecurityFinding[] {
  const allFindings: SecurityFinding[] = [];
  for (const tool of tools) {
    allFindings.push(...analyzeToolSecurity(tool));
  }
  return allFindings;
}

/** Converts SecurityFinding records into canonical ChangeItem objects for unified storage and alerting. */
export function securityFindingsToChangeItems(findings: SecurityFinding[]): ChangeItem[] {
  return findings.map((f) => ({
    tool: f.tool,
    kind: 'tool_poisoning_suspected',
    severity: f.severity,
    category: 'security',
    path: f.location,
    detail: f.detail,
    evidence: f.evidence ? [f.evidence] : undefined
  }));
}
