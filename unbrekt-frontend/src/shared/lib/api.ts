import { siteConfig } from '../../config/site';

const BASE = siteConfig.apiUrl;
const KEY = 'unbrekt_token';

/** Storage manager for JWT auth token in localStorage. */
export const tokenStore = {
  get: (): string | null => localStorage.getItem(KEY),
  set: (t: string): void => localStorage.setItem(KEY, t),
  clear: (): void => localStorage.removeItem(KEY)
};

/** Unified API fetch wrapper attaching auth tokens, formatting responses, and handling 401 logouts. */
export async function api<T = any>(
  path: string,
  opts: { method?: string; body?: unknown } = {}
): Promise<T> {
  const token = tokenStore.get();
  const url = path.startsWith('/api') ? `${BASE}${path}` : `${BASE}/api${path}`;

  const res = await fetch(url, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` })
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });

  if (res.status === 401 && token) {
    tokenStore.clear();
    window.location.href = '/login';
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : 'Something went wrong. Please try again.');
  }

  return data as T;
}
