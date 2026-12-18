import { siteConfig } from '../../config/site';
import { savePostLoginRedirect } from '../../auth/redirectTarget';

const BASE = siteConfig.apiUrl;
const LEGACY_TOKEN_KEY = 'unbrekt_token';
export const SESSION_HINT_KEY = 'unbrekt_session_hint';
const CSRF_COOKIE_NAME = 'unbrekt_csrf';

// Clean up any legacy localStorage JWT from earlier client builds
try {
  localStorage.removeItem(LEGACY_TOKEN_KEY);
} catch {
  // ignore storage cleanup errors
}

let memoryCsrfToken: string | null = null;
let csrfRefreshPromise: Promise<string | null> | null = null;

function readCsrfCookie(): string | null {
  try {
    if (typeof document === 'undefined' || !document.cookie) return null;
    const prefix = `${CSRF_COOKIE_NAME}=`;
    for (const part of document.cookie.split(';')) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        return decodeURIComponent(trimmed.slice(prefix.length)) || null;
      }
    }
  } catch {
    // ignore cookie parsing errors
  }
  return null;
}

/** Manager for double-submit CSRF tokens kept in memory with same-site cookie fallback. */
export const csrfStore = {
  get: (): string | null => memoryCsrfToken || readCsrfCookie(),
  set: (token: string | null | undefined): void => {
    if (typeof token === 'string' && token.trim()) {
      memoryCsrfToken = token.trim();
    }
  },
  clear: (): void => {
    memoryCsrfToken = null;
  }
};

/** Non-sensitive boolean hint indicating whether an HttpOnly session cookie is active in this browser. */
export const sessionHintStore = {
  has: (): boolean => {
    try {
      return localStorage.getItem(SESSION_HINT_KEY) === '1';
    } catch {
      return false;
    }
  },
  set: (): void => {
    try {
      localStorage.setItem(SESSION_HINT_KEY, '1');
    } catch {
      // ignore storage write errors
    }
  },
  clear: (): void => {
    try {
      localStorage.removeItem(SESSION_HINT_KEY);
    } catch {
      // ignore storage cleanup errors
    }
  }
};

