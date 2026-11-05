export interface DiffLine {
  text: string;
  type: 'same' | 'added' | 'removed';
}

export interface Scenario {
  id: string;
  name: string;
  tag: string;
  version: string;
  cmd: string;
  oldLines: DiffLine[];
  newLines: DiffLine[];
  risk: 'HIGH RISK' | 'CRITICAL' | 'MEDIUM';
  reason: string;
  confidence: string;
  affectedAgent: string;
  meter: number;
}

export const scenarios: Scenario[] = [
  {
    id: 'create_issue',
    name: 'create_issue.diff',
    tag: 'MCP Protocol',
    version: 'v1.4.0 → v1.5.0',
    cmd: '$ depsense diff create_issue',
    oldLines: [
      { text: 'CustomerSupportAgent {', type: 'same' },
      { text: '  tool: "create_issue",', type: 'same' },
      { text: '  params: {', type: 'same' },
      { text: '    title: string,', type: 'same' },
      { text: '    body: string', type: 'same' },
      { text: '-   repository_id: optional', type: 'removed' },
      { text: '  }', type: 'same' },
      { text: '}', type: 'same' }
    ],
    newLines: [
      { text: 'CustomerSupportAgent {', type: 'same' },
      { text: '  tool: "create_issue",', type: 'same' },
      { text: '  params: {', type: 'same' },
      { text: '    title: string,', type: 'same' },
      { text: '    body: string,', type: 'same' },
      { text: '+   repository_id: string (required)', type: 'added' },
      { text: '  }', type: 'same' },
      { text: '}', type: 'same' }
    ],
    risk: 'HIGH RISK',
    reason: 'Parameter "repository_id" is now strictly required.',
    confidence: '94%',
    affectedAgent: 'billing-agent hit',
    meter: 3
  },
  {
    id: 'openai_strict',
    name: 'tools.strict.diff',
    tag: 'Model Provider',
    version: 'gpt-4o-2024-05 → gpt-4o-2024-08',
    cmd: '$ depsense diff openai:tool_calls',
    oldLines: [
      { text: 'lookup_user {', type: 'same' },
      { text: '  type: "function",', type: 'same' },
      { text: '- strict: false', type: 'removed' },
      { text: '- additionalProperties: true', type: 'removed' },
      { text: '}', type: 'same' }
    ],
    newLines: [
      { text: 'lookup_user {', type: 'same' },
      { text: '  type: "function",', type: 'same' },
      { text: '+ strict: true // enforced', type: 'added' },
      { text: '+ additionalProperties: false', type: 'added' },
      { text: '}', type: 'same' }
    ],
    risk: 'CRITICAL',
    reason: 'Target LLM provider now enforces strict JSON schemas without schema fallback.',
    confidence: '99%',
    affectedAgent: 'support-agent affected',
    meter: 4
  },
  {
    id: 'stripe_sub',
    name: 'stripe.sub.diff',
    tag: 'SaaS API',
    version: '2024-04-10 → 2026-10-01',
    cmd: '$ depsense diff stripe:subscriptions',
    oldLines: [
      { text: 'subscription.updated {', type: 'same' },
      { text: '- plan: { id: "price_1" }', type: 'removed' },
      { text: '  customer: "cus_99",', type: 'same' },
      { text: '}', type: 'same' }
    ],
    newLines: [
      { text: 'subscription.updated {', type: 'same' },
      { text: '+ items: { data: [{ price }] }', type: 'added' },
      { text: '  customer: "cus_99",', type: 'same' },
      { text: '}', type: 'same' }
    ],
    risk: 'MEDIUM',
    reason: 'Soft-deprecated plan attribute dropped in favor of items.data array.',
    confidence: '88%',
    affectedAgent: 'billing-agent affected',
    meter: 2
  }
];

export const oldLines = scenarios[0].oldLines;
export const newLines = scenarios[0].newLines;
