export interface ScanEvent {
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  tool: string;
  detail: string;
  affectedAgent: string;
}

export const scanEvents: ScanEvent[] = [
  {
    severity: 'HIGH',
    tool: 'create_issue',
    detail: 'repository_id is now required',
    affectedAgent: 'billing-agent'
  },
  {
    severity: 'CRITICAL',
    tool: 'stripe-api',
    detail: 'enum value "all" removed from list_charges',
    affectedAgent: 'support-agent'
  },
  {
    severity: 'MEDIUM',
    tool: 'slack-bot',
    detail: 'scope chat:write:bot migrated to granular',
    affectedAgent: 'search-agent'
  }
];
