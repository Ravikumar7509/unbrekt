#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const opts = { envFile: path.join(ROOT_DIR, 'apps', 'api', '.env'), strict: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--env' && argv[i + 1]) {
      opts.envFile = path.resolve(argv[++i]);
    } else if (argv[i].startsWith('--env=')) {
      opts.envFile = path.resolve(argv[i].slice(6));
    } else if (argv[i] === '--strict') {
      opts.strict = true;
    }
  }
  return opts;
}

function loadEnvFile(filePath) {
  const vars = {};
  if (!fs.existsSync(filePath)) return vars;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    vars[key] = val;
  }
  return vars;
}

const PLACEHOLDER_RE = /(replace_with|your_|changeme|example\.com|test_jwt|0123456789abcdef0123456789abcdef)/i;

function isConfigured(val) {
  return Boolean(val && val.trim() && !PLACEHOLDER_RE.test(val));
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const fileEnv = loadEnvFile(opts.envFile);
  const env = { ...fileEnv, ...process.env };
  const isProd = env.NODE_ENV === 'production';

  const results = [];
  const check = (status, area, message) => results.push({ status, area, message });

  // 1. Node version
  const majorNode = Number(process.versions.node.split('.')[0] || 0);
  if (majorNode >= 20) {
    check('PASS', 'Runtime', `Node.js v${process.versions.node} meets >= 20 requirement`);
  } else {
    check('FAIL', 'Runtime', `Node.js v${process.versions.node} is too old; Node >= 20 required`);
  }

  // 2. Monorepo build outputs
  const expectedArtifacts = [
    ['packages/core/dist/index.js', '@unbrekt/core'],
    ['packages/sdk/dist/index.js', '@unbrekt/sdk'],
    ['apps/api/dist/index.js', '@unbrekt/api'],
    ['apps/api/dist/worker.js', '@unbrekt/api worker'],
    ['apps/api/dist/scripts/ensureIndexes.js', '@unbrekt/api db:indexes'],
    ['unbrekt-frontend/dist/index.html', 'unbrekt-frontend']
  ];
  for (const [rel, label] of expectedArtifacts) {
    if (fs.existsSync(path.join(ROOT_DIR, rel))) {
      check('PASS', 'Build', `${label} compiled artifact present (${rel})`);
    } else {
      check('FAIL', 'Build', `${label} artifact missing (${rel}) — run \`npm run build\``);
    }
  }

  // 3. Env file existence & core cryptography
  if (!fs.existsSync(opts.envFile)) {
    check('WARN', 'Env File', `Env file not found at ${opts.envFile}; checking process.env only`);
  } else {
    check('PASS', 'Env File', `Loaded configuration keys from ${path.relative(ROOT_DIR, opts.envFile)}`);
  }

  const jwtSecret = env.JWT_SECRET || '';
  if (jwtSecret.length >= 32 && !PLACEHOLDER_RE.test(jwtSecret)) {
    check('PASS', 'Security', 'JWT_SECRET is >= 32 characters and non-placeholder');
  } else {
    check(isProd ? 'FAIL' : 'WARN', 'Security', 'JWT_SECRET must be a strong random string >= 32 characters');
  }

  const encKey = env.ENCRYPTION_KEY || '';
  if (/^[0-9a-fA-F]{64}$/.test(encKey) && !PLACEHOLDER_RE.test(encKey)) {
    check('PASS', 'Security', 'ENCRYPTION_KEY is a valid 64-hex AES-256-GCM key');
  } else {
    check(isProd ? 'FAIL' : 'WARN', 'Security', 'ENCRYPTION_KEY must be 64 random hex characters (`openssl rand -hex 32`)');
  }

  // 4. URLs & MongoDB
  const appUrl = env.APP_URL || '';
  const apiUrl = env.API_URL || '';
  if (isProd) {
    if (appUrl.startsWith('https://') && apiUrl.startsWith('https://')) {
      check('PASS', 'HTTPS', `APP_URL (${appUrl}) and API_URL (${apiUrl}) enforce HTTPS`);
    } else {
      check('FAIL', 'HTTPS', 'Production APP_URL and API_URL must both use https://');
    }
  } else {
    check('PASS', 'URLs', `APP_URL=${appUrl || '(default)'}, API_URL=${apiUrl || '(default)'} (${env.NODE_ENV || 'development'})`);
  }

  const mongoUri = env.MONGODB_URI || '';
  if (mongoUri.startsWith('mongodb://') || mongoUri.startsWith('mongodb+srv://')) {
    if (isProd && mongoUri.includes('127.0.0.1') && !mongoUri.includes('@')) {
      check('WARN', 'Database', 'Production MONGODB_URI points to unauthenticated local MongoDB');
    } else {
      check('PASS', 'Database', 'MONGODB_URI format looks valid');
    }
  } else {
    check(isProd ? 'FAIL' : 'WARN', 'Database', 'MONGODB_URI missing or malformed');
  }

  // 5. Email delivery
  if (isConfigured(env.RESEND_API_KEY) || (isConfigured(env.SMTP_USER) && isConfigured(env.SMTP_PASS))) {
    check('PASS', 'Email', 'Transactional email provider configured (Resend or SMTP)');
  } else {
    check('WARN', 'Email', 'No RESEND_API_KEY or SMTP_USER/SMTP_PASS set — OTP & alert emails will skip live send');
  }

  // 6. Bot protection & Telemetry
  if (isConfigured(env.TURNSTILE_SITE_KEY) && isConfigured(env.TURNSTILE_SECRET_KEY)) {
    check('PASS', 'Turnstile', 'Cloudflare Turnstile site + secret keys configured');
  } else {
    check('WARN', 'Turnstile', 'Cloudflare Turnstile keys unset (recommended before public launch)');
  }

  if ((env.SENTRY_DSN || '').trim() || (env.ERROR_WEBHOOK_URL || '').trim()) {
    check('PASS', 'Telemetry', '5xx error telemetry configured (SENTRY_DSN or ERROR_WEBHOOK_URL)');
  } else {
    check('WARN', 'Telemetry', 'Set SENTRY_DSN or ERROR_WEBHOOK_URL for instant 5xx crash alerts');
  }

  // 7. Payments
  if (env.PAYMENTS_ENABLED === 'true') {
    const provider = env.PAYMENT_PROVIDER || 'upi_qr';
    if (provider === 'stripe' && (!isConfigured(env.STRIPE_SECRET_KEY) || !isConfigured(env.STRIPE_WEBHOOK_SECRET))) {
      check('FAIL', 'Billing', 'PAYMENT_PROVIDER=stripe requires STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET');
    } else if (provider === 'razorpay' && (!isConfigured(env.RAZORPAY_KEY_ID) || !isConfigured(env.RAZORPAY_KEY_SECRET))) {
      check('FAIL', 'Billing', 'PAYMENT_PROVIDER=razorpay requires RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET');
    } else {
      check('PASS', 'Billing', `Payments enabled (${provider})`);
    }
  } else {
    check('PASS', 'Billing', 'PAYMENTS_ENABLED=false (free tier / manual onboarding mode)');
  }

  // 8. Optional OAuth & GitHub App
  if ((env.GOOGLE_CLIENT_ID && !env.GOOGLE_CLIENT_SECRET) || (!env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)) {
    check('WARN', 'OAuth', 'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET should both be set together');
  }
  if ((env.GITHUB_CLIENT_ID && !env.GITHUB_CLIENT_SECRET) || (!env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET)) {
    check('WARN', 'OAuth', 'GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET should both be set together');
  }
  if ((env.GITHUB_APP_ID && !env.GITHUB_APP_PRIVATE_KEY) || (!env.GITHUB_APP_ID && env.GITHUB_APP_PRIVATE_KEY)) {
    check('WARN', 'GitHubApp', 'GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY should both be set together');
  }

  // 9. Worker separation, baseline integrity & observability
  if (env.ENABLE_EMBEDDED_WORKER === 'false') {
    check('PASS', 'Worker', 'ENABLE_EMBEDDED_WORKER=false (dedicated standalone worker process mode)');
  } else if (isProd) {
    check('WARN', 'Worker', 'ENABLE_EMBEDDED_WORKER is enabled — set ENABLE_EMBEDDED_WORKER=false and run dedicated `worker` service for horizontal isolation');
  }

  if (env.ALLOW_INSECURE_HTTP_DEPS === 'true') {
    check(isProd ? 'WARN' : 'PASS', 'Security', 'ALLOW_INSECURE_HTTP_DEPS=true permits non-localhost http:// dependency targets');
  }

  if (isConfigured(env.METRICS_SECRET) && env.METRICS_SECRET.length >= 16) {
    check('PASS', 'Metrics', 'METRICS_SECRET is configured for bearer-authenticated /metrics scraping');
  } else if (isProd) {
    check('WARN', 'Metrics', 'METRICS_SECRET unset — /metrics relies solely on superadmin session auth');
  }

  if (isConfigured(env.BASELINE_SIGNING_KEY) && env.BASELINE_SIGNING_KEY.length >= 32) {
    check('PASS', 'Integrity', 'Dedicated BASELINE_SIGNING_KEY configured for HMAC-signed baselines');
  } else if (isProd) {
    check('WARN', 'Integrity', 'BASELINE_SIGNING_KEY unset — falling back to ENCRYPTION_KEY-derived baseline HMAC');
  }

  console.log('\nUnbrekt Production Preflight Check\n==================================');
  let failCount = 0;
  let warnCount = 0;
  for (const r of results) {
    if (r.status === 'FAIL') failCount += 1;
    if (r.status === 'WARN') warnCount += 1;
    const tag = r.status === 'PASS' ? '[PASS]' : r.status === 'WARN' ? '[WARN]' : '[FAIL]';
    console.log(`${tag} ${r.area.padEnd(10)} ${r.message}`);
  }
  console.log(`\nSummary: ${results.length - failCount - warnCount} passed, ${warnCount} warning(s), ${failCount} failure(s).\n`);

  if (failCount > 0 || (opts.strict && warnCount > 0)) {
    process.exit(1);
  }
}

main();
