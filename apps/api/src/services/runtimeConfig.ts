import { config, normalizeJwtDuration } from '../config.js';
import {
  type EmailProviderMode,
  type IDynamicPlanTier,
  type ISystemConfig,
  type PaymentProviderType,
  getSystemConfig
} from '../models/SystemConfig.js';

export interface EffectiveRuntimeConfig {
  // Payment & Billing (All keys/credentials sourced strictly from .env; .env && Admin gate)
  paymentsEnabled: boolean;
  paymentProvider: PaymentProviderType;
  trialEnabled: boolean;
  trialDays: number;
  trialEligiblePlans: Array<'developer' | 'team' | 'pro'>;
  upiVpa: string;
  upiPayeeName: string;
  razorpayKeyId: string;
  razorpayKeySecret: string;
  razorpayWebhookSecret: string;
  stripePublishableKey: string;
  stripeSecretKey: string;
  stripeWebhookSecret: string;

  // Cloudflare Turnstile (Keys from .env; .env && Admin gate)
  turnstileEnabled: boolean;
  turnstileSiteKey: string;
  turnstileSecretKey: string;
  turnstileSecondarySecretKey: string;

  // Email Engine (API keys & headers from .env; .env mode gate)
  emailProvider: EmailProviderMode;
  resendApiKey: string;
  emailFrom: string;
  emailNoreplyFrom: string;
  emailSupportFrom: string;
  emailReplyTo: string;
  smtpUser: string;
  smtpPass: string;

  // Public Auth & Brand (OAuth keys & brand copy from .env; .env && Admin gate)
  enablePublicSignup: boolean;
  enableGoogleAuth: boolean;
  enableGithubAuth: boolean;
  googleClientId: string;
  googleClientSecret: string;
  githubClientId: string;
  githubClientSecret: string;
  supportEmail: string;
  appTagline: string;
  jwtExpiresIn: string;
  adminJwtExpiresIn: string;

  // Scanner & Governance (.env && Admin gate for scanner ON/OFF)
  scanEnabled: boolean;
  scanTimeoutMs: number;
  maxConcurrentScans: number;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  plans: IDynamicPlanTier[];
}

export interface PublicRuntimeConfig {
  turnstileEnabled: boolean;
  turnstileSiteKey: string;
  enablePublicSignup: boolean;
  enableGoogleAuth: boolean;
  enableGithubAuth: boolean;
  googleClientId: string;
  githubClientId: string;
  supportEmail: string;
  appTagline: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
}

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

export interface SanitizedAdminConfig {
  // Operational toggles & live effective states
  paymentsAdminEnabled: boolean;
  paymentsEnabled: boolean;
  paymentProvider: PaymentProviderType;
  trialAdminEnabled: boolean;
  trialEnabledEffective: boolean;
  trialDays: number;
  trialEligiblePlans: Array<'developer' | 'team' | 'pro'>;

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
  plans: IDynamicPlanTier[];

  envStatus: EnvReadinessStatus;
  warnings: AdminRuntimeWarnings;
  bootstrapStatus: {
    nodeEnv: string;
    appUrl: string;
    apiUrl: string;
    jwtConfigured: boolean;
    encryptionConfigured: boolean;
    superAdminCount: number;
  };
  updatedBy?: string;
  updatedAt?: Date;
}

const VALID_PAYMENT_PROVIDERS: ReadonlySet<string> = new Set([
  'upi_qr',
  'razorpay',
  'stripe',
  'manual'
]);

const VALID_EMAIL_MODES: ReadonlySet<string> = new Set([
  'auto',
  'resend_only',
  'smtp_only',
  'disabled'
]);

