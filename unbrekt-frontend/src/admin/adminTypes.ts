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
    subtitle: 'Operational ON/OFF controls and methods (.env gated)'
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

export type EmailProviderMode = 'auto' | 'resend_only' | 'smtp_only' | 'disabled';
export type PaymentProviderType = 'upi_qr' | 'razorpay' | 'stripe' | 'manual';

export interface AdminDynamicPlanTier {
  id: 'free' | 'developer' | 'team' | 'pro' | 'enterprise';
  name: string;
  maxProjects: number;
  maxDependencies: number;
  scanIntervalMinutes: number;
  limitsText: string;
  features: string[];
  isPick: boolean;
  monthlyDiscountPercent?: number;
  annualDiscountPercent?: number;
  pricing: {
    inr: { monthly: number; annual: number };
    usd: { monthly: number; annual: number };
  };
}

export type TrialEligibleTier = 'developer' | 'team' | 'pro';

export interface EnvReadinessStatus {
  paymentsEnvEnabled: boolean;
  trialEnvEnabled: boolean;
  paymentProviderEnv: PaymentProviderType;
  providersConfigured: Record<PaymentProviderType, boolean>;
  razorpayKeyIdPreview: string | null;
  razorpayWebhookConfigured: boolean;
  stripeWebhookConfigured: boolean;
  turnstileEnvMode: 'auto' | 'true' | 'false';
  turnstileEnvReady: boolean;
  emailProviderEnv: EmailProviderMode;
  resendConfigured: boolean;
  smtpConfigured: boolean;
  emailFromEnv: string;
  emailReplyToEnv: string;
  publicSignupEnvEnabled: boolean;
  googleAuthEnvFlag: boolean;
  googleEnvReady: boolean;
  githubAuthEnvFlag: boolean;
  githubEnvReady: boolean;
  scanEnvEnabled: boolean;
  supportEmailEnv: string;
  appTaglineEnv: string;
  jwtExpiresInEnv: string;
  adminJwtExpiresInEnv: string;
}

export interface AdminRuntimeWarnings {
  payments: string | null;
  trial: string | null;
  turnstile: string | null;
  email: string | null;
  publicSignup: string | null;
  googleAuth: string | null;
  githubAuth: string | null;
  scanner: string | null;
}

export interface SystemConfigData {
  paymentsAdminEnabled: boolean;
  paymentsEnabled: boolean;
  paymentProvider: PaymentProviderType;
  trialAdminEnabled: boolean;
  trialEnabledEffective: boolean;
  trialDays: number;
  trialEligiblePlans: TrialEligibleTier[];

  turnstileAdminEnabled: boolean;
  turnstileEnabledEffective: boolean;

  emailProvider: EmailProviderMode;
  emailProviderEffective: EmailProviderMode;

  enablePublicSignupAdmin: boolean;
  enablePublicSignupEffective: boolean;
  enableGoogleAuthAdmin: boolean;
  enableGoogleAuthEffective: boolean;
  enableGithubAuthAdmin: boolean;
  enableGithubAuthEffective: boolean;

  jwtExpiresIn: string;
  jwtExpiresInEffective: string;
  adminJwtExpiresIn: string;
  adminJwtExpiresInEffective: string;

  scanAdminEnabled: boolean;
  scanEnabledEffective: boolean;
  scanTimeoutMs: number;
  maxConcurrentScans: number;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  plans: AdminDynamicPlanTier[];

  envStatus?: EnvReadinessStatus;
  warnings?: AdminRuntimeWarnings;
  bootstrapStatus?: {
    nodeEnv: string;
    appUrl: string;
    apiUrl: string;
    jwtConfigured: boolean;
    encryptionConfigured: boolean;
    superAdminCount: number;
  };
  updatedBy?: string;
}

