import React, { createContext, useContext, useEffect, useState } from 'react';
import { api, tokenStore } from '../shared/lib/api';

export interface User {
  id: string;
  name?: string;
  email: string;
  plan: string;
  role?: 'user' | 'admin';
}

interface AuthContextType {
  user: User | null;
  isLoggedIn: boolean;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  loginWithToken: (jwtToken: string) => Promise<void>;
  loginWithGoogle: (payload: { code?: string; redirectUri?: string; credential?: string; accessToken?: string }) => Promise<void>;
  loginWithGitHub: (code: string) => Promise<void>;
  sendSignupOtp: (name: string, email: string, password: string) => Promise<{ success: boolean; message: string }>;
  verifySignupOtp: (email: string, otp: string) => Promise<void>;
  updateProfile: (name: string) => Promise<void>;
  logout: () => void;
  updatePlan: (newPlan: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({} as AuthContextType);

/** Global authentication context provider managing user sessions and tokens. */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Check if server-side OAuth callback returned a signed JWT in URL query
  const initialToken = (() => {
    const params = new URLSearchParams(window.location.search);
    const oauthToken = params.get('oauth_token');
    if (oauthToken) {
      tokenStore.set(oauthToken);
      params.delete('oauth_token');
      const cleanSearch = params.toString();
      const cleanUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}`;
      window.history.replaceState({}, '', cleanUrl);
      return oauthToken;
    }
    return tokenStore.get();
  })();

  const [token, setToken] = useState<string | null>(initialToken);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(!!initialToken);

  // On mount or token change, fetch authenticated user profile
  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }

    api<User>('/auth/me')
      .then((userData) => {
        setUser(userData);
      })
      .catch(() => {
        logout();
      })
      .finally(() => {
        setLoading(false);
      });
  }, [token]);

  /** Shared authentication routine for email/password login. */
  async function authenticate(path: string, email: string, password: string, name?: string): Promise<void> {
    const res = await api<{ token: string; plan?: string }>(path, {
      body: { email, password, ...(name ? { name } : {}) }
    });

    tokenStore.set(res.token);
    setToken(res.token);

    // Fetch user profile immediately
    const userData = await api<User>('/auth/me');
    setUser(userData);
  }

  const login = (email: string, password: string) => authenticate('/auth/login', email, password);

  async function loginWithToken(jwtToken: string): Promise<void> {
    tokenStore.set(jwtToken);
    setToken(jwtToken);
    const userData = await api<User>('/auth/me');
    setUser(userData);
  }

  async function loginWithGoogle(payload: {
    code?: string;
    redirectUri?: string;
    credential?: string;
    accessToken?: string;
  }): Promise<void> {
    const res = await api<{ token: string; user: User }>('/auth/google', {
      method: 'POST',
      body: payload
    });
    tokenStore.set(res.token);
    setToken(res.token);
    setUser(res.user);
  }

  async function loginWithGitHub(code: string): Promise<void> {
    const res = await api<{ token: string; user: User }>('/auth/github', {
      method: 'POST',
      body: { code }
    });
    tokenStore.set(res.token);
    setToken(res.token);
    setUser(res.user);
  }

  async function sendSignupOtp(name: string, email: string, password: string): Promise<{ success: boolean; message: string }> {
    return await api<{ success: boolean; message: string }>('/auth/send-signup-otp', {
      body: { name, email, password }
    });
  }

  async function verifySignupOtp(email: string, otp: string): Promise<void> {
    const res = await api<{ token: string; user: User }>('/auth/verify-signup-otp', {
      body: { email, otp }
    });
    tokenStore.set(res.token);
    setToken(res.token);
    setUser(res.user);
  }

  async function updateProfile(name: string): Promise<void> {
    const updated = await api<User>('/auth/me', {
      method: 'PATCH',
      body: { name }
    });
    setUser(updated);
  }

  async function updatePlan(newPlan: string): Promise<void> {
    const res = await api<{ token: string; user?: User }>('/auth/upgrade', {
      method: 'POST',
      body: { plan: newPlan }
    });
    if (res?.token) {
      tokenStore.set(res.token);
      setToken(res.token);
    }
    if (res?.user) {
      setUser(res.user);
    }
  }

  function logout(): void {
    tokenStore.clear();
    setToken(null);
    setUser(null);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoggedIn: !!token,
        loading,
        login,
        loginWithToken,
        loginWithGoogle,
        loginWithGitHub,
        sendSignupOtp,
        verifySignupOtp,
        updateProfile,
        logout,
        updatePlan
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

/** Hook to access current authentication state and actions. */
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
