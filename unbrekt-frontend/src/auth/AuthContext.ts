import { createContext, useContext } from 'react';

export interface UserSubscription {
  provider: 'stripe' | 'razorpay' | 'upi_qr' | 'manual' | 'none' | string;
  status: 'none' | 'active' | 'trialing' | 'past_due' | 'canceled' | string;
  billingCycle?: 'monthly' | 'annual' | string | null;
  currentPeriodEnd?: string | null;
  trialEndsAt?: string | null;
  cancelAtPeriodEnd?: boolean;
  hasSubscriptionId?: boolean;
}

export interface User {
  id: string;
  name?: string;
  email: string;
  plan: string;
  role?: 'user' | 'admin';
  hasPassword?: boolean;
  twoFactorEnabled?: boolean;
  hasUsedTrial?: boolean;
  subscription?: UserSubscription;
}

export interface TwoFactorChallenge {
  challengeToken: string;
  emailMasked: string;
}

export type AuthStepResult =
  | { status: 'authenticated' }
  | { status: 'requires_2fa'; challengeToken: string; emailMasked: string };

export interface AuthSessionPayload {
  user?: User;
  csrfToken?: string;
  requiresTwoFactor?: boolean;
  challengeToken?: string;
  emailMasked?: string;
  usedBackupCode?: boolean;
  remainingBackupCodes?: number;
}

export interface AuthContextType {
  user: User | null;
  isLoggedIn: boolean;
  loading: boolean;
  oauthError: string | null;
  pendingTwoFactor: TwoFactorChallenge | null;
  clearOAuthError: () => void;
  clearPendingTwoFactor: () => void;
  login: (email: string, password: string, turnstileToken?: string) => Promise<AuthStepResult>;
  loginWithGoogle: (payload: {
    code?: string;
    redirectUri?: string;
    credential?: string;
    accessToken?: string;
  }) => Promise<AuthStepResult>;
  loginWithGitHub: (code: string) => Promise<AuthStepResult>;
  verifyTwoFactorLogin: (
    challengeToken: string,
    code: string
  ) => Promise<{ usedBackupCode?: boolean; remainingBackupCodes?: number }>;
  sendSignupOtp: (
    name: string,
    email: string,
    password: string,
    turnstileToken?: string
  ) => Promise<{ success: boolean; message: string }>;
  verifySignupOtp: (email: string, otp: string) => Promise<void>;
  updateProfile: (name: string) => Promise<void>;
  refreshUser: () => Promise<void>;
  applySession: (session: { user?: User; csrfToken?: string }) => void;
  logout: () => void;
}

export const AuthContext = createContext<AuthContextType>({} as AuthContextType);

/** Hook to access current authentication state and actions. */
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
