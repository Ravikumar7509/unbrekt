import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, csrfStore, SESSION_HINT_KEY, sessionHintStore } from '../shared/lib/api';
import { siteConfig } from '../config/site';
import { clearPostLoginRedirect } from './redirectTarget';
import {
  AuthContext,
  type AuthSessionPayload,
  type AuthStepResult,
  type TwoFactorChallenge,
  type User
} from './AuthContext';

const AUTH_CHANNEL_NAME = 'unbrekt_auth_channel';
const oauthExchangeCache = new Map<string, Promise<AuthSessionPayload>>();

function broadcastAuthSync(type: 'login' | 'logout'): void {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(AUTH_CHANNEL_NAME);
      ch.postMessage({ type });
      ch.close();
    }
  } catch {
    // ignore BroadcastChannel failures
  }
}

function shouldProbeSessionOnBoot(): boolean {
  if (sessionHintStore.has()) return true;
  const params = new URLSearchParams(window.location.search);
  if (params.get('oauth_code')) return true;
  const p = window.location.pathname;
  return p.startsWith('/app') || p.startsWith('/admin') || p.startsWith('/welcome');
}

function exchangeOAuthCodeOnce(code: string): Promise<AuthSessionPayload> {
  const existing = oauthExchangeCache.get(code);
  if (existing) return existing;
  const pending = api<AuthSessionPayload>('/auth/oauth-exchange', {
    method: 'POST',
    body: { code }
  }).finally(() => {
    setTimeout(() => oauthExchangeCache.delete(code), 5000);
  });
  oauthExchangeCache.set(code, pending);
  return pending;
}

