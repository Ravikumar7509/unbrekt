import crypto from 'node:crypto';
import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import mongoose from 'mongoose';
import { safePinnedRequest, validateSafeTargetUrlAsync } from '@unbrekt/core';
import { config } from './config.js';
import { checkDbReadiness, connectDb, disconnectDb } from './lib/db.js';
import { logger, runWithLogContext } from './lib/logger.js';
import { formatPrometheusMetrics, getMetricsSnapshot, recordHttpMetric } from './lib/metrics.js';
import { timingSafeCompareStrings } from './lib/security.js';
import { dispatchSentryErrorEvent } from './lib/telemetry.js';
import { tryResolveAuth } from './middleware/auth.js';
import {
  CSRF_COOKIE_NAME,
  parseCookieValue,
  SESSION_COOKIE_NAME,
  verifyDoubleSubmitCsrf
} from './lib/authCookies.js';
import { getQueueOverviewStats } from './services/queue.js';
import { getEffectiveRuntimeConfig } from './services/runtimeConfig.js';
import authRouter from './routes/auth.js';
import projectsRouter from './routes/projects.js';
import overviewRouter from './routes/overview.js';
import changesRouter from './routes/changes.js';
import alertsRouter from './routes/alerts.js';
import planRouter from './routes/plan.js';
import adminRouter from './routes/admin.js';
import cliRouter from './routes/cli.js';
import publicRouter from './routes/public.js';
import mcpOAuthCallbackRouter from './routes/mcpOAuthCallback.js';
import { billingRouter } from './routes/billing.js';
import { startScheduler, stopScheduler } from './scheduler.js';

const app = express();

// Trust configured reverse proxy hops (default 1: Cloudflare, NGINX, Render, Railway)
app.set('trust proxy', config.TRUST_PROXY_HOPS);
app.disable('x-powered-by');

// Correlate every HTTP request with an X-Request-Id, AsyncLocalStorage log context & latency telemetry
app.use((req: Request, res: Response, next: NextFunction) => {
  const rawReqId = req.headers['x-request-id'];
  const requestId =
    typeof rawReqId === 'string' && /^[A-Za-z0-9_.-]{8,64}$/.test(rawReqId.trim())
      ? rawReqId.trim()
      : crypto.randomUUID();
  res.setHeader('X-Request-Id', requestId);
  const startedAt = Date.now();

  runWithLogContext({ service: 'api', requestId }, () => {
    res.on('finish', () => {
      const durationMs = Date.now() - startedAt;
      recordHttpMetric(res.statusCode, durationMs);
      if (res.statusCode >= 500) {
        logger.error('http.request_error', {
          method: req.method,
          path: req.originalUrl || req.path,
          statusCode: res.statusCode,
          durationMs
        });
      }
    });
    next();
  });
});

// HTTP security headers
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' }
  })
);

// Strict CORS origin validation (production enforces HTTPS unbrekt.com domains)
const allowedOrigins = new Set<string>([
  config.APP_URL,
  'https://unbrekt.com',
  'https://www.unbrekt.com'
]);

if (config.NODE_ENV !== 'production') {
  allowedOrigins.add('http://unbrekt.com');
  allowedOrigins.add('http://www.unbrekt.com');
  allowedOrigins.add('http://localhost:7509');
  allowedOrigins.add('http://127.0.0.1:7509');
  allowedOrigins.add('http://localhost:5173');
  allowedOrigins.add('http://localhost:5174');
}

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Origin not allowed by Unbrekt CORS policy'));
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Request-Id']
  })
);

// Preserve raw JSON bytes for Razorpay, Stripe & GitHub App webhook HMAC verification prior to express.json()
app.use('/api/billing/webhook', express.raw({ type: 'application/json', limit: '256kb' }));
app.use('/api/projects/github-webhook', express.raw({ type: 'application/json', limit: '512kb' }));

// Allow up to 2MB for OpenAI tool schema JSON & CLI pushed payloads, 256KB on public playground, keep 100KB everywhere else
app.use('/api/projects', express.json({ limit: '2mb' }));
app.use('/api/cli', express.json({ limit: '2mb' }));
app.use('/api/public', express.json({ limit: '256kb' }));
app.use(express.json({ limit: '100kb' }));

