import { config, normalizeJwtDuration } from '../config.js';
import { decryptToken } from '../lib/crypto.js';
import {
  type EmailProviderMode,
  type IDynamicPlanTier,
  type ISystemConfig,
  getSystemConfig
} from '../models/SystemConfig.js';

export const SECRET_FIELD_MAP = {
  resendApiKey: 'encryptedResendApiKey',
  smtpPass: 'encryptedSmtpPass',
  turnstileSecretKey: 'encryptedTurnstileSecretKey',
  turnstileSecondarySecretKey: 'encryptedTurnstileSecondarySecretKey',
  razorpayKeySecret: 'encryptedRazorpayKeySecret',
  razorpayWebhookSecret: 'encryptedRazorpayWebhookSecret',
  stripeSecretKey: 'encryptedStripeSecretKey',
  stripeWebhookSecret: 'encryptedStripeWebhookSecret',
  googleClientSecret: 'encryptedGoogleClientSecret',
  githubClientSecret: 'encryptedGithubClientSecret'
} as const;

export type SecretFieldName = keyof typeof SECRET_FIELD_MAP;

export interface SecretStatusSummary {
  configured: boolean;
  source: 'admin' | 'env' | 'none';
  mask: string | null;
}

export interface EffectiveRuntimeConfig {
  // Payment & Billing
  paymentsEnabled: boolean;
  paymentProvider: 'upi_qr' | 'razorpay' | 'stripe' | 'manual';
  upiVpa: string;
  upiPayeeName: string;
  razorpayKeyId: string;
  razorpayKeySecret: string;
  razorpayWebhookSecret: string;
  stripePublishableKey: string;
  stripeSecretKey: string;
  stripeWebhookSecret: string;

  // Cloudflare Turnstile
  turnstileEnabled: boolean;
  turnstileSiteKey: string;
  turnstileSecretKey: string;
  turnstileSecondarySecretKey: string;

  // Email Engine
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

export interface SanitizedAdminConfig {
  paymentsEnabled: boolean;
  paymentProvider: 'upi_qr' | 'razorpay' | 'stripe' | 'manual';
  upiVpa: string;
  upiPayeeName: string;
  razorpayKeyId: string;
  stripePublishableKey: string;

  // Mode controls (null = follow .env)
  turnstileMode: 'inherit' | 'on' | 'off';
  turnstileEnabledEffective: boolean;
  turnstileSiteKey: string;

  emailProviderMode: 'inherit' | EmailProviderMode;
  emailProviderEffective: EmailProviderMode;
  emailFrom: string;
  emailNoreplyFrom: string;
  emailSupportFrom: string;
  emailReplyTo: string;
  smtpUser: string;

  enablePublicSignupMode: 'inherit' | 'on' | 'off';
  enablePublicSignupEffective: boolean;
  enableGoogleAuthMode: 'inherit' | 'on' | 'off';
  enableGoogleAuthEffective: boolean;
  enableGithubAuthMode: 'inherit' | 'on' | 'off';
  enableGithubAuthEffective: boolean;
  googleClientId: string;
  githubClientId: string;
  supportEmail: string;
  appTagline: string;
  jwtExpiresIn: string;
  jwtExpiresInEffective: string;
  adminJwtExpiresIn: string;
  adminJwtExpiresInEffective: string;

  scanEnabled: boolean;
  scanTimeoutMs: number;
  maxConcurrentScans: number;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  plans: IDynamicPlanTier[];

