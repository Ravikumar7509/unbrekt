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
    subtitle: 'Mirrors server .env by default; admin edits override with auto-fallback'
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
export type ConfigSourceState = 'env' | 'admin' | 'fallback_env';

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
  effectiveProvidersConfigured?: Record<PaymentProviderType, boolean>;
  razorpayKeyIdPreview: string | null;
  razorpayWebhookConfigured: boolean;
  stripeWebhookConfigured: boolean;
  turnstileEnvMode: 'auto' | 'true' | 'false';
  turnstileEnvEnabled?: boolean;
  turnstileEnvReady: boolean;
  turnstileEffectiveReady?: boolean;
  emailProviderEnv: EmailProviderMode;
  resendConfigured: boolean;
  effectiveResendConfigured?: boolean;
  smtpConfigured: boolean;
  effectiveSmtpConfigured?: boolean;
  emailFromEnv: string;
  emailReplyToEnv: string;
  publicSignupEnvEnabled: boolean;
  googleAuthEnvFlag: boolean;
  googleEnvReady: boolean;
  googleEffectiveReady?: boolean;
  githubAuthEnvFlag: boolean;
  githubEnvReady: boolean;
  githubEffectiveReady?: boolean;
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

export interface AdminCredentialStatus {
  turnstileSiteKey: string;
  hasTurnstileSecretOverride: boolean;
  turnstileSecretPreview: string;
  hasTurnstileSecondaryOverride: boolean;
  turnstileEffectiveSiteKey: string;

  upiVpa: string;
  upiPayeeName: string;
  razorpayKeyId: string;
  hasRazorpaySecretOverride: boolean;
  razorpaySecretPreview: string;
  hasRazorpayWebhookOverride: boolean;
  razorpayWebhookPreview: string;
  stripePublishableKey: string;
  hasStripeSecretOverride: boolean;
  stripeSecretPreview: string;
  hasStripeWebhookOverride: boolean;
  stripeWebhookPreview: string;

  hasResendKeyOverride: boolean;
  resendKeyPreview: string;
  smtpUser: string;
  hasSmtpPassOverride: boolean;
  smtpPassPreview: string;
  emailFrom: string;
  emailReplyTo: string;

  googleClientId: string;
  hasGoogleSecretOverride: boolean;
  githubClientId: string;
  hasGithubSecretOverride: boolean;
  supportEmail: string;
  appTagline: string;
}

export interface AdminOverrideSources {
  turnstile: ConfigSourceState;
  payments: ConfigSourceState;
  trial: ConfigSourceState;
  email: ConfigSourceState;
  publicSignup: ConfigSourceState;
  googleAuth: ConfigSourceState;
  githubAuth: ConfigSourceState;
  scanner: ConfigSourceState;
}

export interface CredentialDraftInput {
  turnstileSiteKey?: string;
  turnstileSecretKey?: string;
  turnstileSecondarySecretKey?: string;
  upiVpa?: string;
  upiPayeeName?: string;
  razorpayKeyId?: string;
  razorpayKeySecret?: string;
  razorpayWebhookSecret?: string;
  stripePublishableKey?: string;
  stripeSecretKey?: string;
  stripeWebhookSecret?: string;
  resendApiKey?: string;
  smtpUser?: string;
  smtpPass?: string;
  emailFrom?: string;
  emailReplyTo?: string;
  googleClientId?: string;
  googleClientSecret?: string;
  githubClientId?: string;
  githubClientSecret?: string;
  supportEmail?: string;
  appTagline?: string;
}

export interface SystemConfigData {
  paymentsAdminEnabled: boolean;
  paymentsEnabled: boolean;
  paymentProvider: PaymentProviderType;
  paymentProviderEffective?: PaymentProviderType;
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