const UNSAFE_PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SAFE_JSON_SCHEMA_DOLLAR_KEYS = new Set([
  '$schema',
  '$id',
  '$ref',
  '$defs',
  '$comment',
  '$anchor',
  '$dynamicRef',
  '$dynamicAnchor',
  '$recursiveRef',
  '$recursiveAnchor',
  '$vocabulary'
]);
const SCHEMA_SUBTREE_KEYS = new Set(['tools', 'inputSchema', 'outputSchema', 'annotations']);

/**
 * Recursively strips prototype-pollution and MongoDB operator keys (`$` / `.`) to prevent NoSQL injection,
 * while preserving safe JSON Schema keywords (`$schema`, `$ref`, `$defs`, ...) and dotted property names
 * inside MCP/OpenAI tool definition subtrees on `/api/cli` and `/api/projects`.
 */
function sanitizeNoSqlPayload(obj: any, allowSchemaSubtree = false, inSchemaSubtree = false): any {
  if (Array.isArray(obj)) {
    return obj.map((item) => sanitizeNoSqlPayload(item, allowSchemaSubtree, inSchemaSubtree));
  }
  if (obj !== null && typeof obj === 'object') {
    const cleaned: Record<string, any> = {};
    for (const [key, value] of Object.entries(obj)) {
      if (UNSAFE_PROTOTYPE_KEYS.has(key)) {
        continue;
      }
      const nextInSchema =
        inSchemaSubtree || (allowSchemaSubtree && SCHEMA_SUBTREE_KEYS.has(key));

      if (key.startsWith('$')) {
        if (!inSchemaSubtree || !SAFE_JSON_SCHEMA_DOLLAR_KEYS.has(key)) {
          continue;
        }
      } else if (key.includes('.') && !inSchemaSubtree) {
        continue;
      }

      cleaned[key] = sanitizeNoSqlPayload(value, allowSchemaSubtree, nextInSchema);
    }
    return cleaned;
  }
  return obj;
}

/** Recursively strips MongoDB operator keys in-place (safe for Express req.query objects). */
function sanitizeInPlace(obj: any): void {
  if (obj === null || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    for (const item of obj) {
      sanitizeInPlace(item);
    }
    return;
  }
  for (const key of Object.keys(obj)) {
    if (UNSAFE_PROTOTYPE_KEYS.has(key) || key.startsWith('$') || key.includes('.')) {
      delete obj[key];
      continue;
    }
    sanitizeInPlace(obj[key]);
  }
}

app.use((req: Request, _res: Response, next: NextFunction) => {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    const allowSchemaBody =
      req.path.startsWith('/api/cli') || req.path.startsWith('/api/projects');
    req.body = sanitizeNoSqlPayload(req.body, allowSchemaBody, false);
  }
  if (req.params && typeof req.params === 'object') {
    req.params = sanitizeNoSqlPayload(req.params, false, false);
  }
  if (req.query && typeof req.query === 'object') {
    sanitizeInPlace(req.query);
  }
  next();
});

const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Enforce origin check + double-submit CSRF token validation on all cookie-authenticated mutations
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  if (SAFE_HTTP_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  // Server-to-server payment & GitHub webhooks authenticate via HMAC signatures instead of browser cookies
  if (req.path.startsWith('/billing/webhook') || req.path.startsWith('/projects/github-webhook')) {
    next();
    return;
  }

  // Explicit Bearer API/CLI clients are not vulnerable to ambient browser cookie CSRF
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    next();
    return;
  }

  const hasSessionCookie = Boolean(parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME));
  if (!hasSessionCookie) {
    next();
    return;
  }

  const originHeader = req.headers.origin;
  if (typeof originHeader === 'string' && originHeader.trim()) {
    if (!allowedOrigins.has(originHeader.trim())) {
      res.status(403).json({
        error: 'Request origin is not permitted.',
        code: 'CSRF_INVALID'
      });
      return;
    }
  } else if (typeof req.headers.referer === 'string' && req.headers.referer.trim()) {
    try {
      const refOrigin = new URL(req.headers.referer.trim()).origin;
      if (!allowedOrigins.has(refOrigin)) {
        res.status(403).json({
          error: 'Request referer is not permitted.',
          code: 'CSRF_INVALID'
        });
        return;
      }
    } catch {
      res.status(403).json({
        error: 'Invalid request referer header.',
        code: 'CSRF_INVALID'
      });
      return;
    }
  }

  const cookieCsrf = parseCookieValue(req.headers.cookie, CSRF_COOKIE_NAME);
  const headerCsrf =
    typeof req.headers['x-csrf-token'] === 'string'
      ? req.headers['x-csrf-token'].trim()
      : undefined;

  if (!verifyDoubleSubmitCsrf(cookieCsrf, headerCsrf)) {
    res.status(403).json({
      error: 'CSRF validation failed. Please refresh and try again.',
      code: 'CSRF_INVALID'
    });
    return;
  }

  next();
});