function evaluateRuntimeSnapshot(sys: ISystemConfig) {
  // 1. All API keys, secrets, client IDs & sender addresses read strictly from .env
  const upiVpa = (config.UPI_VPA || '').trim();
  const upiPayeeName = (config.UPI_PAYEE_NAME || 'Unbrekt').trim() || 'Unbrekt';
  const razorpayKeyId = (config.RAZORPAY_KEY_ID || '').trim();
  const razorpayKeySecret = (config.RAZORPAY_KEY_SECRET || '').trim();
  const razorpayWebhookSecret = (config.RAZORPAY_WEBHOOK_SECRET || '').trim();
  const stripePublishableKey = (config.STRIPE_PUBLISHABLE_KEY || '').trim();
  const stripeSecretKey = (config.STRIPE_SECRET_KEY || '').trim();
  const stripeWebhookSecret = (config.STRIPE_WEBHOOK_SECRET || '').trim();

  const turnstileSiteKey = (config.TURNSTILE_SITE_KEY || '').trim();
  const turnstileSecretKey = (config.TURNSTILE_SECRET_KEY || '').trim();
  const turnstileSecondarySecretKey = (config.TURNSTILE_SECONDARY_SECRET_KEY || '').trim();

  const resendApiKey = (config.RESEND_API_KEY || '').trim();
  const smtpUser = (config.SMTP_USER || '').trim();
  const smtpPass = (config.SMTP_PASS || '').trim();

  const googleClientId = (config.GOOGLE_CLIENT_ID || '').trim();
  const googleClientSecret = (config.GOOGLE_CLIENT_SECRET || '').trim();
  const githubClientId = (config.GITHUB_CLIENT_ID || '').trim();
  const githubClientSecret = (config.GITHUB_CLIENT_SECRET || '').trim();

  // 2. Payment operational gate: Master .env && Provider .env keys && Admin switch
  const paymentProvider: PaymentProviderType =
    sys.paymentProvider && VALID_PAYMENT_PROVIDERS.has(sys.paymentProvider)
      ? sys.paymentProvider
      : config.PAYMENT_PROVIDER;

  const providersConfigured: Record<PaymentProviderType, boolean> = {
    razorpay: Boolean(razorpayKeyId && razorpayKeySecret),
    stripe: Boolean(stripeSecretKey),
    upi_qr: Boolean(upiVpa),
    manual: true
  };

  const paymentsAdminEnabled = sys.paymentsEnabled !== false;
  const providerReadyInEnv = providersConfigured[paymentProvider];
  const paymentsEnabled = config.PAYMENTS_ENABLED && providerReadyInEnv && paymentsAdminEnabled;

  let paymentsWarning: string | null = null;
  if (paymentsAdminEnabled && !config.PAYMENTS_ENABLED) {
    paymentsWarning =
      'Admin Checkout switch is ON, but PAYMENTS_ENABLED=false in server .env — online checkout remains OFF.';
  } else if (paymentsAdminEnabled && config.PAYMENTS_ENABLED && !providerReadyInEnv) {
    paymentsWarning = `Admin selected ${paymentProvider.toUpperCase()}, but its credentials are missing in server .env — checkout remains OFF.`;
  }

  // 2B. 7-Day Free Trial + Auto-Pay operational gate
  const VALID_TRIAL_PLANS = new Set(['developer', 'team', 'pro']);
  const trialDays =
    typeof sys.trialDays === 'number' && Number.isFinite(sys.trialDays)
      ? Math.min(30, Math.max(1, Math.round(sys.trialDays)))
      : 7;
  const trialEligiblePlans: Array<'developer' | 'team' | 'pro'> = Array.isArray(sys.trialEligiblePlans)
    ? (sys.trialEligiblePlans.filter((p) => VALID_TRIAL_PLANS.has(p)) as Array<
        'developer' | 'team' | 'pro'
      >)
    : ['developer', 'team', 'pro'];
  const trialAdminEnabled = sys.trialEnabled !== false;
  const supportsRecurringMandate = paymentProvider === 'razorpay' || paymentProvider === 'stripe';
  const trialEnabled =
    config.TRIAL_ENABLED &&
    paymentsEnabled &&
    trialAdminEnabled &&
    supportsRecurringMandate &&
    trialEligiblePlans.length > 0;

  let trialWarning: string | null = null;
  if (trialAdminEnabled && !config.TRIAL_ENABLED) {
    trialWarning =
      'Admin Free Trial switch is ON, but TRIAL_ENABLED=false in server .env — free trials remain OFF.';
  } else if (trialAdminEnabled && !supportsRecurringMandate) {
    trialWarning = `Free Trial requires Razorpay or Stripe auto-pay mandates — unavailable with ${paymentProvider.toUpperCase()}.`;
  } else if (trialAdminEnabled && !paymentsEnabled) {
    trialWarning =
      'Free Trial is ON, but online checkout is currently OFF — enable checkout to offer trials.';
  }

  // 3. Turnstile operational gate: Master .env && Keys in .env && Admin switch
  const hasTurnstileKeys = Boolean(
    turnstileSiteKey && (turnstileSecretKey || turnstileSecondarySecretKey)
  );
  const turnstileEnvReady = config.TURNSTILE_ENABLED !== 'false' && hasTurnstileKeys;
  const turnstileAdminEnabled = sys.turnstileEnabled !== false;
  const turnstileEnabled = turnstileEnvReady && turnstileAdminEnabled;

  let turnstileWarning: string | null = null;
  if (turnstileAdminEnabled && config.TURNSTILE_ENABLED === 'false') {
    turnstileWarning =
      'Admin Turnstile switch is ON, but TURNSTILE_ENABLED=false in server .env — Turnstile stays OFF.';
  } else if (turnstileAdminEnabled && !hasTurnstileKeys) {
    turnstileWarning =
      'Turnstile keys (TURNSTILE_SITE_KEY / TURNSTILE_SECRET_KEY) are missing in server .env — Turnstile stays OFF.';
  }

  // 4. Email delivery operational gate: Master .env not disabled && Admin provider choice
  const resendConfigured = Boolean(resendApiKey);
  const smtpConfigured = Boolean(smtpUser && smtpPass);
  const emailProviderChoice: EmailProviderMode =
    sys.emailProvider && VALID_EMAIL_MODES.has(sys.emailProvider)
      ? sys.emailProvider
      : config.EMAIL_PROVIDER;

  const emailProviderEffective: EmailProviderMode =
    config.EMAIL_PROVIDER === 'disabled' ? 'disabled' : emailProviderChoice;

  let emailWarning: string | null = null;
  if (config.EMAIL_PROVIDER === 'disabled' && emailProviderChoice !== 'disabled') {
    emailWarning =
      'EMAIL_PROVIDER=disabled in server .env — email delivery remains disabled despite Admin mode.';
  } else if (emailProviderEffective === 'resend_only' && !resendConfigured) {
    emailWarning = 'RESEND_API_KEY is missing in server .env — Resend delivery cannot send.';
  } else if (emailProviderEffective === 'smtp_only' && !smtpConfigured) {
    emailWarning = 'SMTP_USER / SMTP_PASS are missing in server .env — SMTP delivery cannot send.';
  } else if (emailProviderEffective === 'auto' && !resendConfigured && !smtpConfigured) {
    emailWarning =
      'Neither RESEND_API_KEY nor SMTP credentials are configured in server .env.';
  }

  // 5. Auth operational gates: Master .env && OAuth keys && Admin switch
  const enablePublicSignupAdmin = sys.enablePublicSignup !== false;
  const enablePublicSignup = config.ENABLE_PUBLIC_SIGNUP && enablePublicSignupAdmin;
  const publicSignupWarning =
    enablePublicSignupAdmin && !config.ENABLE_PUBLIC_SIGNUP
      ? 'Admin Signup switch is ON, but ENABLE_PUBLIC_SIGNUP=false in server .env — signups stay OFF.'
      : null;

  const googleEnvReady = config.ENABLE_GOOGLE_AUTH && Boolean(googleClientId && googleClientSecret);
  const enableGoogleAuthAdmin = sys.enableGoogleAuth !== false;
  const enableGoogleAuth = googleEnvReady && enableGoogleAuthAdmin;
  let googleAuthWarning: string | null = null;
  if (enableGoogleAuthAdmin && !config.ENABLE_GOOGLE_AUTH) {
    googleAuthWarning =
      'Admin Google OAuth switch is ON, but ENABLE_GOOGLE_AUTH=false in server .env — Google Sign-In stays OFF.';
  } else if (enableGoogleAuthAdmin && (!googleClientId || !googleClientSecret)) {
    googleAuthWarning =
      'GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are missing in server .env — Google Sign-In stays OFF.';
  }

  const githubEnvReady = config.ENABLE_GITHUB_AUTH && Boolean(githubClientId && githubClientSecret);
  const enableGithubAuthAdmin = sys.enableGithubAuth !== false;
  const enableGithubAuth = githubEnvReady && enableGithubAuthAdmin;
  let githubAuthWarning: string | null = null;
  if (enableGithubAuthAdmin && !config.ENABLE_GITHUB_AUTH) {
    githubAuthWarning =
      'Admin GitHub OAuth switch is ON, but ENABLE_GITHUB_AUTH=false in server .env — GitHub Sign-In stays OFF.';
  } else if (enableGithubAuthAdmin && (!githubClientId || !githubClientSecret)) {
    githubAuthWarning =
      'GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET are missing in server .env — GitHub Sign-In stays OFF.';
  }

  // 6. Scanner operational gate: Master .env SCAN_ENABLED && Admin switch
  const scanAdminEnabled = sys.scanEnabled !== false;
  const scanEnabled = config.SCAN_ENABLED && scanAdminEnabled;
  const scannerWarning =
    scanAdminEnabled && !config.SCAN_ENABLED
      ? 'Admin Scanner switch is ON, but SCAN_ENABLED=false in server .env — background scans remain OFF.'
      : null;

  const effective: EffectiveRuntimeConfig = {
    paymentsEnabled,
    paymentProvider,
    trialEnabled,
    trialDays,
    trialEligiblePlans,
    upiVpa,
    upiPayeeName,
    razorpayKeyId,
    razorpayKeySecret,
    razorpayWebhookSecret,
    stripePublishableKey,
    stripeSecretKey,
    stripeWebhookSecret,

    turnstileEnabled,
    turnstileSiteKey,
    turnstileSecretKey,
    turnstileSecondarySecretKey,

    emailProvider: emailProviderEffective,
    resendApiKey,
    emailFrom: config.EMAIL_FROM,
    emailNoreplyFrom: config.EMAIL_NOREPLY_FROM,
    emailSupportFrom: config.EMAIL_SUPPORT_FROM,
    emailReplyTo: config.EMAIL_REPLY_TO,
    smtpUser,
    smtpPass,

    enablePublicSignup,
    enableGoogleAuth,
    enableGithubAuth,
    googleClientId,
    googleClientSecret,
    githubClientId,
    githubClientSecret,
    supportEmail: (config.SUPPORT_EMAIL || config.EMAIL_REPLY_TO).trim(),
    appTagline: config.APP_TAGLINE.trim(),
    jwtExpiresIn: normalizeJwtDuration(sys.jwtExpiresIn) || config.JWT_EXPIRES_IN,
    adminJwtExpiresIn: normalizeJwtDuration(sys.adminJwtExpiresIn) || config.ADMIN_JWT_EXPIRES_IN,

    scanEnabled,
    scanTimeoutMs: sys.scanTimeoutMs,
    maxConcurrentScans: sys.maxConcurrentScans,
    maintenanceMode: Boolean(sys.maintenanceMode),
    maintenanceMessage: sys.maintenanceMessage,
    plans: sys.plans
  };

  const envStatus: EnvReadinessStatus = {
    paymentsEnvEnabled: config.PAYMENTS_ENABLED,
    trialEnvEnabled: config.TRIAL_ENABLED,
    paymentProviderEnv: config.PAYMENT_PROVIDER,
    providersConfigured,
    razorpayKeyIdPreview: razorpayKeyId ? `${razorpayKeyId.slice(0, 12)}…` : null,
    razorpayWebhookConfigured: Boolean(razorpayWebhookSecret),
    stripeWebhookConfigured: Boolean(stripeWebhookSecret),
    turnstileEnvMode: config.TURNSTILE_ENABLED,
    turnstileEnvReady,
    emailProviderEnv: config.EMAIL_PROVIDER,
    resendConfigured,
    smtpConfigured,
    emailFromEnv: config.EMAIL_FROM,
    emailReplyToEnv: config.EMAIL_REPLY_TO,
    publicSignupEnvEnabled: config.ENABLE_PUBLIC_SIGNUP,
    googleAuthEnvFlag: config.ENABLE_GOOGLE_AUTH,
    googleEnvReady,
    githubAuthEnvFlag: config.ENABLE_GITHUB_AUTH,
    githubEnvReady,
    scanEnvEnabled: config.SCAN_ENABLED,
    supportEmailEnv: effective.supportEmail,
    appTaglineEnv: effective.appTagline,
    jwtExpiresInEnv: config.JWT_EXPIRES_IN,
    adminJwtExpiresInEnv: config.ADMIN_JWT_EXPIRES_IN
  };

  const warnings: AdminRuntimeWarnings = {
    payments: paymentsWarning,
    trial: trialWarning,
    turnstile: turnstileWarning,
    email: emailWarning,
    publicSignup: publicSignupWarning,
    googleAuth: googleAuthWarning,
    githubAuth: githubAuthWarning,
    scanner: scannerWarning
  };

  return {
    effective,
    envStatus,
    warnings,
    adminToggles: {
      paymentsAdminEnabled,
      trialAdminEnabled,
      trialDays,
      trialEligiblePlans,
      turnstileAdminEnabled,
      emailProviderChoice,
      enablePublicSignupAdmin,
      enableGoogleAuthAdmin,
      enableGithubAuthAdmin,
      scanAdminEnabled
    }
  };
}