  secrets: Record<SecretFieldName, SecretStatusSummary>;
  envFallbackHints: {
    turnstileEnabledEnv: string;
    turnstileSiteKeySet: boolean;
    emailProviderEnv: EmailProviderMode;
    emailFrom: string;
    emailNoreplyFrom: string;
    emailSupportFrom: string;
    emailReplyTo: string;
    smtpUser: string;
    razorpayKeyId: string;
    stripePublishableKey: string;
    enablePublicSignupEnv: boolean;
    enableGoogleAuthEnv: boolean;
    enableGithubAuthEnv: boolean;
    googleClientIdSet: boolean;
    githubClientIdSet: boolean;
    supportEmail: string;
    appTagline: string;
    jwtExpiresInEnv: string;
    adminJwtExpiresInEnv: string;
  };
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

/** Masks a secret string so only its trailing 4 characters are shown in admin UI. */
export function maskSecretValue(value?: string | null): string | null {
  const trimmed = (value || '').trim();
  if (!trimmed) return null;
  if (trimmed.length <= 8) return '••••';
  return `••••${trimmed.slice(-4)}`;
}

function resolveEncryptedSecret(
  encryptedVal?: string | null,
  envFallback?: string
): { value: string; source: 'admin' | 'env' | 'none' } {
  const enc = (encryptedVal || '').trim();
  if (enc) {
    try {
      const decrypted = decryptToken(enc).trim();
      if (decrypted) {
        return { value: decrypted, source: 'admin' };
      }
    } catch (err: any) {
      console.warn(`[RUNTIME CONFIG] Failed to decrypt DB secret override: ${err.message}`);
    }
  }
  const envStr = (envFallback || '').trim();
  if (envStr) {
    return { value: envStr, source: 'env' };
  }
  return { value: '', source: 'none' };
}

function resolveStringOverride(dbVal?: string | null, envFallback?: string): string {
  const dbStr = (dbVal || '').trim();
  if (dbStr) return dbStr;
  return (envFallback || '').trim();
}

function resolveEffectiveTurnstileEnabled(
  sys: ISystemConfig,
  siteKey: string,
  primarySecret: string,
  secondarySecret: string
): boolean {
  const hasSecret = Boolean(primarySecret || secondarySecret);
  if (sys.turnstileEnabled === false) return false;
  if (sys.turnstileEnabled === true) return hasSecret;

  // Inherit .env setting when Admin hasn't explicitly pinned ON or OFF
  if (config.TURNSTILE_ENABLED === 'false') return false;
  if (config.TURNSTILE_ENABLED === 'true') return hasSecret;
  // 'auto': turn on only when BOTH Site Key & Secret Key exist so users are never locked out
  return Boolean(siteKey && hasSecret);
}

/** Resolves full live runtime configuration by merging Admin DB overrides over .env fallbacks. */
export async function getEffectiveRuntimeConfig(
  forceRefresh = false
): Promise<EffectiveRuntimeConfig> {
  const sys = await getSystemConfig(forceRefresh);

  const turnstileSiteKey = resolveStringOverride(sys.turnstileSiteKey, config.TURNSTILE_SITE_KEY);
  const turnstileSecretKey = resolveEncryptedSecret(
    sys.encryptedTurnstileSecretKey,
    config.TURNSTILE_SECRET_KEY
  ).value;
  const turnstileSecondarySecretKey = resolveEncryptedSecret(
    sys.encryptedTurnstileSecondarySecretKey,
    config.TURNSTILE_SECONDARY_SECRET_KEY
  ).value;

  const turnstileEnabled = resolveEffectiveTurnstileEnabled(
    sys,
    turnstileSiteKey,
    turnstileSecretKey,
    turnstileSecondarySecretKey
  );

  const emailProvider: EmailProviderMode = sys.emailProvider || config.EMAIL_PROVIDER || 'auto';
  const resendApiKey = resolveEncryptedSecret(sys.encryptedResendApiKey, config.RESEND_API_KEY).value;
  const smtpPass = resolveEncryptedSecret(sys.encryptedSmtpPass, config.SMTP_PASS).value;

  const razorpayKeySecret = resolveEncryptedSecret(
    sys.encryptedRazorpayKeySecret,
    config.RAZORPAY_KEY_SECRET
  ).value;
  const razorpayWebhookSecret = resolveEncryptedSecret(
    sys.encryptedRazorpayWebhookSecret,
    config.RAZORPAY_WEBHOOK_SECRET
  ).value;
  const stripeSecretKey = resolveEncryptedSecret(
    sys.encryptedStripeSecretKey,
    config.STRIPE_SECRET_KEY
  ).value;
  const stripeWebhookSecret = resolveEncryptedSecret(
    sys.encryptedStripeWebhookSecret,
    config.STRIPE_WEBHOOK_SECRET
  ).value;

  const googleClientSecret = resolveEncryptedSecret(
    sys.encryptedGoogleClientSecret,
    config.GOOGLE_CLIENT_SECRET
  ).value;
  const githubClientSecret = resolveEncryptedSecret(
    sys.encryptedGithubClientSecret,
    config.GITHUB_CLIENT_SECRET
  ).value;

  return {
    paymentsEnabled: sys.paymentsEnabled,
    paymentProvider: sys.paymentProvider,
    upiVpa: sys.upiVpa,
    upiPayeeName: sys.upiPayeeName,
    razorpayKeyId: resolveStringOverride(sys.razorpayKeyId, config.RAZORPAY_KEY_ID),
    razorpayKeySecret,
    razorpayWebhookSecret,
    stripePublishableKey: resolveStringOverride(
      sys.stripePublishableKey,
      config.STRIPE_PUBLISHABLE_KEY
    ),
    stripeSecretKey,
    stripeWebhookSecret,

    turnstileEnabled,
    turnstileSiteKey,
    turnstileSecretKey,
    turnstileSecondarySecretKey,

    emailProvider,
    resendApiKey,
    emailFrom: resolveStringOverride(sys.emailFrom, config.EMAIL_FROM),
    emailNoreplyFrom: resolveStringOverride(sys.emailNoreplyFrom, config.EMAIL_NOREPLY_FROM),
    emailSupportFrom: resolveStringOverride(sys.emailSupportFrom, config.EMAIL_SUPPORT_FROM),
    emailReplyTo: resolveStringOverride(sys.emailReplyTo, config.EMAIL_REPLY_TO),
    smtpUser: resolveStringOverride(sys.smtpUser, config.SMTP_USER),
    smtpPass,

    enablePublicSignup:
      typeof sys.enablePublicSignup === 'boolean'
        ? sys.enablePublicSignup
        : config.ENABLE_PUBLIC_SIGNUP,
    enableGoogleAuth:
      typeof sys.enableGoogleAuth === 'boolean' ? sys.enableGoogleAuth : config.ENABLE_GOOGLE_AUTH,
    enableGithubAuth:
      typeof sys.enableGithubAuth === 'boolean' ? sys.enableGithubAuth : config.ENABLE_GITHUB_AUTH,
    googleClientId: resolveStringOverride(sys.googleClientId, config.GOOGLE_CLIENT_ID),
    googleClientSecret,
    githubClientId: resolveStringOverride(sys.githubClientId, config.GITHUB_CLIENT_ID),
    githubClientSecret,
    supportEmail: resolveStringOverride(
      sys.supportEmail,
      config.SUPPORT_EMAIL || config.EMAIL_REPLY_TO
    ),
    appTagline: resolveStringOverride(sys.appTagline, config.APP_TAGLINE),
    jwtExpiresIn: normalizeJwtDuration(sys.jwtExpiresIn) || config.JWT_EXPIRES_IN,
    adminJwtExpiresIn: normalizeJwtDuration(sys.adminJwtExpiresIn) || config.ADMIN_JWT_EXPIRES_IN,

    scanEnabled: sys.scanEnabled,
    scanTimeoutMs: sys.scanTimeoutMs,
    maxConcurrentScans: sys.maxConcurrentScans,
    maintenanceMode: sys.maintenanceMode,
    maintenanceMessage: sys.maintenanceMessage,
    plans: sys.plans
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

/** Returns sanitized Super-Admin configuration with masked secret statuses and .env fallback visibility. */
export async function getSanitizedAdminConfig(
  forceRefresh = false
): Promise<SanitizedAdminConfig> {
  const sys = await getSystemConfig(forceRefresh);
  const effective = await getEffectiveRuntimeConfig(false);

  const summarizeSecret = (
    encryptedVal: string | undefined,
    envVal: string | undefined
  ): SecretStatusSummary => {
    const resolved = resolveEncryptedSecret(encryptedVal, envVal);
    return {
      configured: Boolean(resolved.value),
      source: resolved.source,
      mask: maskSecretValue(resolved.value)
    };
  };

  const toBoolMode = (val?: boolean | null): 'inherit' | 'on' | 'off' =>
    val === true ? 'on' : val === false ? 'off' : 'inherit';

  const superAdminCount = config.SUPERADMIN_EMAILS.split(',')
    .map((s) => s.trim())
    .filter(Boolean).length;

  return {
    paymentsEnabled: sys.paymentsEnabled,
    paymentProvider: sys.paymentProvider,
    upiVpa: sys.upiVpa,
    upiPayeeName: sys.upiPayeeName,
    razorpayKeyId: (sys.razorpayKeyId || '').trim(),
    stripePublishableKey: (sys.stripePublishableKey || '').trim(),

    turnstileMode: toBoolMode(sys.turnstileEnabled),
    turnstileEnabledEffective: effective.turnstileEnabled,
    turnstileSiteKey: (sys.turnstileSiteKey || '').trim(),

    emailProviderMode: sys.emailProvider || 'inherit',
    emailProviderEffective: effective.emailProvider,
    emailFrom: (sys.emailFrom || '').trim(),
    emailNoreplyFrom: (sys.emailNoreplyFrom || '').trim(),
    emailSupportFrom: (sys.emailSupportFrom || '').trim(),
    emailReplyTo: (sys.emailReplyTo || '').trim(),
    smtpUser: (sys.smtpUser || '').trim(),

    enablePublicSignupMode: toBoolMode(sys.enablePublicSignup),
    enablePublicSignupEffective: effective.enablePublicSignup,
    enableGoogleAuthMode: toBoolMode(sys.enableGoogleAuth),
    enableGoogleAuthEffective: effective.enableGoogleAuth,
    enableGithubAuthMode: toBoolMode(sys.enableGithubAuth),
    enableGithubAuthEffective: effective.enableGithubAuth,
    googleClientId: (sys.googleClientId || '').trim(),
    githubClientId: (sys.githubClientId || '').trim(),
    supportEmail: (sys.supportEmail || '').trim(),
    appTagline: (sys.appTagline || '').trim(),
    jwtExpiresIn: normalizeJwtDuration(sys.jwtExpiresIn) || '',
    jwtExpiresInEffective: effective.jwtExpiresIn,
    adminJwtExpiresIn: normalizeJwtDuration(sys.adminJwtExpiresIn) || '',
    adminJwtExpiresInEffective: effective.adminJwtExpiresIn,

    scanEnabled: sys.scanEnabled,
    scanTimeoutMs: sys.scanTimeoutMs,
    maxConcurrentScans: sys.maxConcurrentScans,
    maintenanceMode: sys.maintenanceMode,
    maintenanceMessage: sys.maintenanceMessage,
    plans: sys.plans,

    secrets: {
      resendApiKey: summarizeSecret(sys.encryptedResendApiKey, config.RESEND_API_KEY),
      smtpPass: summarizeSecret(sys.encryptedSmtpPass, config.SMTP_PASS),
      turnstileSecretKey: summarizeSecret(
        sys.encryptedTurnstileSecretKey,
        config.TURNSTILE_SECRET_KEY
      ),
      turnstileSecondarySecretKey: summarizeSecret(
        sys.encryptedTurnstileSecondarySecretKey,
        config.TURNSTILE_SECONDARY_SECRET_KEY
      ),
      razorpayKeySecret: summarizeSecret(
        sys.encryptedRazorpayKeySecret,
        config.RAZORPAY_KEY_SECRET
      ),
      razorpayWebhookSecret: summarizeSecret(
        sys.encryptedRazorpayWebhookSecret,
        config.RAZORPAY_WEBHOOK_SECRET
      ),
      stripeSecretKey: summarizeSecret(sys.encryptedStripeSecretKey, config.STRIPE_SECRET_KEY),
      stripeWebhookSecret: summarizeSecret(
        sys.encryptedStripeWebhookSecret,
        config.STRIPE_WEBHOOK_SECRET
      ),
      googleClientSecret: summarizeSecret(
        sys.encryptedGoogleClientSecret,
        config.GOOGLE_CLIENT_SECRET
      ),
      githubClientSecret: summarizeSecret(
        sys.encryptedGithubClientSecret,
        config.GITHUB_CLIENT_SECRET
      )
    },
    envFallbackHints: {
      turnstileEnabledEnv: config.TURNSTILE_ENABLED,
      turnstileSiteKeySet: Boolean((config.TURNSTILE_SITE_KEY || '').trim()),
      emailProviderEnv: config.EMAIL_PROVIDER,
      emailFrom: config.EMAIL_FROM,
      emailNoreplyFrom: config.EMAIL_NOREPLY_FROM,
      emailSupportFrom: config.EMAIL_SUPPORT_FROM,
      emailReplyTo: config.EMAIL_REPLY_TO,
      smtpUser: (config.SMTP_USER || '').trim(),
      razorpayKeyId: (config.RAZORPAY_KEY_ID || '').trim(),
      stripePublishableKey: (config.STRIPE_PUBLISHABLE_KEY || '').trim(),
      enablePublicSignupEnv: config.ENABLE_PUBLIC_SIGNUP,
      enableGoogleAuthEnv: config.ENABLE_GOOGLE_AUTH,
      enableGithubAuthEnv: config.ENABLE_GITHUB_AUTH,
      googleClientIdSet: Boolean((config.GOOGLE_CLIENT_ID || '').trim()),
      githubClientIdSet: Boolean((config.GITHUB_CLIENT_ID || '').trim()),
      supportEmail: config.SUPPORT_EMAIL || config.EMAIL_REPLY_TO,
      appTagline: config.APP_TAGLINE,
      jwtExpiresInEnv: config.JWT_EXPIRES_IN,
      adminJwtExpiresInEnv: config.ADMIN_JWT_EXPIRES_IN
    },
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
