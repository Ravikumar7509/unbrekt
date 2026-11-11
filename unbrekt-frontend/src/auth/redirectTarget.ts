const REDIRECT_STORAGE_KEY = 'unbrekt_post_login_redirect';

interface PathLike {
  pathname?: string;
  search?: string;
  hash?: string;
}

/** Extracts a single-line internal path+query+hash from a router Location object or string. */
export function normalizePathInput(target: string | PathLike | null | undefined): string | null {
  if (!target) return null;
  if (typeof target === 'string') {
    const trimmed = target.trim();
    return trimmed || null;
  }
  if (typeof target.pathname === 'string') {
    return `${target.pathname}${target.search || ''}${target.hash || ''}`;
  }
  return null;
}

function hasAsciiControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/** Validates that a post-login target is strictly an internal authenticated route (no open redirects). */
export function isSafePostLoginPath(path: string | null | undefined): path is string {
  if (!path || typeof path !== 'string') return false;
  if (!path.startsWith('/') || path.startsWith('//') || path.startsWith('/\\')) return false;
  if (hasAsciiControlChar(path) || path.includes('://')) return false;
  return /^\/(?:app|admin|welcome)(?:[/?#]|$)/.test(path);
}

/** Persists a safe internal post-login destination across guest switches and OAuth redirects. */
export function savePostLoginRedirect(target: string | PathLike | null | undefined): void {
  const normalized = normalizePathInput(target);
  if (!isSafePostLoginPath(normalized)) return;
  try {
    sessionStorage.setItem(REDIRECT_STORAGE_KEY, normalized);
  } catch {
    // sessionStorage unavailable (e.g. strict privacy mode)
  }
}

/** Returns the best safe destination from router state or sessionStorage without clearing it prematurely. */
export function peekPostLoginRedirect(locationState: unknown, fallback = '/app'): string {
  const fromState =
    locationState && typeof locationState === 'object' && 'from' in locationState
      ? normalizePathInput((locationState as { from?: PathLike | string }).from)
      : null;

  if (isSafePostLoginPath(fromState)) {
    return fromState;
  }

  try {
    const stored = sessionStorage.getItem(REDIRECT_STORAGE_KEY);
    if (isSafePostLoginPath(stored)) {
      return stored;
    }
  } catch {
    // ignore
  }

  return fallback;
}

/** Clears the stored post-login destination once an authenticated guard renders or user signs out. */
export function clearPostLoginRedirect(): void {
  try {
    sessionStorage.removeItem(REDIRECT_STORAGE_KEY);
  } catch {
    // ignore
  }
}
