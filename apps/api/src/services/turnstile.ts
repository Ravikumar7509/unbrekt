import type { Request } from 'express';
import { getEffectiveRuntimeConfig } from './runtimeConfig.js';

const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export interface TurnstileVerificationResult {
  ok: boolean;
  bypassed?: boolean;
  error?: string;
}

/** Extracts the connecting client IP (preferring Cloudflare CF-Connecting-IP when proxied). */
export function extractClientIp(req: Request): string | undefined {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) {
    return cfIp.split(',')[0]?.trim();
  }
  if (req.ip && req.ip.trim()) {
    return req.ip.trim();
  }
  return undefined;
}

async function callSiteVerify(
  secret: string,
  token: string,
  remoteIp?: string
): Promise<{ success?: boolean; 'error-codes'?: string[] }> {
  const body = new URLSearchParams({
    secret,
    response: token
  });
  if (remoteIp && remoteIp !== '::1' && remoteIp !== '127.0.0.1') {
    body.set('remoteip', remoteIp);
  }

  const res = await fetch(TURNSTILE_VERIFY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(8000)
  });

  if (!res.ok) {
    throw new Error(`Cloudflare Turnstile endpoint returned HTTP ${res.status}`);
  }

  return (await res.json()) as { success?: boolean; 'error-codes'?: string[] };
}

/**
 * Validates a Cloudflare Turnstile response token against the active secret key(s).
 * Returns `{ ok: true, bypassed: true }` when Turnstile protection is disabled in runtime config.
 */
export async function verifyTurnstileToken(
  token?: string | null,
  remoteIp?: string
): Promise<TurnstileVerificationResult> {
  const runtime = await getEffectiveRuntimeConfig();

  if (!runtime.turnstileEnabled) {
    return { ok: true, bypassed: true };
  }

  const primarySecret = runtime.turnstileSecretKey.trim();
  const secondarySecret = runtime.turnstileSecondarySecretKey.trim();

  if (!primarySecret && !secondarySecret) {
    return {
      ok: false,
      error:
        'Cloudflare Turnstile protection is enabled, but no Secret Key is configured on the server.'
    };
  }

  const cleanToken = typeof token === 'string' ? token.trim() : '';
  if (!cleanToken) {
    return {
      ok: false,
      error: 'Please complete the Cloudflare security check before submitting.'
    };
  }

  try {
    const secretsToTry = [primarySecret, secondarySecret].filter(Boolean);
    let lastCodes: string[] = [];

    for (let i = 0; i < secretsToTry.length; i++) {
      const secret = secretsToTry[i];
      const data = await callSiteVerify(secret, cleanToken, remoteIp);
      if (data.success) {
        return { ok: true };
      }

      lastCodes = Array.isArray(data['error-codes']) ? data['error-codes'] : [];
      // If a secondary rotation secret exists and Cloudflare says invalid-input-secret, retry with secondary
      const shouldTryNext =
        i < secretsToTry.length - 1 &&
        (lastCodes.includes('invalid-input-secret') || lastCodes.length === 0);
      if (!shouldTryNext) {
        break;
      }
    }

    console.warn(`[TURNSTILE] Verification failed: ${lastCodes.join(', ') || 'unknown error'}`);

    if (lastCodes.includes('timeout-or-duplicate')) {
      return {
        ok: false,
        error: 'Security verification expired or already used. Please re-verify and try again.'
      };
    }

    if (lastCodes.includes('invalid-input-secret')) {
      return {
        ok: false,
        error: 'Server Turnstile Secret Key mismatch. Contact administrator.'
      };
    }

    return {
      ok: false,
      error: 'Cloudflare security verification failed. Please retry the check.'
    };
  } catch (err: any) {
    console.warn(`[TURNSTILE] Siteverify request error: ${err.message}`);
    return {
      ok: false,
      error: 'Unable to reach Cloudflare security verification. Please try again.'
    };
  }
}