/** Resolves full live runtime configuration strictly honoring .env as master over Admin operational toggles. */
export async function getEffectiveRuntimeConfig(
  forceRefresh = false
): Promise<EffectiveRuntimeConfig> {
  const sys = await getSystemConfig(forceRefresh);
  return evaluateRuntimeSnapshot(sys).effective;
}

/** Returns public-safe non-secret config for login, signup, password reset, and contact forms. */
export async function getPublicRuntimeConfig(
  forceRefresh = false
): Promise<PublicRuntimeConfig> {
  const effective = await getEffectiveRuntimeConfig(forceRefresh);
  return {
    turnstileEnabled: effective.turnstileEnabled,
    turnstileSiteKey: effective.turnstileSiteKey,
    enablePublicSignup: effective.enablePublicSignup,
    enableGoogleAuth: effective.enableGoogleAuth,
    enableGithubAuth: effective.enableGithubAuth,
    googleClientId: effective.googleClientId,
    githubClientId: effective.githubClientId,
    supportEmail: effective.supportEmail,
    appTagline: effective.appTagline,
    maintenanceMode: effective.maintenanceMode,
    maintenanceMessage: effective.maintenanceMessage
  };
}

/** Returns sanitized Super-Admin operational controls, .env readiness status, and active warnings. */
export async function getSanitizedAdminConfig(
  forceRefresh = false
): Promise<SanitizedAdminConfig> {
  const sys = await getSystemConfig(forceRefresh);
  const { effective, envStatus, warnings, adminToggles } = evaluateRuntimeSnapshot(sys);

  const superAdminCount = config.SUPERADMIN_EMAILS.split(',')
    .map((s) => s.trim())
    .filter(Boolean).length;

  return {
    paymentsAdminEnabled: adminToggles.paymentsAdminEnabled,
    paymentsEnabled: effective.paymentsEnabled,
    paymentProvider: effective.paymentProvider,
    trialAdminEnabled: adminToggles.trialAdminEnabled,
    trialEnabledEffective: effective.trialEnabled,
    trialDays: adminToggles.trialDays,
    trialEligiblePlans: adminToggles.trialEligiblePlans,

    turnstileAdminEnabled: adminToggles.turnstileAdminEnabled,
    turnstileEnabledEffective: effective.turnstileEnabled,

    emailProvider: adminToggles.emailProviderChoice,
    emailProviderEffective: effective.emailProvider,

    enablePublicSignupAdmin: adminToggles.enablePublicSignupAdmin,
    enablePublicSignupEffective: effective.enablePublicSignup,
    enableGoogleAuthAdmin: adminToggles.enableGoogleAuthAdmin,
    enableGoogleAuthEffective: effective.enableGoogleAuth,
    enableGithubAuthAdmin: adminToggles.enableGithubAuthAdmin,
    enableGithubAuthEffective: effective.enableGithubAuth,

    jwtExpiresIn: normalizeJwtDuration(sys.jwtExpiresIn) || '',
    jwtExpiresInEffective: effective.jwtExpiresIn,
    adminJwtExpiresIn: normalizeJwtDuration(sys.adminJwtExpiresIn) || '',
    adminJwtExpiresInEffective: effective.adminJwtExpiresIn,

    scanAdminEnabled: adminToggles.scanAdminEnabled,
    scanEnabledEffective: effective.scanEnabled,
    scanTimeoutMs: sys.scanTimeoutMs,
    maxConcurrentScans: sys.maxConcurrentScans,
    maintenanceMode: Boolean(sys.maintenanceMode),
    maintenanceMessage: sys.maintenanceMessage,
    plans: sys.plans,

    envStatus,
    warnings,
    bootstrapStatus: {
      nodeEnv: config.NODE_ENV,
      appUrl: config.APP_URL,
      apiUrl: config.API_URL,
      jwtConfigured: Boolean(config.JWT_SECRET),
      encryptionConfigured: Boolean(config.ENCRYPTION_KEY),
      superAdminCount
    },
    updatedBy: sys.updatedBy,
    updatedAt: sys.updatedAt
  };
}