/** Global authentication context provider managing HttpOnly cookie sessions, CSRF state, and 2FA challenges. */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [pendingOAuthCode, setPendingOAuthCode] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('oauth_code');
  });

  const [user, setUser] = useState<User | null>(null);
  const [pendingTwoFactor, setPendingTwoFactor] = useState<TwoFactorChallenge | null>(null);
  const [oauthError, setOAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(() => shouldProbeSessionOnBoot());
  const bootCheckedRef = useRef(false);

  const commitAuthenticatedUser = useCallback(
    (userData: User, options: { broadcast?: boolean } = { broadcast: true }) => {
      sessionHintStore.set();
      setUser(userData);
      setPendingTwoFactor(null);
      if (options.broadcast !== false) {
        broadcastAuthSync('login');
      }
    },
    []
  );

  const refreshUser = useCallback(async (): Promise<void> => {
    const updated = await api<User>('/auth/me');
    sessionHintStore.set();
    setUser(updated);
  }, []);

  // Sync auth state across browser tabs and on 401/suspension expiry
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key !== SESSION_HINT_KEY) return;
      if (e.newValue !== '1') {
        csrfStore.clear();
        setUser(null);
        setPendingTwoFactor(null);
        setLoading(false);
      } else {
        setLoading(true);
        refreshUser()
          .catch(() => {
            sessionHintStore.clear();
            csrfStore.clear();
            setUser(null);
          })
          .finally(() => setLoading(false));
      }
    };

    const handleAuthExpired = () => {
      sessionHintStore.clear();
      csrfStore.clear();
      setUser(null);
      setPendingTwoFactor(null);
      setLoading(false);
    };

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
        channel.onmessage = (event) => {
          const type = event?.data?.type;
          if (type === 'logout') {
            sessionHintStore.clear();
            csrfStore.clear();
            setUser(null);
            setPendingTwoFactor(null);
            setLoading(false);
          } else if (type === 'login') {
            refreshUser()
              .catch(() => {})
              .finally(() => setLoading(false));
          }
        };
      }
    } catch {
      channel = null;
    }

    window.addEventListener('storage', handleStorage);
    window.addEventListener('unbrekt:auth-expired', handleAuthExpired);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('unbrekt:auth-expired', handleAuthExpired);
      try {
        channel?.close();
      } catch {
        // ignore close failure
      }
    };
  }, [refreshUser]);

  // Consume short-lived ?oauth_code= via POST once (StrictMode-safe) so JWT never sits in URLs
  useEffect(() => {
    if (!pendingOAuthCode) return;

    const params = new URLSearchParams(window.location.search);
    if (params.has('oauth_code')) {
      params.delete('oauth_code');
      const cleanSearch = params.toString();
      const cleanUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}`;
      window.history.replaceState({}, '', cleanUrl);
    }

    let cancelled = false;
    exchangeOAuthCodeOnce(pendingOAuthCode)
      .then((res) => {
        if (cancelled) return;
        if (res.requiresTwoFactor && res.challengeToken) {
          setPendingTwoFactor({
            challengeToken: res.challengeToken,
            emailMasked: res.emailMasked || ''
          });
          setPendingOAuthCode(null);
          setLoading(false);
          return;
        }
        if (res.user) {
          commitAuthenticatedUser(res.user);
        }
        setPendingOAuthCode(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setOAuthError(err instanceof Error ? err.message : 'OAuth authentication failed.');
        setPendingOAuthCode(null);
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [pendingOAuthCode, commitAuthenticatedUser]);

  // On mount (when a session hint exists or user lands directly on protected routes), verify HttpOnly cookie via /auth/me
  useEffect(() => {
    if (pendingOAuthCode) return;
    if (bootCheckedRef.current) return;
    bootCheckedRef.current = true;

    if (!shouldProbeSessionOnBoot()) {
      return;
    }

    let cancelled = false;
    api<User>('/auth/me')
      .then((userData) => {
        if (cancelled) return;
        commitAuthenticatedUser(userData, { broadcast: false });
      })
      .catch(() => {
        if (cancelled) return;
        sessionHintStore.clear();
        csrfStore.clear();
        setUser(null);
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [pendingOAuthCode, commitAuthenticatedUser]);

  async function finalizeAuthPayload(res: AuthSessionPayload): Promise<AuthStepResult> {
    if (res.requiresTwoFactor && res.challengeToken) {
      const challenge: TwoFactorChallenge = {
        challengeToken: res.challengeToken,
        emailMasked: res.emailMasked || ''
      };
      setPendingTwoFactor(challenge);
      return {
        status: 'requires_2fa',
        challengeToken: challenge.challengeToken,
        emailMasked: challenge.emailMasked
      };
    }

    if (res.csrfToken) {
      csrfStore.set(res.csrfToken);
    }

    const userData = res.user || (await api<User>('/auth/me'));
    commitAuthenticatedUser(userData);
    return { status: 'authenticated' };
  }

  /** Shared authentication routine for email/password login. */
  async function login(
    email: string,
    password: string,
    turnstileToken?: string
  ): Promise<AuthStepResult> {
    const res = await api<AuthSessionPayload>('/auth/login', {
      body: {
        email,
        password,
        ...(turnstileToken ? { turnstileToken } : {})
      }
    });
    return await finalizeAuthPayload(res);
  }

  async function loginWithGoogle(payload: {
    code?: string;
    redirectUri?: string;
    credential?: string;
    accessToken?: string;
  }): Promise<AuthStepResult> {
    const res = await api<AuthSessionPayload>('/auth/google', {
      method: 'POST',
      body: payload
    });
    return await finalizeAuthPayload(res);
  }

  async function loginWithGitHub(code: string): Promise<AuthStepResult> {
    const res = await api<AuthSessionPayload>('/auth/github', {
      method: 'POST',
      body: { code }
    });
    return await finalizeAuthPayload(res);
  }

  async function verifyTwoFactorLogin(
    challengeToken: string,
    code: string
  ): Promise<{ usedBackupCode?: boolean; remainingBackupCodes?: number }> {
    const res = await api<AuthSessionPayload>('/auth/2fa/verify-login', {
      method: 'POST',
      body: { challengeToken, code }
    });
    if (res.csrfToken) {
      csrfStore.set(res.csrfToken);
    }
    const userData = res.user || (await api<User>('/auth/me'));
    commitAuthenticatedUser(userData);
    return {
      usedBackupCode: res.usedBackupCode,
      remainingBackupCodes: res.remainingBackupCodes
    };
  }

  async function sendSignupOtp(
    name: string,
    email: string,
    password: string,
    turnstileToken?: string
  ): Promise<{ success: boolean; message: string }> {
    return await api<{ success: boolean; message: string }>('/auth/send-signup-otp', {
      body: { name, email, password, ...(turnstileToken ? { turnstileToken } : {}) }
    });
  }

  async function verifySignupOtp(email: string, otp: string): Promise<void> {
    const res = await api<AuthSessionPayload>('/auth/verify-signup-otp', {
      body: { email, otp }
    });
    if (res.csrfToken) {
      csrfStore.set(res.csrfToken);
    }
    const userData = res.user || (await api<User>('/auth/me'));
    commitAuthenticatedUser(userData);
  }

  async function updateProfile(name: string): Promise<void> {
    const updated = await api<User>('/auth/me', {
      method: 'PATCH',
      body: { name }
    });
    setUser(updated);
  }

  const applySession = useCallback(
    (session: { user?: User; csrfToken?: string }): void => {
      if (session.csrfToken) {
        csrfStore.set(session.csrfToken);
      }
      if (session.user) {
        commitAuthenticatedUser(session.user);
      }
    },
    [commitAuthenticatedUser]
  );

  function logout(): void {
    const csrf = csrfStore.get();
    clearPostLoginRedirect();
    sessionHintStore.clear();
    csrfStore.clear();
    setUser(null);
    setPendingTwoFactor(null);
    broadcastAuthSync('logout');

    fetch(`${siteConfig.apiUrl}/api/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(csrf ? { 'X-CSRF-Token': csrf } : {})
      },
      keepalive: true
    }).catch(() => {});
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoggedIn: Boolean(user),
        loading,
        oauthError,
        pendingTwoFactor,
        clearOAuthError: () => setOAuthError(null),
        clearPendingTwoFactor: () => setPendingTwoFactor(null),
        login,
        loginWithGoogle,
        loginWithGitHub,
        verifyTwoFactorLogin,
        sendSignupOtp,
        verifySignupOtp,
        updateProfile,
        refreshUser,
        applySession,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
