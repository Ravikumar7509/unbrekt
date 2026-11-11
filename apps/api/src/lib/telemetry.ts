import crypto from 'node:crypto';
import { safePinnedRequest, validateSafeTargetUrlAsync } from '@unbrekt/core';

export interface ParsedSentryDsn {
  endpointUrl: string;
  publicKey: string;
  projectId: string;
}

/**
 * Parses a standard Sentry DSN (`https://<key>@<host>/<projectId>`) into an HTTP Store API
 * endpoint so Unbrekt can dispatch 5xx telemetry without heavyweight native instrumentation dependencies.
 */
export function parseSentryDsn(rawDsn?: string | null): ParsedSentryDsn | null {
  const trimmed = (rawDsn || '').trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const publicKey = parsed.username?.trim();
    if (!publicKey) return null;

    const pathSegments = parsed.pathname.split('/').filter(Boolean);
    const projectId = pathSegments.pop();
    if (!projectId || !/^\d+$/.test(projectId)) return null;

    const prefix = pathSegments.length > 0 ? `/${pathSegments.join('/')}` : '';
    const endpointUrl = `${parsed.protocol}//${parsed.host}${prefix}/api/${projectId}/store/`;
    return { endpointUrl, publicKey, projectId };
  } catch {
    return null;
  }
}

/** Dispatches a lightweight JSON error payload to Sentry when SENTRY_DSN is configured. */
export async function dispatchSentryErrorEvent(params: {
  dsn?: string | null;
  source: string;
  err: unknown;
  environment: string;
  method?: string;
  path?: string;
}): Promise<boolean> {
  const parsed = parseSentryDsn(params.dsn);
  if (!parsed) return false;

  const isProd = params.environment === 'production';
  const errObj = params.err instanceof Error ? params.err : null;
  const message = errObj?.message || String(params.err || 'Unknown server error');
  const eventId = crypto.randomBytes(16).toString('hex');

  const eventPayload = {
    event_id: eventId,
    timestamp: new Date().toISOString(),
    platform: 'node',
    level: 'error',
    environment: params.environment,
    logger: `unbrekt-api.${params.source}`,
    exception: {
      values: [
        {
          type: errObj?.name || 'Error',
          value: message
        }
      ]
    },
    tags: {
      service: 'unbrekt-api',
      source: params.source,
      ...(params.method ? { http_method: params.method } : {})
    },
    ...(params.path
      ? {
          request: {
            method: params.method || 'GET',
            url: params.path
          }
        }
      : {})
  };

  try {
    await validateSafeTargetUrlAsync(parsed.endpointUrl, { blockPrivate: isProd });
    const res = await safePinnedRequest(parsed.endpointUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_client=unbrekt-api/2.1.0, sentry_key=${parsed.publicKey}`
      },
      body: JSON.stringify(eventPayload),
      timeoutMs: 4000,
      blockPrivate: isProd
    });
    return res.status >= 200 && res.status < 300;
  } catch {
    return false;
  }
}
