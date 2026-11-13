import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const stripTrailingSlash = (val: string) => val.replace(/\/+$/, '');

const JWT_DURATION_REGEX = /^[1-9]\d*[mhd]$/i;

/** Converts a duration token like '1d', '12h', '30m' to minutes, or null if invalid. */
export function parseDurationToMinutes(value: string): number | null {
  const clean = value.trim().toLowerCase();
  if (!JWT_DURATION_REGEX.test(clean)) return null;
  const amount = Number(clean.slice(0, -1));
  const unit = clean.slice(-1);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  if (unit === 'm') return amount;
  if (unit === 'h') return amount * 60;
  if (unit === 'd') return amount * 1440;
  return null;
}

/** Validates JWT expiry strings within safe operational bounds (15 minutes to 90 days). */
export function normalizeJwtDuration(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().toLowerCase();
  const mins = parseDurationToMinutes(clean);
  if (mins === null || mins < 15 || mins > 90 * 1440) return null;
  return clean;
}

const jwtDurationField = (fallback: string) =>
  z
    .string()
    .default(fallback)
    .transform((v) => normalizeJwtDuration(v) ?? fallback);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.string().default('4730').transform(Number),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: jwtDurationField('7d'),
  ADMIN_JWT_EXPIRES_IN: jwtDurationField('1d'),
  ENCRYPTION_KEY: z
    .string()
    .length(64, 'ENCRYPTION_KEY must be exactly 64 hex characters (32 bytes)'),
  EMAIL_FROM: z.string().default('Unbrekt <alerts@unbrekt.com>'),
  EMAIL_NOREPLY_FROM: z.string().default('Unbrekt <noreply@unbrekt.com>'),
  EMAIL_SUPPORT_FROM: z.string().default('Unbrekt <support@unbrekt.com>'),
  EMAIL_REPLY_TO: z.string().default('support@unbrekt.com'),
  RESEND_API_KEY: z.string().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  ADMIN_UPGRADE_SECRET: z.string().optional(),
  SUPERADMIN_EMAILS: z.string().default(''),
  APP_URL: z.string().default('http://localhost:7509').transform(stripTrailingSlash),
  API_URL: z.string().default('http://localhost:4730').transform(stripTrailingSlash),

  // Payment Gateway Configuration (.env driven)
  PAYMENTS_ENABLED: z.string().default('false').transform((v) => v === 'true'),
  TRIAL_ENABLED: z.string().default('true').transform((v) => v !== 'false'),
  PAYMENT_PROVIDER: z.enum(['upi_qr', 'razorpay', 'stripe', 'manual']).default('upi_qr'),
  UPI_VPA: z.string().default(''),
  UPI_PAYEE_NAME: z.string().default('Unbrekt'),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_PUBLISHABLE_KEY: z.string().optional(),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),

  // Cloudflare Turnstile Bot Protection (.env driven, live-overridable in /admin)
  TURNSTILE_ENABLED: z.enum(['auto', 'true', 'false']).default('auto'),
  TURNSTILE_SITE_KEY: z.string().optional(),
  TURNSTILE_SECRET_KEY: z.string().optional(),
  TURNSTILE_SECONDARY_SECRET_KEY: z.string().optional(),

  // Email Provider Routing & Public Controls (.env driven, live-overridable in /admin)
  EMAIL_PROVIDER: z.enum(['auto', 'resend_only', 'smtp_only', 'disabled']).default('auto'),
  ENABLE_PUBLIC_SIGNUP: z.string().default('true').transform((v) => v !== 'false'),
  ENABLE_GOOGLE_AUTH: z.string().default('true').transform((v) => v !== 'false'),
  ENABLE_GITHUB_AUTH: z.string().default('true').transform((v) => v !== 'false'),
  SUPPORT_EMAIL: z.string().default('support@unbrekt.com'),
  APP_TAGLINE: z.string().default('Nothing breaks in production.'),

  // Scanner Runtime Controls (.env driven)
  SCAN_ENABLED: z.string().default('true').transform((v) => v !== 'false'),
  SCAN_CRON: z.string().default('*/5 * * * *'),
  SCAN_TIMEOUT_MS: z.string().default('20000').transform(Number),
  MAX_CONCURRENT_SCANS: z.string().default('5').transform(Number),

  // Optional GitHub App Integration (Alternative to Project PAT for 1-click multi-file PRs & webhooks)
  GITHUB_APP_ID: z.string().optional(),
  GITHUB_APP_SLUG: z.string().optional(),
  GITHUB_APP_PRIVATE_KEY: z.string().optional(),
  GITHUB_APP_WEBHOOK_SECRET: z.string().optional(),

  // Optional Error Monitoring / Alerting Hook
  ERROR_WEBHOOK_URL: z.string().optional(),
  SENTRY_DSN: z.string().optional(),

  // Reverse proxy & Cloudflare IP trust settings
  TRUST_PROXY_HOPS: z
    .string()
    .default('1')
    .transform((v) => {
      const n = Number(v);
      return Number.isInteger(n) && n >= 0 ? n : 1;
    }),
  TRUST_CF_CONNECTING_IP: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),

  // Durable Queue, Worker & Database Scaling Controls
  ENABLE_EMBEDDED_WORKER: z
    .string()
    .default('true')
    .transform((v) => v !== 'false'),
  WORKER_CONCURRENCY: z
    .string()
    .default('5')
    .transform((v) => Math.max(1, Math.min(50, Number(v) || 5))),
  WORKER_POLL_INTERVAL_MS: z
    .string()
    .default('2000')
    .transform((v) => Math.max(250, Math.min(30000, Number(v) || 2000))),
  WORKER_LEASE_MS: z
    .string()
    .default('60000')
    .transform((v) => Math.max(15000, Number(v) || 60000)),
  WORKER_MAX_ATTEMPTS: z
    .string()
    .default('4')
    .transform((v) => Math.max(1, Math.min(10, Number(v) || 4))),
  MAX_TENANT_CONCURRENT_SCANS: z
    .string()
    .default('3')
    .transform((v) => Math.max(1, Math.min(20, Number(v) || 3))),
  MAX_TENANT_QUEUED_JOBS: z
    .string()
    .default('100')
    .transform((v) => Math.max(10, Number(v) || 100)),
  MAX_GLOBAL_QUEUED_JOBS: z
    .string()
    .default('10000')
    .transform((v) => Math.max(100, Number(v) || 10000)),
  MONGO_MAX_POOL_SIZE: z
    .string()
    .default('50')
    .transform((v) => Math.max(5, Math.min(200, Number(v) || 50))),
  MONGO_MIN_POOL_SIZE: z
    .string()
    .default('5')
    .transform((v) => Math.max(0, Math.min(50, Number(v) || 5))),
  MONGO_AUTO_INDEX: z
    .string()
    .default('true')
    .transform((v) => v !== 'false'),
  ALLOW_INSECURE_HTTP_DEPS: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  SNAPSHOT_RETENTION_DAYS: z
    .string()
    .default('180')
    .transform((v) => Math.max(7, Number(v) || 180)),
  LOG_RETENTION_DAYS: z
    .string()
    .default('90')
    .transform((v) => Math.max(7, Number(v) || 90)),
  METRICS_SECRET: z.string().optional(),
  BASELINE_SIGNING_KEY: z.string().optional(),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info')
});

/** Validates and parses environment variables from process.env. */
export const config = envSchema.parse(process.env);

if (config.NODE_ENV === 'production') {
  if (config.APP_URL.includes('localhost') || config.API_URL.includes('localhost')) {
    console.warn(
      '[CONFIG WARNING] NODE_ENV is production, but APP_URL or API_URL still references localhost. Update to https://unbrekt.com and https://api.unbrekt.com.'
    );
  }
}

const superAdminSet = new Set(
  config.SUPERADMIN_EMAILS.split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
);

/** Checks if an email belongs to the configured Super-Admin list in .env */
export function isSuperAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return superAdminSet.has(email.trim().toLowerCase());
}