/** Fetches/ensures an active double-submit CSRF cookie + token from the API. */
export async function fetchCsrfToken(): Promise<string | null> {
  if (csrfRefreshPromise) return csrfRefreshPromise;
  csrfRefreshPromise = (async () => {
    try {
      const res = await fetch(`${BASE}/api/auth/csrf`, {
        method: 'GET',
        credentials: 'include'
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => ({}));
      if (typeof data?.csrfToken === 'string' && data.csrfToken.trim()) {
        csrfStore.set(data.csrfToken);
        return data.csrfToken.trim();
      }
      return readCsrfCookie();
    } catch {
      return null;
    } finally {
      csrfRefreshPromise = null;
    }
  })();
  return csrfRefreshPromise;
}

/** Error subclass carrying HTTP status codes from API responses. */
export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/** Unified API fetch wrapper using HttpOnly cookies, CSRF double-submit headers, and session expiry handling. */
export async function api<T = any>(
  path: string,
  opts: { method?: string; body?: unknown } = {}
): Promise<T> {
  const method = (opts.method ?? (opts.body ? 'POST' : 'GET')).toUpperCase();
  const isMutating = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
  const url = path.startsWith('/api') ? `${BASE}${path}` : `${BASE}/api${path}`;

  let csrfToken = isMutating ? csrfStore.get() : null;
  if (isMutating && !csrfToken && sessionHintStore.has() && !path.includes('/auth/csrf')) {
    csrfToken = await fetchCsrfToken();
  }

  const execute = async (tokenHeader: string | null): Promise<Response> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 20000);
    try {
      return await fetch(url, {
        method,
        credentials: 'include',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(isMutating && tokenHeader ? { 'X-CSRF-Token': tokenHeader } : {})
        },
        body: opts.body ? JSON.stringify(opts.body) : undefined
      });
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        throw new ApiError(
          'The request took too long to respond (timed out after 20s). Please try again.',
          504,
          'REQUEST_TIMEOUT'
        );
      }
      throw new ApiError(
        'Could not reach the server. Check your internet connection and try again.',
        0,
        'NETWORK_UNREACHABLE'
      );
    } finally {
      window.clearTimeout(timer);
    }
  };

  const parseBody = async (response: Response): Promise<{ data: any; rawText: string }> => {
    const rawText = await response.text().catch(() => '');
    if (!rawText) return { data: {}, rawText: '' };
    try {
      return { data: JSON.parse(rawText), rawText };
    } catch {
      return { data: {}, rawText };
    }
  };

  let res = await execute(csrfToken);

  if (res.status === 204) {
    return undefined as T;
  }

  let { data, rawText } = await parseBody(res);

  // If CSRF token was missing/stale across tabs, transparently sync /api/auth/csrf and retry once
  if (isMutating && res.status === 403 && data?.code === 'CSRF_INVALID' && !path.includes('/auth/csrf')) {
    const refreshedCsrf = await fetchCsrfToken();
    if (refreshedCsrf) {
      res = await execute(refreshedCsrf);
      if (res.status === 204) {
        return undefined as T;
      }
      const retried = await parseBody(res);
      data = retried.data;
      rawText = retried.rawText;
    }
  }

  if (data && typeof data === 'object' && typeof data.csrfToken === 'string') {
    csrfStore.set(data.csrfToken);
  }

  const isCredentialVerificationEndpoint =
    path.includes('/auth/login') ||
    path.includes('/auth/2fa/verify-login') ||
    path.includes('/auth/2fa/disable') ||
    path.includes('/auth/change-password') ||
    path.includes('/auth/google') ||
    path.includes('/auth/github') ||
    path.includes('/auth/oauth-exchange');

  const hadSessionHint = sessionHintStore.has();
  const isSuspendedSession =
    res.status === 403 &&
    (data?.code === 'ACCOUNT_SUSPENDED' || /suspended/i.test(String(data?.error || '')));

  if ((res.status === 401 && hadSessionHint && !isCredentialVerificationEndpoint) || isSuspendedSession) {
    if (!path.includes('/auth/me')) {
      savePostLoginRedirect(`${window.location.pathname}${window.location.search}${window.location.hash}`);
    }
    sessionHintStore.clear();
    csrfStore.clear();
    window.dispatchEvent(
      new CustomEvent('unbrekt:auth-expired', {
        detail: { reason: isSuspendedSession ? 'suspended' : 'unauthorized' }
      })
    );
  }

  if (!res.ok) {
    const firstIssue =
      Array.isArray(data?.issues) && typeof data.issues[0]?.message === 'string'
        ? data.issues[0].message.trim()
        : '';
    const trimmedRaw = rawText ? rawText.trim() : '';
    const looksLikeHtml = trimmedRaw.startsWith('<');
    const cleanRaw = trimmedRaw && !looksLikeHtml ? trimmedRaw.slice(0, 220) : '';
    const statusFallback =
      res.status === 429
        ? 'Too many requests right now. Please wait a moment and try again.'
        : res.status >= 500
        ? 'The server could not complete this request right now. Please try again shortly.'
        : `Request failed (status ${res.status}).`;

    const resolvedMessage =
      (typeof data?.error === 'string' && data.error.trim()) ||
      (typeof data?.message === 'string' && data.message.trim()) ||
      firstIssue ||
      cleanRaw ||
      statusFallback;

    throw new ApiError(
      resolvedMessage,
      res.status,
      typeof data?.code === 'string' ? data.code : undefined
    );
  }

  return data as T;
}

/** Downloads an authenticated binary/text export attachment (CSV, JSON, SARIF) securely via HttpOnly cookies. */
export async function downloadApiFile(path: string, fallbackFilename: string): Promise<void> {
  const url = path.startsWith('/api') ? `${BASE}${path}` : `${BASE}/api${path}`;
  const res = await fetch(url, {
    method: 'GET',
    credentials: 'include'
  });

  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new ApiError(
      typeof errJson?.error === 'string' ? errJson.error : 'Failed to export file.',
      res.status
    );
  }

  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') || '';
  const match = /filename="?([^"]+)"?/i.exec(disposition);
  const filename = match?.[1] || fallbackFilename;

  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}