  credentials?: AdminCredentialStatus;
  credentialDraft?: CredentialDraftInput;
  clearKeysDraft?: string[];
  sources?: AdminOverrideSources;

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

/** Previews Admin override + .env fallback readiness cleanly in UI before Save. */
export function evaluateClientGatePreview(sysForm: SystemConfigData): ClientGatePreview {
  const env = sysForm.envStatus;
  const creds = sysForm.credentials;
  const draft = sysForm.credentialDraft || {};
  const cleared = new Set(sysForm.clearKeysDraft || []);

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

  // Payment readiness (Admin draft/override OR .env)
  const hasRazorpayReady =
    Boolean((draft.razorpayKeyId ?? creds?.razorpayKeyId) || env.providersConfigured?.razorpay) &&
    Boolean(
      draft.razorpayKeySecret?.trim() ||
        (!cleared.has('razorpayKeySecret') && creds?.hasRazorpaySecretOverride) ||
        env.providersConfigured?.razorpay
    );
  const hasStripeReady = Boolean(
    draft.stripeSecretKey?.trim() ||
      (!cleared.has('stripeSecretKey') && creds?.hasStripeSecretOverride) ||
      env.providersConfigured?.stripe
  );
  const hasUpiReady = Boolean(
    (!cleared.has('upiVpa') && (draft.upiVpa ?? creds?.upiVpa)?.trim()) ||
      env.providersConfigured?.upi_qr
  );

  const effectiveProviders: Record<PaymentProviderType, boolean> = {
    razorpay: hasRazorpayReady,
    stripe: hasStripeReady,
    upi_qr: hasUpiReady,
    manual: true
  };

  const providerReady = Boolean(effectiveProviders[sysForm.paymentProvider]);
  const envFallbackPaymentsReady =
    env.paymentsEnvEnabled && Boolean(env.providersConfigured?.[env.paymentProviderEnv]);

  let paymentsEffective = Boolean(sysForm.paymentsAdminEnabled && providerReady);
  let paymentsWarning: string | null = null;
  if (sysForm.paymentsAdminEnabled && !providerReady) {
    if (envFallbackPaymentsReady && sysForm.paymentProvider !== env.paymentProviderEnv) {
      paymentsEffective = true;
      paymentsWarning = `${sysForm.paymentProvider.toUpperCase()} keys are missing — will fall back to .env (${env.paymentProviderEnv.toUpperCase()}).`;
    } else {
      paymentsWarning = `Checkout is ON with ${sysForm.paymentProvider.toUpperCase()}, but credentials are missing. Add them below or in server .env.`;
    }
  }

  const effectiveProv =
    !providerReady && envFallbackPaymentsReady ? env.paymentProviderEnv : sysForm.paymentProvider;
  const recurringGatewayActive = effectiveProv === 'razorpay' || effectiveProv === 'stripe';
  const trialAdminOn = sysForm.trialAdminEnabled ?? true;
  const trialEffective = Boolean(paymentsEffective && recurringGatewayActive && trialAdminOn);
  let trialWarning: string | null = null;
  if (trialAdminOn && !paymentsEffective) {
    trialWarning = 'Online checkout is OFF — free trials require active payments.';
  } else if (trialAdminOn && !recurringGatewayActive) {
    trialWarning = `Active method is ${effectiveProv.toUpperCase()} — auto-pay trials require Razorpay or Stripe.`;
  }

  // Turnstile readiness (Admin override OR .env)
  const effectiveTsSite =
    (!cleared.has('turnstileSiteKey') ? (draft.turnstileSiteKey ?? creds?.turnstileSiteKey) : '') ||
    (env.turnstileEnvReady ? 'env' : '');
  const effectiveTsSecretReady = Boolean(
    draft.turnstileSecretKey?.trim() ||
      draft.turnstileSecondarySecretKey?.trim() ||
      (!cleared.has('turnstileSecretKey') && creds?.hasTurnstileSecretOverride) ||
      (!cleared.has('turnstileSecondarySecretKey') && creds?.hasTurnstileSecondaryOverride) ||
      env.turnstileEnvReady
  );
  const turnstileKeysReady = Boolean(effectiveTsSite && effectiveTsSecretReady);
  const turnstileEffective = Boolean(sysForm.turnstileAdminEnabled && turnstileKeysReady);
  const turnstileWarning =
    sysForm.turnstileAdminEnabled && !turnstileKeysReady
      ? 'Turnstile is ON, but Cloudflare Site Key and Secret Key are missing — add them below or in server .env.'
      : null;

  // Email readiness
  const resendReady = Boolean(
    draft.resendApiKey?.trim() ||
      (!cleared.has('resendApiKey') && creds?.hasResendKeyOverride) ||
      env.resendConfigured
  );
  const smtpReady = Boolean(
    ((draft.smtpUser ?? creds?.smtpUser)?.trim() &&
      (draft.smtpPass?.trim() || (!cleared.has('smtpPass') && creds?.hasSmtpPassOverride))) ||
      env.smtpConfigured
  );
  const emailEffective: EmailProviderMode = sysForm.emailProvider;
  let emailWarning: string | null = null;
  if (emailEffective === 'resend_only' && !resendReady) {
    emailWarning = env.smtpConfigured
      ? 'Resend API Key missing — will fall back to .env SMTP if configured.'
      : 'Resend API Key missing — add it below or in server .env.';
  } else if (emailEffective === 'smtp_only' && !smtpReady) {
    emailWarning = env.resendConfigured
      ? 'SMTP credentials missing — will fall back to .env Resend if configured.'
      : 'SMTP User / App Password missing — add them below or in server .env.';
  } else if (emailEffective === 'auto' && !resendReady && !smtpReady) {
    emailWarning = 'Neither Resend API Key nor SMTP credentials are configured yet.';
  }

  // Auth readiness
  const publicSignupEffective = Boolean(sysForm.enablePublicSignupAdmin);
  const googleReady = Boolean(
    ((draft.googleClientId ?? creds?.googleClientId)?.trim() &&
      (draft.googleClientSecret?.trim() ||
        (!cleared.has('googleClientSecret') && creds?.hasGoogleSecretOverride))) ||
      env.googleEffectiveReady ||
      env.googleEnvReady
  );
  const googleAuthEffective = Boolean(sysForm.enableGoogleAuthAdmin && googleReady);
  const googleAuthWarning =
    sysForm.enableGoogleAuthAdmin && !googleReady
      ? 'Google Sign-In is ON, but Google Client ID / Secret are missing.'
      : null;

  const githubReady = Boolean(
    ((draft.githubClientId ?? creds?.githubClientId)?.trim() &&
      (draft.githubClientSecret?.trim() ||
        (!cleared.has('githubClientSecret') && creds?.hasGithubSecretOverride))) ||
      env.githubEffectiveReady ||
      env.githubEnvReady
  );
  const githubAuthEffective = Boolean(sysForm.enableGithubAuthAdmin && githubReady);
  const githubAuthWarning =
    sysForm.enableGithubAuthAdmin && !githubReady
      ? 'GitHub Sign-In is ON, but GitHub Client ID / Secret are missing.'
      : null;

  const scannerEffective = Boolean(sysForm.scanAdminEnabled);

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
    publicSignupWarning: null,
    googleAuthEffective,
    googleAuthWarning,
    githubAuthEffective,
    githubAuthWarning,
    scannerEffective,
    scannerWarning: null
  };
}
