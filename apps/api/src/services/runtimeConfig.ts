import { config, normalizeJwtDuration } from '../config.js';
import { decryptToken } from '../lib/crypto.js';
import {
  type EmailProviderMode,
  type IDynamicPlanTier,
  type ISystemConfig,
  type PaymentProviderType,
  getSystemConfig
} from '../models/SystemConfig.js';

export type ConfigSourceState = 'env' | 'admin' | 'fallback_env';

export interface EffectiveRuntimeConfig {
  // Payment & Billing (Admin override with automatic .env fallback)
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

  // Cloudflare Turnstile (Admin override with automatic .env fallback)
  turnstileEnabled: boolean;
  turnstileSiteKey: string;
  turnstileSecretKey: string;
  turnstileSecondarySecretKey: string;

  // Email Engine (Admin override with automatic .env fallback)
  emailProvider: EmailProviderMode;
  resendApiKey: string;
  emailFrom: string;
  emailNoreplyFrom: string;
  emailSupportFrom: string;
  emailReplyTo: string;
  smtpUser: string;
  smtpPass: string;

  // Public Auth & Brand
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

  // Scanner & Governance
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
  effectiveProvidersConfigured: Record<PaymentProviderType, boolean>;
  razorpayKeyIdPreview: string | null;
  razorpayWebhookConfigured: boolean;
  stripeWebhookConfigured: boolean;
  turnstileEnvMode: 'auto' | 'true' | 'false';
  turnstileEnvEnabled: boolean;
  turnstileEnvReady: boolean;
  turnstileEffectiveReady: boolean;
  emailProviderEnv: EmailProviderMode;
  resendConfigured: boolean;
  effectiveResendConfigured: boolean;
  smtpConfigured: boolean;
  effectiveSmtpConfigured: boolean;
  emailFromEnv: string;
  emailReplyToEnv: string;
  publicSignupEnvEnabled: boolean;
  googleAuthEnvFlag: boolean;
  googleEnvReady: boolean;
  googleEffectiveReady: boolean;
  githubAuthEnvFlag: boolean;
  githubEnvReady: boolean;
  githubEffectiveReady: boolean;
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

export interface SanitizedAdminConfig {
  // Operational toggles & live effective states
  paymentsAdminEnabled: boolean;
  paymentsEnabled: boolean;
  paymentProvider: PaymentProviderType;
  paymentProviderEffective: PaymentProviderType;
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

