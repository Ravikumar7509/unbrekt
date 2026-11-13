import { AsyncLocalStorage } from 'node:async_hooks';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogContext {
  service?: string;
  requestId?: string;
  jobId?: string;
  workerId?: string;
  scanExecutionId?: string;
  tenantId?: string;
}

const LOG_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40
};

const SENSITIVE_KEY_PATTERN =
  /(password|secret|token|authorization|cookie|apikey|api_key|keyhash|privatekey|encryption|signature|credentials|webhook)/i;

const SECRET_VALUE_PATTERNS = [
  /Bearer\s+[A-Za-z0-9._-]+/gi,
  /ubk_[a-f0-9]{16,}/gi,
  /sk_(?:live|test)_[A-Za-z0-9]{10,}/gi,
  /whsec_[A-Za-z0-9]{10,}/gi,
  /rzp_(?:live|test)_[A-Za-z0-9]{8,}/gi,
  /ghp_[A-Za-z0-9]{12,}/gi,
  /ghs_[A-Za-z0-9]{12,}/gi,
  /github_pat_[A-Za-z0-9_]{12,}/gi,
  /re_[A-Za-z0-9_]{12,}/gi
];

const contextStorage = new AsyncLocalStorage<LogContext>();

function redactStringSecrets(val: string): string {
  let out = val;
  for (const pat of SECRET_VALUE_PATTERNS) {
    out = out.replace(pat, '[REDACTED]');
  }
  return out;
}

/** Recursively redacts sensitive fields, Bearer headers, and secret tokens from log metadata. */
export function redactLogValue(value: unknown, keyHint?: string, depth = 0): unknown {
  if (depth > 6) return '[MaxDepth]';
  if (keyHint && SENSITIVE_KEY_PATTERN.test(keyHint)) {
    return '[REDACTED]';
  }
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactStringSecrets(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactStringSecrets(value.message)
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 30).map((item) => redactLogValue(item, undefined, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      out[k] = redactLogValue(v, k, depth + 1);
    }
    return out;
  }
  return String(value);
}

/** Executes an async function with bound correlation IDs (`requestId`, `jobId`, `workerId`, etc.). */
export function runWithLogContext<T>(ctx: LogContext, fn: () => T): T {
  const existing = contextStorage.getStore() || {};
  return contextStorage.run({ ...existing, ...ctx }, fn);
}

/** Merges additional trace attributes into the active AsyncLocalStorage logging context. */
export function updateLogContext(patch: Partial<LogContext>): void {
  const store = contextStorage.getStore();
  if (store) {
    Object.assign(store, patch);
  }
}

export function getLogContext(): LogContext {
  return contextStorage.getStore() || {};
}

function getConfiguredLogLevel(): LogLevel {
  const raw = (process.env.LOG_LEVEL || 'info').toLowerCase();
  if (raw === 'debug' || raw === 'info' || raw === 'warn' || raw === 'error') {
    return raw;
  }
  return 'info';
}

function writeLog(level: LogLevel, msg: string, meta?: Record<string, unknown>): void {
  if (process.env.NODE_ENV === 'test' && process.env.UNBREKT_TEST_LOGS !== '1' && level !== 'error') {
    return;
  }
  if (LOG_PRIORITY[level] < LOG_PRIORITY[getConfiguredLogLevel()]) {
    return;
  }

  const ctx = getLogContext();
  const payload: Record<string, unknown> = {
    timestamp: new Date().toISOString(),
    level,
    service: ctx.service || 'unbrekt-api',
    ...(ctx.requestId ? { requestId: ctx.requestId } : {}),
    ...(ctx.workerId ? { workerId: ctx.workerId } : {}),
    ...(ctx.jobId ? { jobId: ctx.jobId } : {}),
    ...(ctx.scanExecutionId ? { scanExecutionId: ctx.scanExecutionId } : {}),
    ...(ctx.tenantId ? { tenantId: ctx.tenantId } : {}),
    msg: redactStringSecrets(msg),
    ...(meta && Object.keys(meta).length > 0
      ? { meta: redactLogValue(meta) }
      : {})
  };

  const line = JSON.stringify(payload);
  if (level === 'error' || level === 'warn') {
    process.stderr.write(`${line}\n`);
  } else {
    process.stdout.write(`${line}\n`);
  }
}

/** Structured JSON logger with automatic AsyncLocalStorage correlation IDs and secret redaction. */
export const logger = {
  debug: (msg: string, meta?: Record<string, unknown>) => writeLog('debug', msg, meta),
  info: (msg: string, meta?: Record<string, unknown>) => writeLog('info', msg, meta),
  warn: (msg: string, meta?: Record<string, unknown>) => writeLog('warn', msg, meta),
  error: (msg: string, meta?: Record<string, unknown>) => writeLog('error', msg, meta)
};
