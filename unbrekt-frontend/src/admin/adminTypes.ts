export type AdminTab =
  | 'users'
  | 'pricing'
  | 'controls'
  | 'transactions'
  | 'dependencies'
  | 'logs'
  | 'inquiries'
  | 'audit';

export const ADMIN_TAB_META: Record<AdminTab, { title: string; subtitle: string }> = {
  users: {
    title: 'Users & RBAC',
    subtitle: 'Accounts, tiers, roles, and access control'
  },
  dependencies: {
    title: 'Dependencies',
    subtitle: 'Global monitored MCP endpoints and scan state'
  },
  logs: {
    title: 'Drifts & Alerts',
    subtitle: 'Live global schema drift and dispatch history'
  },
  inquiries: {
    title: 'Inquiries',
    subtitle: 'Inbound contact leads and enterprise requests'
  },
  transactions: {
    title: 'Payments / UTR',
    subtitle: 'Subscription orders and manual UTR approvals'
  },
  pricing: {
    title: 'Price & Quotas',
    subtitle: 'Dynamic tier pricing, discounts, and scanner limits'
  },
  controls: {
    title: 'Live Controls',
    subtitle: 'Runtime Turnstile, email, OAuth, and payment secrets'
  },
  audit: {
    title: 'Audit Logs',
    subtitle: 'Tamper-evident Super-Admin governance trail'
  }
};

export interface AdminMetrics {
  totalUsers: number;
  totalProjects: number;
  totalDependencies: number;
  healthyDependenciesCount: number;
  failingDependenciesCount: number;
  totalDrifts: number;
  totalAlertsSent: number;
  newInquiriesCount: number;
  pendingPaymentsCount: number;
  plans: Record<string, number>;
}