export interface ClientGatePreview {
  paymentsEffective: boolean;
  paymentsWarning: string | null;
  trialEffective: boolean;
  trialWarning: string | null;
  turnstileEffective: boolean;
  turnstileWarning: string | null;
  emailEffective: EmailProviderMode;
  emailWarning: string | null;
  publicSignupEffective: boolean;
  publicSignupWarning: string | null;
  googleAuthEffective: boolean;
  googleAuthWarning: string | null;
  githubAuthEffective: boolean;
  githubAuthWarning: string | null;
  scannerEffective: boolean;
  scannerWarning: string | null;
}

/** Mirrors backend `.env && Admin` master gate rules for instant UI warnings before Save. */
export function evaluateClientGatePreview(sysForm: SystemConfigData): ClientGatePreview {
  const env = sysForm.envStatus;
  if (!env) {
    return {
      paymentsEffective: sysForm.paymentsEnabled,
      paymentsWarning: sysForm.warnings?.payments ?? null,
      trialEffective: sysForm.trialEnabledEffective,
      trialWarning: sysForm.warnings?.trial ?? null,
      turnstileEffective: sysForm.turnstileEnabledEffective,
      turnstileWarning: sysForm.warnings?.turnstile ?? null,
      emailEffective: sysForm.emailProviderEffective,
      emailWarning: sysForm.warnings?.email ?? null,
      publicSignupEffective: sysForm.enablePublicSignupEffective,
      publicSignupWarning: sysForm.warnings?.publicSignup ?? null,
      googleAuthEffective: sysForm.enableGoogleAuthEffective,
      googleAuthWarning: sysForm.warnings?.googleAuth ?? null,
      githubAuthEffective: sysForm.enableGithubAuthEffective,
      githubAuthWarning: sysForm.warnings?.githubAuth ?? null,
      scannerEffective: sysForm.scanEnabledEffective,
      scannerWarning: sysForm.warnings?.scanner ?? null
    };
  }

  const providerReadyInEnv = Boolean(env.providersConfigured?.[sysForm.paymentProvider]);
  const paymentsEffective = Boolean(
    env.paymentsEnvEnabled && providerReadyInEnv && sysForm.paymentsAdminEnabled
  );
  let paymentsWarning: string | null = null;
  if (sysForm.paymentsAdminEnabled && !env.paymentsEnvEnabled) {
    paymentsWarning =
      'Admin Checkout switch is ON, but PAYMENTS_ENABLED=false in server .env — online checkout remains OFF.';
  } else if (sysForm.paymentsAdminEnabled && env.paymentsEnvEnabled && !providerReadyInEnv) {
    paymentsWarning = `Admin selected ${sysForm.paymentProvider.toUpperCase()}, but its credentials are missing in server .env — checkout remains OFF.`;
  }

  const recurringGatewayActive =
    sysForm.paymentProvider === 'razorpay' || sysForm.paymentProvider === 'stripe';
  const trialAdminOn = sysForm.trialAdminEnabled ?? true;
  const trialEnvOn = env.trialEnvEnabled ?? true;
  const trialEffective = Boolean(
    paymentsEffective && recurringGatewayActive && trialEnvOn && trialAdminOn
  );
  let trialWarning: string | null = null;
  if (trialAdminOn && !trialEnvOn) {
    trialWarning =
      'Admin Trial switch is ON, but TRIAL_ENABLED=false in server .env — free trials remain OFF.';
  } else if (trialAdminOn && !paymentsEffective) {
    trialWarning = 'Online checkout is OFF — free trials require active payments.';
  } else if (trialAdminOn && !recurringGatewayActive) {
    trialWarning =
      `Active method is ${sysForm.paymentProvider.toUpperCase()} — auto-pay free trials require Razorpay or Stripe.`;
  }

  const turnstileEffective = Boolean(env.turnstileEnvReady && sysForm.turnstileAdminEnabled);
  let turnstileWarning: string | null = null;
  if (sysForm.turnstileAdminEnabled && env.turnstileEnvMode === 'false') {
    turnstileWarning =
      'Admin Turnstile switch is ON, but TURNSTILE_ENABLED=false in server .env — Turnstile stays OFF.';
  } else if (sysForm.turnstileAdminEnabled && !env.turnstileEnvReady) {
    turnstileWarning =
      'Turnstile keys (TURNSTILE_SITE_KEY / TURNSTILE_SECRET_KEY) are missing in server .env — Turnstile stays OFF.';
  }

  const emailEffective: EmailProviderMode =
    env.emailProviderEnv === 'disabled' ? 'disabled' : sysForm.emailProvider;
  let emailWarning: string | null = null;
  if (env.emailProviderEnv === 'disabled' && sysForm.emailProvider !== 'disabled') {
    emailWarning =
      'EMAIL_PROVIDER=disabled in server .env — email delivery remains disabled despite Admin mode.';
  } else if (emailEffective === 'resend_only' && !env.resendConfigured) {
    emailWarning = 'RESEND_API_KEY is missing in server .env — Resend delivery cannot send.';
  } else if (emailEffective === 'smtp_only' && !env.smtpConfigured) {
    emailWarning = 'SMTP_USER / SMTP_PASS are missing in server .env — SMTP delivery cannot send.';
  } else if (emailEffective === 'auto' && !env.resendConfigured && !env.smtpConfigured) {
    emailWarning =
      'Neither RESEND_API_KEY nor SMTP credentials are configured in server .env.';
  }

  const publicSignupEffective = Boolean(env.publicSignupEnvEnabled && sysForm.enablePublicSignupAdmin);
  const publicSignupWarning =
    sysForm.enablePublicSignupAdmin && !env.publicSignupEnvEnabled
      ? 'Admin Signup switch is ON, but ENABLE_PUBLIC_SIGNUP=false in server .env — signups stay OFF.'
      : null;

  const googleAuthEffective = Boolean(env.googleEnvReady && sysForm.enableGoogleAuthAdmin);
  let googleAuthWarning: string | null = null;
  if (sysForm.enableGoogleAuthAdmin && !env.googleAuthEnvFlag) {
    googleAuthWarning =
      'Admin Google OAuth switch is ON, but ENABLE_GOOGLE_AUTH=false in server .env — Google Sign-In stays OFF.';
  } else if (sysForm.enableGoogleAuthAdmin && !env.googleEnvReady) {
    googleAuthWarning =
      'GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are missing in server .env — Google Sign-In stays OFF.';
  }

  const githubAuthEffective = Boolean(env.githubEnvReady && sysForm.enableGithubAuthAdmin);
  let githubAuthWarning: string | null = null;
  if (sysForm.enableGithubAuthAdmin && !env.githubAuthEnvFlag) {
    githubAuthWarning =
      'Admin GitHub OAuth switch is ON, but ENABLE_GITHUB_AUTH=false in server .env — GitHub Sign-In stays OFF.';
  } else if (sysForm.enableGithubAuthAdmin && !env.githubEnvReady) {
    githubAuthWarning =
      'GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET are missing in server .env — GitHub Sign-In stays OFF.';
  }

  const scannerEffective = Boolean(env.scanEnvEnabled && sysForm.scanAdminEnabled);
  const scannerWarning =
    sysForm.scanAdminEnabled && !env.scanEnvEnabled
      ? 'Admin Scanner switch is ON, but SCAN_ENABLED=false in server .env — background scans remain OFF.'
      : null;

  return {
    paymentsEffective,
    paymentsWarning,
    trialEffective,
    trialWarning,
    turnstileEffective,
    turnstileWarning,
    emailEffective,
    emailWarning,
    publicSignupEffective,
    publicSignupWarning,
    googleAuthEffective,
    googleAuthWarning,
    githubAuthEffective,
    githubAuthWarning,
    scannerEffective,
    scannerWarning
  };
}
