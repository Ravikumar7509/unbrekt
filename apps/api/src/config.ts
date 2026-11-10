import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const stripTrailingSlash = (val: string) => val.replace(/\/+$/, '');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.string().default('4730').transform(Number),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  ENCRYPTION_KEY: z
    .string()
    .length(64, 'ENCRYPTION_KEY must be exactly 64 hex characters (32 bytes)'),
  EMAIL_FROM: z.string().default('onboarding@resend.dev'),
  RESEND_API_KEY: z.string().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  ADMIN_UPGRADE_SECRET: z.string().optional(),
  SUPERADMIN_EMAILS: z.string().default('satyaravi612@gmail.com'),
  APP_URL: z.string().default('http://localhost:7509').transform(stripTrailingSlash),
  API_URL: z.string().default('http://localhost:4730').transform(stripTrailingSlash),

  // Payment Gateway Configuration (.env driven)
  PAYMENTS_ENABLED: z.string().default('false').transform((v) => v === 'true'),
  PAYMENT_PROVIDER: z.enum(['upi_qr', 'razorpay', 'stripe', 'manual']).default('upi_qr'),
  UPI_VPA: z.string().default('satyaravi612@gmail.com'),
  UPI_PAYEE_NAME: z.string().default('Unbrekt Technologies'),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_PUBLISHABLE_KEY: z.string().optional(),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),

  // Scanner Runtime Controls (.env driven)
  SCAN_ENABLED: z.string().default('true').transform((v) => v !== 'false'),
  SCAN_CRON: z.string().default('*/5 * * * *'),
  SCAN_TIMEOUT_MS: z.string().default('20000').transform(Number),
  MAX_CONCURRENT_SCANS: z.string().default('5').transform(Number)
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
