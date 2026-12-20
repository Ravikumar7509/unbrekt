import { isIP } from 'node:net';
import type { Request } from 'express';
import { config } from '../config.js';
import { getEffectiveRuntimeWithFallback } from './runtimeConfig.js';

const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export interface TurnstileVerificationResult {
  ok: boolean;
  bypassed?: boolean;
  error?: string;
}

/** Extracts a validated client IP from trusted proxy hops (only honoring CF-Connecting-IP when explicitly enabled). */
export function extractClientIp(req: Request): string | undefined {
  if (config.TRUST_CF_CONNECTING_IP) {
    const cfIp = req.headers['cf-connecting-ip'];
    if (typeof cfIp === 'string' && cfIp.trim()) {
      const candidate = cfIp.split(',')[0]?.trim() || '';
      if (isIP(candidate) !== 0) {
        return candidate;
      }
    }
  }
  if (req.ip && req.ip.trim()) {
    const clean = req.ip.trim().replace(/^::ffff:/i, '');
    if (isIP(clean) !== 0) {
      return clean;
    }
    if (isIP(req.ip.trim()) !== 0) {
      return req.ip.trim();
    }
  }
  const socketIp = req.socket?.remoteAddress?.trim();
  if (socketIp) {
    const cleanSocket = socketIp.replace(/^::ffff:/i, '');
    if (isIP(cleanSocket) !== 0) return cleanSocket;
    if (isIP(socketIp) !== 0) return socketIp;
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
 * Validates a Cloudflare Turnstile token against active secrets (Admin override first,
 * falling back automatically to original .env configuration if an admin override secret fails).
 */
export async function verifyTurnstileToken(
  token?: string | null,
  remoteIp?: string
): Promise<TurnstileVerificationResult> {
  const { effective: runtime, envFallback, sources } = await getEffectiveRuntimeWithFallback();

  if (!runtime.turnstileEnabled) {
    return { ok: true, bypassed: true };
  }

  const primarySecret = runtime.turnstileSecretKey.trim();
  const secondarySecret = runtime.turnstileSecondarySecretKey.trim();

  if (!primarySecret && !secondarySecret) {
    if (!envFallback.turnstileEnabled) {
      return { ok: true, bypassed: true };
    }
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
    // Include .env fallback secrets as backup only if Admin overrode keys
    const rawSecrets = [
      primarySecret,
      secondarySecret,
      ...(sources.turnstile === 'admin'
        ? [envFallback.turnstileSecretKey.trim(), envFallback.turnstileSecondarySecretKey.trim()]
        : [])
    ];
    const secretsToTry = Array.from(new Set(rawSecrets.filter(Boolean)));
    let lastCodes: string[] = [];

    for (let i = 0; i < secretsToTry.length; i++) {
      const secret = secretsToTry[i];
      const data = await callSiteVerify(secret, cleanToken, remoteIp);
      if (data.success) {
        return { ok: true };
      }

      lastCodes = Array.isArray(data['error-codes']) ? data['error-codes'] : [];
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

    // If an Admin secret override failed with invalid-input-secret and .env had Turnstile OFF, fall back to .env (bypass) so users are never locked out
    if (lastCodes.includes('invalid-input-secret')) {
      if (sources.turnstile === 'admin' && !envFallback.turnstileEnabled) {
        console.warn('[TURNSTILE] Admin Turnstile Secret Key rejected by Cloudflare; falling back to .env (OFF).');
        return { ok: true, bypassed: true };
      }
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
    if (sources.turnstile === 'admin' && !envFallback.turnstileEnabled) {
      console.warn('[TURNSTILE] Admin Turnstile override check unreachable; falling back to .env (OFF).');
      return { ok: true, bypassed: true };
    }
    return {
      ok: false,
      error: 'Unable to reach Cloudflare security verification. Please try again.'
    };
  }
}
