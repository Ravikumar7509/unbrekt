import crypto from 'node:crypto';
import type { CookieOptions, Request, Response } from 'express';
import { config, parseDurationToMinutes } from '../config.js';
import { timingSafeCompareStrings } from './security.js';

export const SESSION_COOKIE_NAME = 'unbrekt_session';
export const CSRF_COOKIE_NAME = 'unbrekt_csrf';
const CSRF_HEX_REGEX = /^[a-f0-9]{64}$/i;

/** Extracts and decodes an individual cookie value from a raw HTTP Cookie header. */
export function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const prefix = `${name}=`;
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      try {
        return decodeURIComponent(trimmed.slice(prefix.length));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Converts a JWT duration string ('7d', '12h', '30m') into cookie maxAge milliseconds. */
export function maxAgeMsFromDuration(duration: string): number {
  const mins = parseDurationToMinutes(duration);
  if (mins && mins > 0) {
    return mins * 60 * 1000;
  }
  return 7 * 24 * 60 * 60 * 1000;
}

/** Determines whether the current deployment uses HTTPS transport. */
export function isHttpsDeployment(req?: Request): boolean {
  if (config.API_URL.startsWith('https://') || config.APP_URL.startsWith('https://')) {
    return true;
  }
  if (req) {
    if (req.secure) return true;
    const forwardedProto = req.headers['x-forwarded-proto'];
    if (typeof forwardedProto === 'string' && forwardedProto.split(',')[0]?.trim() === 'https') {
      return true;
    }
  }
  return false;
}

const MULTI_LABEL_PUBLIC_SUFFIXES = new Set([
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'me.uk',
  'net.uk',
  'com.au',
  'net.au',
  'org.au',
  'edu.au',
  'gov.au',
  'co.in',
  'net.in',
  'org.in',
  'firm.in',
  'gen.in',
  'ind.in',
  'co.jp',
  'ne.jp',
  'or.jp',
  'ac.jp',
  'com.br',
  'net.br',
  'org.br',
  'com.sg',
  'org.sg',
  'co.nz',
  'co.za',
  'com.mx',
  'com.hk',
  'com.tw',
  'com.cn',
  'co.kr',
  'vercel.app',
  'netlify.app',
  'onrender.com',
  'herokuapp.com',
  'github.io',
  'pages.dev',
  'workers.dev',
  'fly.dev',
  'railway.app',
  'up.railway.app',
  'run.app',
  'web.app',
  'firebaseapp.com',
  'azurewebsites.net',
  'cloudfront.net'
]);

/** Extracts registrable eTLD+1 site identifier to distinguish same-site subdomains from cross-site origins. */
export function extractSiteKey(rawUrl: string): string {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase().replace(/\.+$/, '');
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
      return 'localhost';
    }
    const parts = host.split('.').filter(Boolean);
    if (parts.length <= 2) return host;

    if (parts.length >= 4) {
      const lastThree = parts.slice(-3).join('.');
      if (MULTI_LABEL_PUBLIC_SUFFIXES.has(lastThree)) {
        return parts.slice(-4).join('.');
      }
    }

    const lastTwo = parts.slice(-2).join('.');
    if (MULTI_LABEL_PUBLIC_SUFFIXES.has(lastTwo)) {
      return parts.slice(-3).join('.');
    }

    return lastTwo;
  } catch {
    return 'localhost';
  }
}

/** Determines SameSite + Secure cookie flags compatible with both same-site subdomains and split hosts. */
function resolveCookieSecurityAttributes(req?: Request): {
  secure: boolean;
  sameSite: 'lax' | 'none';
} {
  const appSite = extractSiteKey(config.APP_URL);
  const apiSite = extractSiteKey(config.API_URL);
  const isCrossSite = appSite !== apiSite;
  const httpsEnabled = isHttpsDeployment(req);

  if (isCrossSite && httpsEnabled) {
    return { secure: true, sameSite: 'none' };
  }
  return {
    secure: config.NODE_ENV === 'production' && httpsEnabled,
    sameSite: 'lax'
  };
}

/** Builds cookie options for HttpOnly session JWT storage. */
export function getSessionCookieOptions(req: Request, maxAgeMs: number): CookieOptions {
  const { secure, sameSite } = resolveCookieSecurityAttributes(req);
  return {
    httpOnly: true,
    secure,
    sameSite,
    path: '/',
    maxAge: maxAgeMs
  };
}

/** Builds cookie options for the companion double-submit CSRF cookie. */
export function getCsrfCookieOptions(req: Request, maxAgeMs: number): CookieOptions {
  const { secure, sameSite } = resolveCookieSecurityAttributes(req);
  return {
    httpOnly: false,
    secure,
    sameSite,
    path: '/',
    maxAge: maxAgeMs
  };
}

/** Generates a random 256-bit CSRF token (64 hex chars). */
export function generateCsrfToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Sets both the HttpOnly authentication session cookie and a fresh double-submit CSRF token cookie.
 * Always called upon login, OAuth completion, 2FA verification, password rotation, or plan upgrade.
 */
export function setSessionCookies(
  req: Request,
  res: Response,
  jwtToken: string,
  durationString: string
): string {
  const maxAgeMs = maxAgeMsFromDuration(durationString);
  const csrfToken = generateCsrfToken();

  res.cookie(SESSION_COOKIE_NAME, jwtToken, getSessionCookieOptions(req, maxAgeMs));
  res.cookie(CSRF_COOKIE_NAME, csrfToken, getCsrfCookieOptions(req, maxAgeMs));

  return csrfToken;
}

/**
 * Returns the active double-submit CSRF token if already valid on the request cookie,
 * or mints & sets a new one without clobbering parallel browser tabs.
 */
export function ensureCsrfCookie(req: Request, res: Response): string {
  const existing = parseCookieValue(req.headers.cookie, CSRF_COOKIE_NAME);
  if (existing && CSRF_HEX_REGEX.test(existing)) {
    return existing;
  }
  const csrfToken = generateCsrfToken();
  res.cookie(
    CSRF_COOKIE_NAME,
    csrfToken,
    getCsrfCookieOptions(req, 7 * 24 * 60 * 60 * 1000)
  );
  return csrfToken;
}

/** Clears both HttpOnly session and CSRF cookies across logout or revoked/suspended sessions. */
export function clearSessionCookies(req: Request, res: Response): void {
  const { secure, sameSite } = resolveCookieSecurityAttributes(req);
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure,
    sameSite,
    path: '/'
  });
  res.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    secure,
    sameSite,
    path: '/'
  });
}

/** Constant-time verification of double-submit CSRF cookie vs X-CSRF-Token header. */
export function verifyDoubleSubmitCsrf(cookieToken: string | null, headerToken: string | undefined): boolean {
  if (!cookieToken || !headerToken) return false;
  if (!CSRF_HEX_REGEX.test(cookieToken) || !CSRF_HEX_REGEX.test(headerToken)) return false;
  return timingSafeCompareStrings(cookieToken, headerToken);
}