  credentials: AdminCredentialStatus;
  sources: AdminOverrideSources;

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

function safeDecryptOverride(encrypted?: string | null): { value: string; failed: boolean } {
  const trimmed = (encrypted || '').trim();
  if (!trimmed) return { value: '', failed: false };
  try {
    return { value: decryptToken(trimmed).trim(), failed: false };
  } catch {
    return { value: '', failed: true };
  }
}

function maskSecretValue(plain?: string | null, prefix = ''): string {
  const clean = (plain || '').trim();
  if (!clean) return '';
  const suffix = clean.length >= 4 ? clean.slice(-4) : '';
  return suffix ? `${prefix}••••${suffix}` : `${prefix}••••`;
}

function buildEnvBaselineConfig(plans: IDynamicPlanTier[]): {
  envConfig: EffectiveRuntimeConfig;
  providersConfiguredEnv: Record<PaymentProviderType, boolean>;
  turnstileEnvReady: boolean;
  turnstileEnvEnabled: boolean;
  resendConfiguredEnv: boolean;
  smtpConfiguredEnv: boolean;
  googleEnvReady: boolean;
  githubEnvReady: boolean;
} {
  const upiVpa = (config.UPI_VPA || '').trim();
  const upiPayeeName = (config.UPI_PAYEE_NAME || 'Unbrekt').trim() || 'Unbrekt';
  const razorpayKeyId = (config.RAZORPAY_KEY_ID || '').trim();
  const razorpayKeySecret = (config.RAZORPAY_KEY_SECRET || '').trim();
  const razorpayWebhookSecret = (config.RAZORPAY_WEBHOOK_SECRET || '').trim();
  const stripePublishableKey = (config.STRIPE_PUBLISHABLE_KEY || '').trim();
  const stripeSecretKey = (config.STRIPE_SECRET_KEY || '').trim();
  const stripeWebhookSecret = (config.STRIPE_WEBHOOK_SECRET || '').trim();

  const providersConfiguredEnv: Record<PaymentProviderType, boolean> = {
    razorpay: Boolean(razorpayKeyId && razorpayKeySecret),
    stripe: Boolean(stripeSecretKey),
    upi_qr: Boolean(upiVpa),
    manual: true
  };

  const paymentsEnabled =
    config.PAYMENTS_ENABLED && Boolean(providersConfiguredEnv[config.PAYMENT_PROVIDER]);
  const supportsRecurringEnv =
    config.PAYMENT_PROVIDER === 'razorpay' || config.PAYMENT_PROVIDER === 'stripe';
  const trialEnabled = paymentsEnabled && config.TRIAL_ENABLED && supportsRecurringEnv;

  const turnstileSiteKey = (config.TURNSTILE_SITE_KEY || '').trim();
  const turnstileSecretKey = (config.TURNSTILE_SECRET_KEY || '').trim();
  const turnstileSecondarySecretKey = (config.TURNSTILE_SECONDARY_SECRET_KEY || '').trim();
  const turnstileEnvReady = Boolean(
    turnstileSiteKey && (turnstileSecretKey || turnstileSecondarySecretKey)
  );
  const turnstileEnvEnabled = config.TURNSTILE_ENABLED !== 'false' && turnstileEnvReady;

  const resendApiKey = (config.RESEND_API_KEY || '').trim();
  const smtpUser = (config.SMTP_USER || '').trim();
  const smtpPass = (config.SMTP_PASS || '').trim();
  const resendConfiguredEnv = Boolean(resendApiKey);
  const smtpConfiguredEnv = Boolean(smtpUser && smtpPass);

  const googleClientId = (config.GOOGLE_CLIENT_ID || '').trim();
  const googleClientSecret = (config.GOOGLE_CLIENT_SECRET || '').trim();
  const githubClientId = (config.GITHUB_CLIENT_ID || '').trim();
  const githubClientSecret = (config.GITHUB_CLIENT_SECRET || '').trim();

  const googleEnvReady = config.ENABLE_GOOGLE_AUTH && Boolean(googleClientId && googleClientSecret);
  const githubEnvReady = config.ENABLE_GITHUB_AUTH && Boolean(githubClientId && githubClientSecret);

  const envConfig: EffectiveRuntimeConfig = {
    paymentsEnabled,
    paymentProvider: config.PAYMENT_PROVIDER,
    trialEnabled,
    trialDays: 7,
    trialEligiblePlans: ['developer', 'team', 'pro'],
    upiVpa,
    upiPayeeName,
    razorpayKeyId,
    razorpayKeySecret,
    razorpayWebhookSecret,
    stripePublishableKey,
    stripeSecretKey,
    stripeWebhookSecret,

    turnstileEnabled: turnstileEnvEnabled,
    turnstileSiteKey,
    turnstileSecretKey,
    turnstileSecondarySecretKey,

    emailProvider: config.EMAIL_PROVIDER,
    resendApiKey,
    emailFrom: config.EMAIL_FROM,
    emailNoreplyFrom: config.EMAIL_NOREPLY_FROM,
    emailSupportFrom: config.EMAIL_SUPPORT_FROM,
    emailReplyTo: config.EMAIL_REPLY_TO,
    smtpUser,
    smtpPass,

    enablePublicSignup: config.ENABLE_PUBLIC_SIGNUP,
    enableGoogleAuth: googleEnvReady,
    enableGithubAuth: githubEnvReady,
    googleClientId,
    googleClientSecret,
    githubClientId,
    githubClientSecret,
    supportEmail: (config.SUPPORT_EMAIL || config.EMAIL_REPLY_TO).trim(),
    appTagline: config.APP_TAGLINE.trim(),
    jwtExpiresIn: config.JWT_EXPIRES_IN,
    adminJwtExpiresIn: config.ADMIN_JWT_EXPIRES_IN,

    scanEnabled: config.SCAN_ENABLED,
    scanTimeoutMs: config.SCAN_TIMEOUT_MS,
    maxConcurrentScans: config.MAX_CONCURRENT_SCANS,
    maintenanceMode: false,
    maintenanceMessage: 'Unbrekt is undergoing scheduled governance upgrades. Back online shortly.',
    plans
  };

  return {
    envConfig,
    providersConfiguredEnv,
    turnstileEnvReady,
    turnstileEnvEnabled,
    resendConfiguredEnv,
    smtpConfiguredEnv,
    googleEnvReady,
    githubEnvReady
  };
}

function evaluateRuntimeSnapshot(sys: ISystemConfig) {
  const baseline = buildEnvBaselineConfig(sys.plans);
  const {
    envConfig,
    providersConfiguredEnv,
    turnstileEnvReady,
    turnstileEnvEnabled,
    resendConfiguredEnv,
    smtpConfiguredEnv,
    googleEnvReady,
    githubEnvReady
  } = baseline;

  // --- Decrypt admin overrides safely (any failure triggers automatic fallback to .env) ---
  const rzpSecretDec = safeDecryptOverride(sys.encryptedRazorpayKeySecret);
  const rzpWebhookDec = safeDecryptOverride(sys.encryptedRazorpayWebhookSecret);
  const stripeSecretDec = safeDecryptOverride(sys.encryptedStripeSecretKey);
  const stripeWebhookDec = safeDecryptOverride(sys.encryptedStripeWebhookSecret);
  const tsSecretDec = safeDecryptOverride(sys.encryptedTurnstileSecretKey);
  const tsSecSecretDec = safeDecryptOverride(sys.encryptedTurnstileSecondarySecretKey);
  const resendDec = safeDecryptOverride(sys.encryptedResendApiKey);
  const smtpPassDec = safeDecryptOverride(sys.encryptedSmtpPass);
  const googleSecretDec = safeDecryptOverride(sys.encryptedGoogleClientSecret);
  const githubSecretDec = safeDecryptOverride(sys.encryptedGithubClientSecret);

  // --- 1. Cloudflare Turnstile (Admin Override > .env fallback) ---
  const adminTsSite = (sys.turnstileSiteKey || '').trim();
  const adminTsSecret = tsSecretDec.value;
  const adminTsSecSecret = tsSecSecretDec.value;

  let turnstileSiteKey = adminTsSite || envConfig.turnstileSiteKey;
  let turnstileSecretKey = adminTsSecret || envConfig.turnstileSecretKey;
  let turnstileSecondarySecretKey = adminTsSecSecret || envConfig.turnstileSecondarySecretKey;
  let turnstileEffectiveReady = Boolean(
    turnstileSiteKey && (turnstileSecretKey || turnstileSecondarySecretKey)
  );

  const hasTsKeyOverride = Boolean(adminTsSite || adminTsSecret || adminTsSecSecret);
  const hasTsToggleOverride = typeof sys.turnstileEnabled === 'boolean';
  let turnstileSource: ConfigSourceState =
    hasTsKeyOverride || hasTsToggleOverride ? 'admin' : 'env';
  let turnstileWarning: string | null = null;

  // Guard against broken partial admin Turnstile override when .env has valid Turnstile config
  const partialAdminSiteWithoutSecret =
    Boolean(adminTsSite) &&
    !adminTsSecret &&
    !adminTsSecSecret &&
    Boolean(envConfig.turnstileSiteKey && adminTsSite !== envConfig.turnstileSiteKey);

  if ((tsSecretDec.failed || partialAdminSiteWithoutSecret) && turnstileEnvReady) {
    turnstileSiteKey = envConfig.turnstileSiteKey;
    turnstileSecretKey = envConfig.turnstileSecretKey;
    turnstileSecondarySecretKey = envConfig.turnstileSecondarySecretKey;
    turnstileEffectiveReady = turnstileEnvReady;
    turnstileSource = 'fallback_env';
    turnstileWarning = tsSecretDec.failed
      ? 'Admin Turnstile Secret Key could not be decrypted — fell back to .env Turnstile keys.'
      : 'Admin Turnstile Site Key override had no matching Secret Key — fell back to .env Turnstile keys.';
  }

  const turnstileAdminEnabled =
    typeof sys.turnstileEnabled === 'boolean' ? sys.turnstileEnabled : turnstileEnvEnabled;

  let turnstileEnabled = turnstileAdminEnabled && turnstileEffectiveReady;
  if (turnstileAdminEnabled && !turnstileEffectiveReady) {
    if (turnstileEnvEnabled && turnstileSource !== 'fallback_env') {
      // Fallback to working .env Turnstile
      turnstileSiteKey = envConfig.turnstileSiteKey;
      turnstileSecretKey = envConfig.turnstileSecretKey;
      turnstileSecondarySecretKey = envConfig.turnstileSecondarySecretKey;
      turnstileEffectiveReady = turnstileEnvReady;
      turnstileEnabled = true;
      turnstileSource = 'fallback_env';
      turnstileWarning =
        'Admin Turnstile override keys were incomplete — fell back to working .env Turnstile configuration.';
    } else if (!turnstileWarning) {
      turnstileWarning =
        'Turnstile is ON, but Site Key and Secret Key are not set yet. Enter your Cloudflare Turnstile keys below or in server .env.';
    }
  }

  // --- 2. Payment Checkout & Gateways (Admin Override > .env fallback) ---
  const adminUpiVpa = (sys.upiVpa || '').trim();
  const adminUpiPayee = (sys.upiPayeeName || '').trim();
  const adminRzpId = (sys.razorpayKeyId || '').trim();
  const adminRzpSec = rzpSecretDec.value;
  const adminRzpWebhook = rzpWebhookDec.value;
  const adminStripePub = (sys.stripePublishableKey || '').trim();
  const adminStripeSec = stripeSecretDec.value;
  const adminStripeWebhook = stripeWebhookDec.value;

  let upiVpa = adminUpiVpa || envConfig.upiVpa;
  let upiPayeeName = adminUpiPayee || envConfig.upiPayeeName;
  let razorpayKeyId = adminRzpId || envConfig.razorpayKeyId;
  let razorpayKeySecret = adminRzpSec || envConfig.razorpayKeySecret;
  let razorpayWebhookSecret = adminRzpWebhook || envConfig.razorpayWebhookSecret;
  let stripePublishableKey = adminStripePub || envConfig.stripePublishableKey;
  let stripeSecretKey = adminStripeSec || envConfig.stripeSecretKey;
  let stripeWebhookSecret = adminStripeWebhook || envConfig.stripeWebhookSecret;

  const effectiveProvidersConfigured: Record<PaymentProviderType, boolean> = {
    razorpay: Boolean(razorpayKeyId && razorpayKeySecret),
    stripe: Boolean(stripeSecretKey),
    upi_qr: Boolean(upiVpa),
    manual: true
  };

  const hasPaymentKeyOverride = Boolean(
    adminUpiVpa ||
      adminUpiPayee ||
      adminRzpId ||
      adminRzpSec ||
      adminRzpWebhook ||
      adminStripePub ||
      adminStripeSec ||
      adminStripeWebhook
  );
  const hasPaymentToggleOverride =
    typeof sys.paymentsEnabled === 'boolean' || Boolean(sys.paymentProvider);

  const chosenProvider: PaymentProviderType =
    sys.paymentProvider && VALID_PAYMENT_PROVIDERS.has(sys.paymentProvider)
      ? sys.paymentProvider
      : envConfig.paymentProvider;

  const paymentsAdminEnabled =
    typeof sys.paymentsEnabled === 'boolean' ? sys.paymentsEnabled : envConfig.paymentsEnabled;

  let paymentProviderEffective: PaymentProviderType = chosenProvider;
  let paymentsEnabled = paymentsAdminEnabled && effectiveProvidersConfigured[chosenProvider];
  let paymentsSource: ConfigSourceState =
    hasPaymentKeyOverride || hasPaymentToggleOverride ? 'admin' : 'env';
  let paymentsWarning: string | null = null;

  if (rzpSecretDec.failed || stripeSecretDec.failed) {
    razorpayKeyId = envConfig.razorpayKeyId;
    razorpayKeySecret = envConfig.razorpayKeySecret;
    stripeSecretKey = envConfig.stripeSecretKey;
    effectiveProvidersConfigured.razorpay = providersConfiguredEnv.razorpay;
    effectiveProvidersConfigured.stripe = providersConfiguredEnv.stripe;
    paymentsWarning =
      'One or more saved Admin payment secrets could not be decrypted — fell back to .env credentials.';
    paymentsSource = 'fallback_env';
  }

  // Fallback to .env working payment config if Admin override is ON but lacks credentials while .env works
  if (
    paymentsAdminEnabled &&
    !effectiveProvidersConfigured[chosenProvider] &&
    envConfig.paymentsEnabled &&
    providersConfiguredEnv[envConfig.paymentProvider] &&
    chosenProvider !== envConfig.paymentProvider
  ) {
    paymentProviderEffective = envConfig.paymentProvider;
    paymentsEnabled = true;
    paymentsSource = 'fallback_env';
    paymentsWarning = `Admin selected ${chosenProvider.toUpperCase()} without valid credentials — automatically fell back to .env (${envConfig.paymentProvider.toUpperCase()}).`;
  } else if (paymentsAdminEnabled && !effectiveProvidersConfigured[chosenProvider] && !paymentsWarning) {
    paymentsWarning = `Online checkout is ON with ${chosenProvider.toUpperCase()}, but credentials are missing. Add them below or in server .env.`;
  }

  // --- 2B. Free Trial + Auto-Pay ---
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
  const trialAdminEnabled =
    typeof sys.trialEnabled === 'boolean' ? sys.trialEnabled : config.TRIAL_ENABLED;
  const trialSource: ConfigSourceState = typeof sys.trialEnabled === 'boolean' ? 'admin' : 'env';
  const supportsRecurringMandate =
    paymentProviderEffective === 'razorpay' || paymentProviderEffective === 'stripe';
  const trialEnabled =
    paymentsEnabled &&
    trialAdminEnabled &&
    supportsRecurringMandate &&
    trialEligiblePlans.length > 0;

  let trialWarning: string | null = null;
  if (trialAdminEnabled && !supportsRecurringMandate) {
    trialWarning = `Free Trial requires Razorpay or Stripe auto-pay mandates (current method: ${paymentProviderEffective.toUpperCase()}).`;
  } else if (trialAdminEnabled && !paymentsEnabled) {
    trialWarning = 'Free Trial is ON, but online checkout is currently OFF.';
  }

  // --- 3. Email Delivery (Admin Override > .env fallback) ---
  const resendApiKey = resendDec.value || envConfig.resendApiKey;
  const smtpUser = (sys.smtpUser || '').trim() || envConfig.smtpUser;
  const smtpPass = smtpPassDec.value || envConfig.smtpPass;
  const emailFrom = (sys.emailFrom || '').trim() || envConfig.emailFrom;
  const emailNoreplyFrom = (sys.emailNoreplyFrom || '').trim() || envConfig.emailNoreplyFrom;
  const emailSupportFrom = (sys.emailSupportFrom || '').trim() || envConfig.emailSupportFrom;
  const emailReplyTo = (sys.emailReplyTo || '').trim() || envConfig.emailReplyTo;

  const effectiveResendConfigured = Boolean(resendApiKey);
  const effectiveSmtpConfigured = Boolean(smtpUser && smtpPass);

  const hasEmailOverride = Boolean(
    sys.emailProvider ||
      resendDec.value ||
      (sys.smtpUser || '').trim() ||
      smtpPassDec.value ||
      (sys.emailFrom || '').trim() ||
      (sys.emailReplyTo || '').trim()
  );

  let emailProviderEffective: EmailProviderMode =
    sys.emailProvider && VALID_EMAIL_MODES.has(sys.emailProvider)
      ? sys.emailProvider
      : envConfig.emailProvider;
  let emailSource: ConfigSourceState = hasEmailOverride ? 'admin' : 'env';
  let emailWarning: string | null = null;

  if (resendDec.failed || smtpPassDec.failed) {
    emailWarning = 'Saved Admin email credentials could not be decrypted — using .env credentials.';
    emailSource = 'fallback_env';
  } else if (
    emailProviderEffective === 'resend_only' &&
    !effectiveResendConfigured &&
    smtpConfiguredEnv &&
    envConfig.emailProvider !== 'disabled' &&
    envConfig.emailProvider !== 'resend_only'
  ) {
    emailProviderEffective = envConfig.emailProvider;
    emailSource = 'fallback_env';
    emailWarning =
      'Resend Only was selected without a Resend API key — fell back to .env email routing (SMTP).';
  } else if (
    emailProviderEffective === 'smtp_only' &&
    !effectiveSmtpConfigured &&
    resendConfiguredEnv &&
    envConfig.emailProvider !== 'disabled' &&
    envConfig.emailProvider !== 'smtp_only'
  ) {
    emailProviderEffective = envConfig.emailProvider;
    emailSource = 'fallback_env';
    emailWarning =
      'SMTP Only was selected without SMTP credentials — fell back to .env email routing (Resend).';
  } else if (emailProviderEffective === 'resend_only' && !effectiveResendConfigured) {
    emailWarning = 'Resend API Key is missing — add it below or in server .env.';
  } else if (emailProviderEffective === 'smtp_only' && !effectiveSmtpConfigured) {
    emailWarning = 'SMTP User / App Password are missing — add them below or in server .env.';
  } else if (
    emailProviderEffective === 'auto' &&
    !effectiveResendConfigured &&
    !effectiveSmtpConfigured
  ) {
    emailWarning = 'Neither Resend API key nor SMTP credentials are configured yet.';
  }

  // --- 4. Auth & OAuth (Admin Override > .env fallback) ---
  const googleClientId = (sys.googleClientId || '').trim() || envConfig.googleClientId;
  const googleClientSecret = googleSecretDec.value || envConfig.googleClientSecret;
  const githubClientId = (sys.githubClientId || '').trim() || envConfig.githubClientId;
  const githubClientSecret = githubSecretDec.value || envConfig.githubClientSecret;

  const googleEffectiveReady = Boolean(googleClientId && googleClientSecret);
  const githubEffectiveReady = Boolean(githubClientId && githubClientSecret);

  const enablePublicSignupAdmin =
    typeof sys.enablePublicSignup === 'boolean'
      ? sys.enablePublicSignup
      : envConfig.enablePublicSignup;
  const enablePublicSignup = enablePublicSignupAdmin;
  const publicSignupSource: ConfigSourceState =
    typeof sys.enablePublicSignup === 'boolean' ? 'admin' : 'env';

  const enableGoogleAuthAdmin =
    typeof sys.enableGoogleAuth === 'boolean' ? sys.enableGoogleAuth : envConfig.enableGoogleAuth;
  const enableGoogleAuth = enableGoogleAuthAdmin && googleEffectiveReady;
  const googleAuthSource: ConfigSourceState =
    typeof sys.enableGoogleAuth === 'boolean' || (sys.googleClientId || '').trim() || googleSecretDec.value
      ? 'admin'
      : 'env';
  let googleAuthWarning: string | null = null;
  if (enableGoogleAuthAdmin && !googleEffectiveReady) {
    googleAuthWarning =
      'Google Sign-In is ON, but Google Client ID / Client Secret are missing in Admin & .env.';
  }

  const enableGithubAuthAdmin =
    typeof sys.enableGithubAuth === 'boolean' ? sys.enableGithubAuth : envConfig.enableGithubAuth;
  const enableGithubAuth = enableGithubAuthAdmin && githubEffectiveReady;
  const githubAuthSource: ConfigSourceState =
    typeof sys.enableGithubAuth === 'boolean' || (sys.githubClientId || '').trim() || githubSecretDec.value
      ? 'admin'
      : 'env';
  let githubAuthWarning: string | null = null;
  if (enableGithubAuthAdmin && !githubEffectiveReady) {
    githubAuthWarning =
      'GitHub Sign-In is ON, but GitHub Client ID / Client Secret are missing in Admin & .env.';
  }

  // --- 5. Scanner ---
  const scanAdminEnabled =
    typeof sys.scanEnabled === 'boolean' ? sys.scanEnabled : envConfig.scanEnabled;
  const scanEnabled = scanAdminEnabled;
  const scannerSource: ConfigSourceState =
    typeof sys.scanEnabled === 'boolean' ? 'admin' : 'env';

  const effective: EffectiveRuntimeConfig = {
    paymentsEnabled,
    paymentProvider: paymentProviderEffective,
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
    emailFrom,
    emailNoreplyFrom,
    emailSupportFrom,
    emailReplyTo,
    smtpUser,
    smtpPass,

    enablePublicSignup,
    enableGoogleAuth,
    enableGithubAuth,
    googleClientId,
    googleClientSecret,
    githubClientId,
    githubClientSecret,
    supportEmail: (sys.supportEmail || '').trim() || envConfig.supportEmail,
    appTagline: (sys.appTagline || '').trim() || envConfig.appTagline,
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
    providersConfigured: providersConfiguredEnv,
    effectiveProvidersConfigured,
    razorpayKeyIdPreview: razorpayKeyId ? `${razorpayKeyId.slice(0, 12)}…` : null,
    razorpayWebhookConfigured: Boolean(razorpayWebhookSecret),
    stripeWebhookConfigured: Boolean(stripeWebhookSecret),
    turnstileEnvMode: config.TURNSTILE_ENABLED,
    turnstileEnvEnabled,
    turnstileEnvReady,
    turnstileEffectiveReady,
    emailProviderEnv: config.EMAIL_PROVIDER,
    resendConfigured: resendConfiguredEnv,
    effectiveResendConfigured,
    smtpConfigured: smtpConfiguredEnv,
    effectiveSmtpConfigured,
    emailFromEnv: config.EMAIL_FROM,
    emailReplyToEnv: config.EMAIL_REPLY_TO,
    publicSignupEnvEnabled: config.ENABLE_PUBLIC_SIGNUP,
    googleAuthEnvFlag: config.ENABLE_GOOGLE_AUTH,
    googleEnvReady,
    googleEffectiveReady,
    githubAuthEnvFlag: config.ENABLE_GITHUB_AUTH,
    githubEnvReady,
    githubEffectiveReady,
    scanEnvEnabled: config.SCAN_ENABLED,
    supportEmailEnv: envConfig.supportEmail,
    appTaglineEnv: envConfig.appTagline,
    jwtExpiresInEnv: config.JWT_EXPIRES_IN,
    adminJwtExpiresInEnv: config.ADMIN_JWT_EXPIRES_IN
  };

  const credentials: AdminCredentialStatus = {
    turnstileSiteKey: adminTsSite,
    hasTurnstileSecretOverride: Boolean(adminTsSecret),
    turnstileSecretPreview: maskSecretValue(adminTsSecret),
    hasTurnstileSecondaryOverride: Boolean(adminTsSecSecret),
    turnstileEffectiveSiteKey: turnstileSiteKey,

    upiVpa: adminUpiVpa,
    upiPayeeName: adminUpiPayee,
    razorpayKeyId: adminRzpId,
    hasRazorpaySecretOverride: Boolean(adminRzpSec),
    razorpaySecretPreview: maskSecretValue(adminRzpSec),
    hasRazorpayWebhookOverride: Boolean(adminRzpWebhook),
    razorpayWebhookPreview: maskSecretValue(adminRzpWebhook),
    stripePublishableKey: adminStripePub,
    hasStripeSecretOverride: Boolean(adminStripeSec),
    stripeSecretPreview: maskSecretValue(adminStripeSec),
    hasStripeWebhookOverride: Boolean(adminStripeWebhook),
    stripeWebhookPreview: maskSecretValue(adminStripeWebhook),

    hasResendKeyOverride: Boolean(resendDec.value),
    resendKeyPreview: maskSecretValue(resendDec.value, 're_'),
    smtpUser: (sys.smtpUser || '').trim(),
    hasSmtpPassOverride: Boolean(smtpPassDec.value),
    smtpPassPreview: maskSecretValue(smtpPassDec.value),
    emailFrom: (sys.emailFrom || '').trim(),
    emailReplyTo: (sys.emailReplyTo || '').trim(),

    googleClientId: (sys.googleClientId || '').trim(),
    hasGoogleSecretOverride: Boolean(googleSecretDec.value),
    githubClientId: (sys.githubClientId || '').trim(),
    hasGithubSecretOverride: Boolean(githubSecretDec.value),
    supportEmail: (sys.supportEmail || '').trim(),
    appTagline: (sys.appTagline || '').trim()
  };

  const warnings: AdminRuntimeWarnings = {
    payments: paymentsWarning,
    trial: trialWarning,
    turnstile: turnstileWarning,
    email: emailWarning,
    publicSignup: null,
    googleAuth: googleAuthWarning,
    githubAuth: githubAuthWarning,
    scanner: null
  };

  const sources: AdminOverrideSources = {
    turnstile: turnstileSource,
    payments: paymentsSource,
    trial: trialSource,
    email: emailSource,
    publicSignup: publicSignupSource,
    googleAuth: googleAuthSource,
    githubAuth: githubAuthSource,
    scanner: scannerSource
  };

  return {
    effective,
    envFallback: envConfig,
    envStatus,
    credentials,
    sources,
    warnings,
    adminToggles: {
      paymentsAdminEnabled,
      paymentProviderChoice: chosenProvider,
      paymentProviderEffective,
      trialAdminEnabled,
      trialDays,
      trialEligiblePlans,
      turnstileAdminEnabled,
      emailProviderChoice: emailProviderEffective,
      enablePublicSignupAdmin,
      enableGoogleAuthAdmin,
      enableGithubAuthAdmin,
      scanAdminEnabled
    }
  };
}

/** Resolves live runtime config: Admin overrides when explicitly configured, defaulting and falling back cleanly to .env. */
export async function getEffectiveRuntimeConfig(
  forceRefresh = false
): Promise<EffectiveRuntimeConfig> {
  const sys = await getSystemConfig(forceRefresh);
  return evaluateRuntimeSnapshot(sys).effective;
}

/** Resolves both active config and pure .env fallback snapshot for automatic runtime failover on errors. */
export async function getEffectiveRuntimeWithFallback(forceRefresh = false): Promise<{
  effective: EffectiveRuntimeConfig;
  envFallback: EffectiveRuntimeConfig;
  sources: AdminOverrideSources;
}> {
  const sys = await getSystemConfig(forceRefresh);
  const snap = evaluateRuntimeSnapshot(sys);
  return {
    effective: snap.effective,
    envFallback: snap.envFallback,
    sources: snap.sources
  };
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

/** Returns sanitized Super-Admin controls, override statuses, .env defaults, and active warnings. */
export async function getSanitizedAdminConfig(
  forceRefresh = false
): Promise<SanitizedAdminConfig> {
  const sys = await getSystemConfig(forceRefresh);
  const { effective, envStatus, credentials, sources, warnings, adminToggles } =
    evaluateRuntimeSnapshot(sys);

  const superAdminCount = config.SUPERADMIN_EMAILS.split(',')
    .map((s) => s.trim())
    .filter(Boolean).length;

  return {
    paymentsAdminEnabled: adminToggles.paymentsAdminEnabled,
    paymentsEnabled: effective.paymentsEnabled,
    paymentProvider: adminToggles.paymentProviderChoice,
    paymentProviderEffective: effective.paymentProvider,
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

    credentials,
    sources,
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