// Global API rate limiter against DDoS and automated scraping (400 req / 15 min per IP)
const globalApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 400,
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: 429,
  message: { error: 'Too many API requests from this IP. Please slow down and try again shortly.' }
});

app.use('/api', globalApiLimiter);

// Health check endpoint with real database readiness, scan toggle, and maintenance state verification
app.get('/health', async (_req: Request, res: Response) => {
  const isDbConnected = mongoose.connection.readyState === 1;
  if (!isDbConnected) {
    res.status(503).json({
      ok: false,
      status: 'degraded',
      error: 'Database disconnected or connecting'
    });
    return;
  }

  try {
    const runtime = await getEffectiveRuntimeConfig();
    const status = runtime.maintenanceMode
      ? 'maintenance'
      : runtime.scanEnabled
      ? 'operational'
      : 'degraded';

    res.status(200).json({
      ok: !runtime.maintenanceMode,
      status,
      database: 'connected',
      scanEnabled: runtime.scanEnabled,
      maintenanceMode: runtime.maintenanceMode,
      ...(runtime.maintenanceMode && runtime.maintenanceMessage
        ? { maintenanceMessage: runtime.maintenanceMessage }
        : {}),
      environment: config.NODE_ENV,
      domain: config.API_URL
    });
  } catch {
    res.status(200).json({
      ok: true,
      status: 'operational',
      database: 'connected',
      environment: config.NODE_ENV,
      domain: config.API_URL
    });
  }
});

// Kubernetes / container liveness probe (process running)
app.get('/healthz', (_req: Request, res: Response) => {
  res.status(200).json({
    ok: true,
    status: 'alive',
    pid: process.pid,
    uptimeSeconds: Math.round(process.uptime())
  });
});

// Readiness probe verifying live MongoDB ping connectivity and operational runtime state
app.get('/readyz', async (_req: Request, res: Response) => {
  const dbReady = await checkDbReadiness();
  if (!dbReady.ok) {
    res.status(503).json({
      ok: false,
      status: 'not_ready',
      database: 'disconnected',
      error: dbReady.error || 'Database readiness probe failed'
    });
    return;
  }

  const [runtime, queue] = await Promise.all([
    getEffectiveRuntimeConfig().catch(() => null),
    getQueueOverviewStats().catch(() => null)
  ]);

  res.status(200).json({
    ok: !runtime?.maintenanceMode,
    status: runtime?.maintenanceMode ? 'maintenance' : 'ready',
    database: { status: 'connected', latencyMs: dbReady.latencyMs },
    embeddedWorker: config.ENABLE_EMBEDDED_WORKER,
    queue: queue
      ? {
          queued: queue.queued,
          running: queue.running,
          deadLetter: queue.deadLetter,
          activeWorkers: queue.workers?.length || 0
        }
      : null
  });
});

// Operational Prometheus / JSON metrics endpoint (protected by METRICS_SECRET or Admin session)
app.get('/metrics', async (req: Request, res: Response) => {
  const metricsSecret = (config.METRICS_SECRET || '').trim();
  const headerSecret =
    (typeof req.headers['x-metrics-secret'] === 'string' && req.headers['x-metrics-secret'].trim()) ||
    (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7).trim() : '');

  let authorized = Boolean(
    metricsSecret && headerSecret && timingSafeCompareStrings(headerSecret, metricsSecret)
  );
  if (!authorized) {
    const authUser = await tryResolveAuth(req);
    authorized = Boolean(authUser && authUser.role === 'admin');
  }

  if (!authorized) {
    res.status(403).json({ error: 'Metrics access requires administrator privileges or METRICS_SECRET.' });
    return;
  }

  const queue =
    mongoose.connection.readyState === 1
      ? await getQueueOverviewStats().catch(() => ({ queued: 0, running: 0, deadLetter: 0, completed: 0, outboxPending: 0, outboxDeadLetter: 0, workers: [] }))
      : { queued: 0, running: 0, deadLetter: 0, completed: 0, outboxPending: 0, outboxDeadLetter: 0, workers: [] };

  const wantsPrometheus =
    req.query.format === 'prometheus' ||
    (req.headers.accept || '').includes('text/plain') ||
    (req.headers.accept || '').includes('application/openmetrics-text');

  if (wantsPrometheus) {
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.status(200).send(formatPrometheusMetrics(queue));
    return;
  }

  res.status(200).json({
    metrics: getMetricsSnapshot(),
    queue: {
      queued: queue.queued,
      running: queue.running,
      deadLetter: queue.deadLetter,
      outboxPending: queue.outboxPending,
      outboxDeadLetter: queue.outboxDeadLetter,
      activeWorkers: queue.workers?.length || 0
    }
  });
});

// Mount API routes
app.use('/api/auth', authRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/overview', overviewRouter);
app.use('/api/changes', changesRouter);
app.use('/api/alerts', alertsRouter);
app.use('/api/plan', planRouter);
app.use('/api/cli', cliRouter);
app.use('/api/admin', adminRouter);
app.use('/api/billing', billingRouter);
app.use('/api/public', publicRouter);
app.use('/api/mcp-oauth', mcpOAuthCallbackRouter);

// 404 catch-all
app.use((_req: Request, res: Response) => {
  res.status(404).json({ error: 'Endpoint not found' });
});

/** Emits structured server error logs and dispatches alerts to SENTRY_DSN and/or ERROR_WEBHOOK_URL without leaking secrets. */
async function reportServerError(source: string, err: unknown, req?: Request): Promise<void> {
  const message = err instanceof Error ? err.message : String(err || 'Unknown server error');
  console.error(`[ERROR] ${source}:`, message);

  const method = req?.method;
  const path = req ? req.originalUrl || req.path : undefined;

  if ((config.SENTRY_DSN || '').trim()) {
    await dispatchSentryErrorEvent({
      dsn: config.SENTRY_DSN,
      source,
      err,
      environment: config.NODE_ENV,
      method,
      path
    }).catch(() => false);
  }

  const webhookUrl = (config.ERROR_WEBHOOK_URL || '').trim();
  if (!webhookUrl) return;

  const payload = {
    service: 'unbrekt-api',
    environment: config.NODE_ENV,
    source,
    message,
    ...(req ? { method, path } : {}),
    timestamp: new Date().toISOString()
  };

  try {
    await validateSafeTargetUrlAsync(webhookUrl, {
      blockPrivate: config.NODE_ENV === 'production'
    });
    await safePinnedRequest(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      timeoutMs: 5000,
      blockPrivate: config.NODE_ENV === 'production'
    });
  } catch {
    // Non-blocking error telemetry hook
  }
}

// Global error handler preventing internal stack trace leaks in production
app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  if (err?.message?.includes('CORS')) {
    res.status(403).json({ error: 'Origin not allowed by Unbrekt CORS policy' });
    return;
  }
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    res.status(413).json({ error: 'Request payload too large.' });
    return;
  }
  const statusCode = typeof err?.status === 'number' ? err.status : 500;
  if (statusCode >= 500) {
    void reportServerError('express_error_handler', err, req);
  }
  res.status(statusCode).json({
    error: config.NODE_ENV === 'production' ? 'Internal server error' : err?.message || 'Internal server error'
  });
});

/** Initializes MongoDB connection, starts Express server, fires background scheduler, and wires clean shutdown. */
async function bootstrap(): Promise<void> {
  try {
    await connectDb();
  } catch (err: any) {
    logger.error('db.bootstrap_error', { error: err?.message });
  }

  const server = app.listen(config.PORT, () => {
    logger.info('api.listening', {
      port: config.PORT,
      env: config.NODE_ENV,
      appUrl: config.APP_URL,
      apiUrl: config.API_URL,
      embeddedWorker: config.ENABLE_EMBEDDED_WORKER
    });
    startScheduler();
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('api.shutdown_signal', { signal });

    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      setTimeout(resolve, 10_000).unref();
    });

    await stopScheduler();
    await disconnectDb();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

if (config.NODE_ENV !== 'test' && process.env.UNBREKT_SKIP_BOOTSTRAP !== '1') {
  process.on('unhandledRejection', (reason) => {
    void reportServerError('unhandledRejection', reason);
  });
  process.on('uncaughtException', (err) => {
    void reportServerError('uncaughtException', err);
  });

  bootstrap().catch((err) => {
    console.error('Bootstrap error:', err);
  });
}

export { app };
export default app;
