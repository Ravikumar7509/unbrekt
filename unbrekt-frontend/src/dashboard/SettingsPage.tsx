import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { triggerSync, useApi } from './hooks/useApi';
import { api } from '../shared/lib/api';
import { Button } from '../shared/ui/Button';
import { ConfirmDialog } from './components/ConfirmDialog';
import { UpgradeModal } from './components/UpgradeModal';
import { siteConfig } from '../config/site';
import {
  User,
  Sparkles,
  Layers,
  AlertTriangle,
  AlertCircle,
  Check,
  CreditCard,
  KeyRound,
  ShieldCheck,
  Copy,
  QrCode,
  X,
  Key,
  Terminal,
  Plus,
  Trash2,
  RefreshCw
} from 'lucide-react';

interface CliApiKeyItem {
  id: string;
  name: string;
  keyPrefix: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

interface PlanResponse {
  plan: string;
  limits: {
    maxProjects: number;
    maxDependencies: number;
    scanIntervalMinutes: number;
  };
  usage: {
    projects: number;
    dependencies: number;
  };
}

function formatScanInterval(minutes?: number): string {
  if (!minutes || !Number.isFinite(minutes)) return 'Every 24 hours';
  if (minutes >= 60 && minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? 'Every 1 hour' : `Every ${hours} hours`;
  }
  return `Every ${minutes} minutes`;
}

export default function SettingsPage() {
  const { user, logout, updateProfile, applySession, refreshUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: planData, reload: reloadPlan } = useApi<PlanResponse>('/plan');

  const [isUpgradeModalOpen, setIsUpgradeModalOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const nameInput = nameDraft ?? (user?.name || '');
  const setNameInput = (val: string) => setNameDraft(val);
  const [savingName, setSavingName] = useState(false);
  const [nameSuccess, setNameSuccess] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [billingNotice, setBillingNotice] = useState<{
    type: 'success' | 'warning' | 'error';
    message: string;
  } | null>(() => {
    if (searchParams.get('payment_cancelled') === '1') {
      return {
        type: 'warning',
        message: 'Stripe checkout was cancelled before payment completed. No charges were made.'
      };
    }
    if (searchParams.get('stripe_session_id') && searchParams.get('order_id')) {
      return { type: 'warning', message: 'Verifying Stripe payment session...' };
    }
    return null;
  });

  // Password & Session Security state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Authenticator App (TOTP 2FA) state
  const [twoFactorSetup, setTwoFactorSetup] = useState<{
    qrDataUrl: string;
    manualKey: string;
  } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [twoFactorBackupCodes, setTwoFactorBackupCodes] = useState<string[] | null>(null);
  const [twoFactorDisableOpen, setTwoFactorDisableOpen] = useState(false);
  const [twoFactorDisablePassword, setTwoFactorDisablePassword] = useState('');
  const [twoFactorDisableCode, setTwoFactorDisableCode] = useState('');
  const [twoFactorLoading, setTwoFactorLoading] = useState(false);
  const [twoFactorError, setTwoFactorError] = useState<string | null>(null);
  const [twoFactorSuccess, setTwoFactorSuccess] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'manual' | 'backup' | 'cli_token' | 'cli_cmd' | null>(null);

  // Scoped CLI API Keys state
  const [apiKeys, setApiKeys] = useState<CliApiKeyItem[]>([]);
  const [apiKeysLoading, setApiKeysLoading] = useState(true);
  const [apiKeysError, setApiKeysError] = useState<string | null>(null);
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyExpiryDays, setNewKeyExpiryDays] = useState<string>('90');
  const [creatingKey, setCreatingKey] = useState(false);
  const [newlyCreatedToken, setNewlyCreatedToken] = useState<string | null>(null);
  const [keyToRevoke, setKeyToRevoke] = useState<CliApiKeyItem | null>(null);
  const [revokingKey, setRevokingKey] = useState(false);

  // Subscription auto-renew cancellation state
  const [cancelSubConfirmOpen, setCancelSubConfirmOpen] = useState(false);
  const [cancelingSub, setCancelingSub] = useState(false);

  const plan = user?.plan || 'free';
  const subscription = user?.subscription;
  const hasManageableRecurringSub = Boolean(
    subscription?.hasSubscriptionId &&
      (subscription.provider === 'stripe' || subscription.provider === 'razorpay') &&
      subscription.status !== 'canceled' &&
      subscription.status !== 'none'
  );
  const displayName = user?.name?.trim() || user?.email?.split('@')[0] || 'Developer';

  const loadApiKeys = async () => {
    try {
      setApiKeysLoading(true);
      setApiKeysError(null);
      const res = await api<{ keys: CliApiKeyItem[] }>('/auth/api-keys');
      setApiKeys(res.keys || []);
    } catch (err: any) {
      setApiKeysError(err?.message || 'Failed to load CLI API keys.');
    } finally {
      setApiKeysLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    api<{ keys: CliApiKeyItem[] }>('/auth/api-keys')
      .then((res) => {
        if (active) setApiKeys(res.keys || []);
      })
      .catch((err: any) => {
        if (active) setApiKeysError(err?.message || 'Failed to load CLI API keys.');
      })
      .finally(() => {
        if (active) setApiKeysLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Verify Stripe Checkout return session automatically
  useEffect(() => {
    const stripeSessionId = searchParams.get('stripe_session_id');
    const orderId = searchParams.get('order_id');
    const paymentCancelled = searchParams.get('payment_cancelled');

    if (paymentCancelled === '1') {
      setSearchParams({}, { replace: true });
      return;
    }

    if (!stripeSessionId || !orderId) return;

    let cancelled = false;

    api<{
      success: boolean;
      status: string;
      csrfToken?: string;
      user?: any;
      message?: string;
    }>('/billing/verify', {
      method: 'POST',
      body: {
        orderId,
        paymentId: stripeSessionId,
        notes: 'Stripe Checkout session verification'
      }
    })
      .then(async (res) => {
        if (cancelled) return;
        if (res.csrfToken || res.user) {
          applySession({ user: res.user, csrfToken: res.csrfToken });
        } else {
          await refreshUser().catch(() => {});
        }
        reloadPlan();
        triggerSync();
        setBillingNotice({
          type: 'success',
          message: res.message || 'Payment verified and subscription tier upgraded!'
        });
      })
      .catch((err: any) => {
        if (cancelled) return;
        setBillingNotice({
          type: 'error',
          message: err?.message || 'Unable to verify Stripe payment session.'
        });
      })
      .finally(() => {
        if (!cancelled) {
          setSearchParams({}, { replace: true });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [searchParams, setSearchParams, applySession, refreshUser, reloadPlan]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setNameSuccess(false);
    try {
      setSavingName(true);
      await updateProfile(nameInput.trim());
      setNameDraft(null);
      setNameSuccess(true);
      setTimeout(() => setNameSuccess(false), 3000);
    } catch (err: any) {
      setProfileError(err.message || 'Failed to update profile.');
    } finally {
      setSavingName(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (user?.hasPassword !== false && !currentPassword) {
      setPasswordError('Please enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }

    try {
      setSavingPassword(true);
      const res = await api<{ csrfToken?: string; user?: any; message?: string }>(
        '/auth/change-password',
        {
          method: 'POST',
          body: {
            ...(user?.hasPassword !== false ? { currentPassword } : {}),
            newPassword
          }
        }
      );

      if (res.csrfToken || res.user) {
        applySession({ user: res.user, csrfToken: res.csrfToken });
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSuccess(
        res.message || 'Password updated. Active sessions on other devices have been revoked.'
      );
    } catch (err: any) {
      setPasswordError(err.message || 'Failed to update password.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleStartTwoFactorSetup = async () => {
    setTwoFactorError(null);
    setTwoFactorSuccess(null);
    setTwoFactorBackupCodes(null);
    try {
      setTwoFactorLoading(true);
      const res = await api<{ qrDataUrl: string; manualKey: string }>('/auth/2fa/setup', {
        method: 'POST'
      });
      setTwoFactorSetup({ qrDataUrl: res.qrDataUrl, manualKey: res.manualKey });
      setTwoFactorCode('');
    } catch (err: any) {
      setTwoFactorError(err.message || 'Failed to start two-factor setup.');
    } finally {
      setTwoFactorLoading(false);
    }
  };

  const handleEnableTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFactorError(null);
    setTwoFactorSuccess(null);

    const code = twoFactorCode.trim();
    if (code.length < 6) {
      setTwoFactorError('Enter the 6-digit code shown in your authenticator app.');
      return;
    }

    try {
      setTwoFactorLoading(true);
      const res = await api<{ success: boolean; backupCodes: string[]; user: any }>(
        '/auth/2fa/enable',
        {
          method: 'POST',
          body: { code }
        }
      );
      if (res.user) {
        applySession({ user: res.user });
      } else {
        await refreshUser().catch(() => {});
      }
      setTwoFactorSetup(null);
      setTwoFactorCode('');
      setTwoFactorBackupCodes(res.backupCodes || []);
      setTwoFactorSuccess(
        'Two-factor authentication is now enabled. Store your recovery codes in a safe place.'
      );
    } catch (err: any) {
      setTwoFactorError(err.message || 'Failed to verify authenticator code.');
    } finally {
      setTwoFactorLoading(false);
    }
  };

  const handleDisableTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFactorError(null);
    setTwoFactorSuccess(null);

    if (user?.hasPassword !== false && !twoFactorDisablePassword) {
      setTwoFactorError('Enter your current account password.');
      return;
    }
    if (twoFactorDisableCode.trim().length < 6) {
      setTwoFactorError('Enter an active 6-digit authenticator code or backup code.');
      return;
    }

    try {
      setTwoFactorLoading(true);
      const res = await api<{ csrfToken?: string; user?: any; message?: string }>(
        '/auth/2fa/disable',
        {
          method: 'POST',
          body: {
            ...(user?.hasPassword !== false ? { currentPassword: twoFactorDisablePassword } : {}),
            code: twoFactorDisableCode.trim()
          }
        }
      );
      if (res.csrfToken || res.user) {
        applySession({ user: res.user, csrfToken: res.csrfToken });
      } else {
        await refreshUser().catch(() => {});
      }
      setTwoFactorDisableOpen(false);
      setTwoFactorDisablePassword('');
      setTwoFactorDisableCode('');
      setTwoFactorBackupCodes(null);
      setTwoFactorSuccess(res.message || 'Two-factor authentication disabled.');
    } catch (err: any) {
      setTwoFactorError(err.message || 'Failed to disable two-factor authentication.');
    } finally {
      setTwoFactorLoading(false);
    }
  };

  const handleCopyValue = async (
    text: string,
    label: 'manual' | 'backup' | 'cli_token' | 'cli_cmd'
  ) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(label);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newKeyName.trim();
    if (!trimmed) {
      setApiKeysError('Enter a descriptive name for the CLI API key.');
      return;
    }

    try {
      setCreatingKey(true);
      setApiKeysError(null);
      const days = newKeyExpiryDays === 'never' ? undefined : Number(newKeyExpiryDays);
      const res = await api<{ apiKey: CliApiKeyItem; token: string }>('/auth/api-keys', {
        method: 'POST',
        body: {
          name: trimmed,
          ...(days && Number.isFinite(days) ? { expiresInDays: days } : {})
        }
      });
      setNewlyCreatedToken(res.token);
      setNewKeyName('');
      await loadApiKeys();
    } catch (err: any) {
      setApiKeysError(err?.message || 'Failed to generate CLI API key.');
    } finally {
      setCreatingKey(false);
    }
  };

  const handleRevokeApiKey = async () => {
    if (!keyToRevoke) return;
    try {
      setRevokingKey(true);
      setApiKeysError(null);
      await api(`/auth/api-keys/${keyToRevoke.id}`, { method: 'DELETE' });
      setKeyToRevoke(null);
      await loadApiKeys();
    } catch (err: any) {
      setApiKeysError(err?.message || 'Failed to revoke API key.');
      setKeyToRevoke(null);
    } finally {
      setRevokingKey(false);
    }
  };

  const handleCancelSubscription = async () => {
    try {
      setCancelingSub(true);
      const res = await api<{
        success: boolean;
        csrfToken?: string;
        user?: any;
        message?: string;
      }>('/billing/cancel-subscription', {
        method: 'POST',
        body: { immediate: false }
      });

      if (res.csrfToken || res.user) {
        applySession({ user: res.user, csrfToken: res.csrfToken });
      } else {
        await refreshUser().catch(() => {});
      }
      reloadPlan();
      triggerSync();
      setBillingNotice({
        type: 'success',
        message:
          res.message ||
          'Auto-renew disabled. Your paid workspace tier stays active until the current billing period ends.'
      });
    } catch (err: any) {
      setBillingNotice({
        type: 'error',
        message: err?.message || 'Unable to update subscription renewal settings.'
      });
    } finally {
      setCancelingSub(false);
      setCancelSubConfirmOpen(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText !== 'DELETE') return;
    try {
      setDeleting(true);
      await api('/auth/me', { method: 'DELETE' }).catch(() => {});
      logout();
    } catch {
      logout();
    }
  };

  return (
    <div className="space-y-8 max-w-4xl animate-in fade-in duration-200">
      {/* Title Bar */}
      <div className="pb-2 border-b border-[#DCD8CB]/70">
        <h1 className="text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-[#0D0D0C] font-sans">
          Account & Plan Settings
        </h1>
        <p className="text-xs sm:text-sm text-[#6B675C] mt-1 font-mono">
          Manage your personal profile, security credentials, subscription plan, and workspace quotas.
        </p>
      </div>

      {billingNotice && (
        <div
          className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 text-xs font-mono ${
            billingNotice.type === 'success'
              ? 'bg-[#E3EFE7] border-[#1F5A3A]/30 text-[#1F5A3A]'
              : billingNotice.type === 'warning'
              ? 'bg-[#FFF8E1] border-[#A66E00]/30 text-[#7A5200]'
              : 'bg-[#FDE7E2] border-[#D8341B]/30 text-[#D8341B]'
          }`}
        >
          <span className="font-semibold">{billingNotice.message}</span>
          <button
            type="button"
            onClick={() => setBillingNotice(null)}
            className="p-0.5 hover:opacity-75 cursor-pointer"
            aria-label="Dismiss billing notice"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 1. Profile Section */}
      <div className="bg-white border border-[#DCD8CB] rounded-xl p-6 shadow-xs space-y-5">
        <div className="flex items-center gap-2 border-b border-[#DCD8CB] pb-3">
          <User className="w-4 h-4 text-[#0D0D0C]" />
          <h2 className="font-mono font-bold text-sm uppercase tracking-wider text-[#0D0D0C]">
            Profile Information
          </h2>
        </div>

        <form onSubmit={handleSaveProfile} className="space-y-4">
          {profileError && (
            <div className="p-3 rounded-lg bg-[#FDE7E2] border border-[#D8341B]/30 flex items-center gap-2 text-xs font-mono text-[#D8341B]">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{profileError}</span>
            </div>
          )}

          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-[#0D0D0C] text-[#C8F031] font-mono font-extrabold text-xl flex items-center justify-center">
              {displayName.charAt(0).toUpperCase()}
            </div>
            <div>
              <span className="font-mono text-sm font-bold text-[#0D0D0C] block">
                {displayName}
              </span>
              <span className="font-mono text-xs text-[#6B675C]">
                {user?.email}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="block text-[11px] font-mono text-[#6B675C] uppercase mb-1">
                Full Name
              </label>
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono text-[#6B675C] uppercase mb-1">
                Email Address
              </label>
              <input
                type="email"
                disabled
                value={user?.email || ''}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-[#F3F1EA] text-[#6B675C] cursor-not-allowed"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[#DCD8CB]/50">
            {nameSuccess ? (
              <span className="text-xs font-mono font-bold text-[#1F5A3A] flex items-center gap-1.5 animate-in fade-in">
                <Check className="w-4 h-4" />
                Profile updated successfully
              </span>
            ) : (
              <span className="text-[11px] font-mono text-[#6B675C] truncate">
                Authentication powered by {siteConfig.name} OTP & JWT Engine
              </span>
            )}

            <Button type="submit" disabled={savingName} className="px-4 py-2 text-xs font-mono self-end sm:self-auto shrink-0 shadow-xs">
              {savingName ? 'Saving...' : 'Save Profile'}
            </Button>
          </div>
        </form>
      </div>

      {/* 2. Password & Session Security Section */}
      <div className="bg-white border border-[#DCD8CB] rounded-xl p-6 shadow-xs space-y-5">
        <div className="flex items-center justify-between gap-2 border-b border-[#DCD8CB] pb-3">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#0D0D0C]" />
            <h2 className="font-mono font-bold text-sm uppercase tracking-wider text-[#0D0D0C]">
              {user?.hasPassword === false ? 'Set Account Password' : 'Password & Session Security'}
            </h2>
          </div>
          <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-[#F3F1EA] text-[#6B675C]">
            Revokes old sessions
          </span>
        </div>

        <form onSubmit={handleChangePassword} className="space-y-4">
          {passwordError && (
            <div className="p-3 rounded-lg bg-[#FDE7E2] border border-[#D8341B]/30 flex items-center gap-2 text-xs font-mono text-[#D8341B]">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{passwordError}</span>
            </div>
          )}

          {passwordSuccess && (
            <div className="p-3 rounded-lg bg-[#E3EFE7] border border-[#1F5A3A]/30 flex items-center gap-2 text-xs font-mono text-[#1F5A3A] font-semibold">
              <Check className="w-4 h-4 shrink-0" />
              <span>{passwordSuccess}</span>
            </div>
          )}

          <div
            className={`grid grid-cols-1 ${
              user?.hasPassword === false ? 'sm:grid-cols-2' : 'sm:grid-cols-3'
            } gap-4`}
          >
            {user?.hasPassword !== false && (
              <div>
                <label className="block text-[11px] font-mono text-[#6B675C] uppercase mb-1">
                  Current Password
                </label>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-mono text-[#6B675C] uppercase mb-1">
                New Password
              </label>
              <input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min 8 characters"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono text-[#6B675C] uppercase mb-1">
                Confirm New Password
              </label>
              <input
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat new password"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[#DCD8CB]/50">
            <span className="text-[11px] font-mono text-[#6B675C]">
              Updating your password rotates your session version and signs out other active browsers.
            </span>

            <Button type="submit" disabled={savingPassword} className="px-4 py-2 text-xs font-mono self-end sm:self-auto shrink-0 shadow-xs">
              {savingPassword
                ? 'Updating...'
                : user?.hasPassword === false
                ? 'Set Password'
                : 'Update Password'}
            </Button>
          </div>
        </form>
      </div>

      {/* 2B. Two-Factor Authentication (Authenticator App) */}
      <div className="bg-white border border-[#DCD8CB] rounded-xl p-6 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCD8CB] pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0D0D0C]" />
            <h2 className="font-mono font-bold text-sm uppercase tracking-wider text-[#0D0D0C]">
              Two-Factor Authentication (TOTP)
            </h2>
          </div>
          <span
            className={`text-[10px] font-mono font-bold uppercase px-2.5 py-0.5 rounded-full border ${
              user?.twoFactorEnabled
                ? 'bg-[#E3EFE7] text-[#1F5A3A] border-[#1F5A3A]/30'
                : 'bg-[#FFF8E1] text-[#7A5200] border-[#A66E00]/30'
            }`}
          >
            {user?.twoFactorEnabled ? 'Enabled (Authenticator App)' : 'Disabled'}
          </span>
        </div>

        {twoFactorError && (
          <div className="p-3 rounded-lg bg-[#FDE7E2] border border-[#D8341B]/30 flex items-center gap-2 text-xs font-mono text-[#D8341B]">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{twoFactorError}</span>
          </div>
        )}

        {twoFactorSuccess && (
          <div className="p-3 rounded-lg bg-[#E3EFE7] border border-[#1F5A3A]/30 flex items-center gap-2 text-xs font-mono text-[#1F5A3A] font-semibold">
            <Check className="w-4 h-4 shrink-0" />
            <span>{twoFactorSuccess}</span>
          </div>
        )}

        {twoFactorBackupCodes && twoFactorBackupCodes.length > 0 && (
          <div className="p-4 rounded-xl bg-[#0D0D0C] text-[#F3F1EA] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-bold uppercase text-[#C8F031]">
                Save Single-Use Recovery Codes Now
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyValue(twoFactorBackupCodes.join('\n'), 'backup')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-[11px] font-mono font-bold cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedKey === 'backup' ? 'Copied' : 'Copy All'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTwoFactorBackupCodes(null)}
                  className="p-1 rounded hover:bg-white/10 cursor-pointer"
                  aria-label="Dismiss backup codes"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <p className="text-[11px] font-mono text-[#A8A59A] leading-relaxed">
              Keep these 8 recovery codes offline in a password manager. Each code works once if you lose your authenticator device and will not be shown again.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {twoFactorBackupCodes.map((code) => (
                <div
                  key={code}
                  className="px-2.5 py-1.5 rounded bg-white/10 border border-white/15 font-mono text-xs font-bold text-center tracking-wider text-[#C8F031]"
                >
                  {code}
                </div>
              ))}
            </div>
          </div>
        )}

        {!user?.twoFactorEnabled ? (
          !twoFactorSetup ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <p className="text-xs font-mono text-[#6B675C] leading-relaxed max-w-xl">
                Protect your account{user?.role === 'admin' ? ' and Super-Admin controls' : ''} with Google Authenticator, 1Password, or Authy TOTP verification on every password and OAuth login.
              </p>
              <Button
                type="button"
                onClick={handleStartTwoFactorSetup}
                disabled={twoFactorLoading}
                className="gap-2 px-4 py-2 text-xs font-mono shrink-0"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>{twoFactorLoading ? 'Initializing...' : 'Enable Authenticator 2FA'}</span>
              </Button>
            </div>
          ) : (
            <form onSubmit={handleEnableTwoFactor} className="space-y-4">
              <div className="flex flex-col sm:flex-row items-start gap-5 p-4 rounded-xl bg-[#F3F1EA]/70 border border-[#DCD8CB]">
                <img
                  src={twoFactorSetup.qrDataUrl}
                  alt="Scan this QR code in your authenticator app"
                  className="w-40 h-40 rounded-lg border border-[#DCD8CB] bg-white p-1.5 shrink-0"
                />
                <div className="space-y-3 min-w-0 flex-1">
                  <div>
                    <div className="text-xs font-mono font-bold text-[#0D0D0C]">
                      1. Scan QR Code in Authenticator App
                    </div>
                    <p className="text-[11px] font-mono text-[#6B675C] mt-0.5 leading-relaxed">
                      Open Google Authenticator, 1Password, or Authy and scan the QR image, or enter the manual Base32 setup key below.
                    </p>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[10px] font-mono uppercase text-[#6B675C] block">
                      Manual Setup Key
                    </span>
                    <div className="flex items-center gap-2">
                      <code className="px-2.5 py-1.5 rounded bg-white border border-[#DCD8CB] font-mono text-xs font-bold text-[#0D0D0C] break-all">
                        {twoFactorSetup.manualKey}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopyValue(twoFactorSetup.manualKey, 'manual')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-[11px] font-mono font-bold cursor-pointer shrink-0"
                      >
                        <Copy className="w-3 h-3" />
                        <span>{copiedKey === 'manual' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div className="flex-1 max-w-xs">
                  <label className="block text-[11px] font-mono text-[#6B675C] uppercase mb-1">
                    2. Enter 6-Digit Verification Code
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={12}
                    value={twoFactorCode}
                    onChange={(e) => setTwoFactorCode(e.target.value)}
                    placeholder="123456"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTwoFactorSetup(null);
                      setTwoFactorCode('');
                      setTwoFactorError(null);
                    }}
                    className="px-3.5 py-2 rounded-lg border border-[#DCD8CB] text-xs font-mono font-bold text-[#6B675C] hover:text-[#0D0D0C] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <Button
                    type="submit"
                    disabled={twoFactorLoading}
                    className="px-4 py-2 text-xs font-mono"
                  >
                    {twoFactorLoading ? 'Verifying...' : 'Verify & Activate 2FA'}
                  </Button>
                </div>
              </div>
            </form>
          )
        ) : !twoFactorDisableOpen ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-xs font-mono text-[#6B675C] leading-relaxed">
              Authenticator TOTP 2FA is guarding sign-ins to this account. Every login requires a fresh 6-digit code or single-use recovery code.
            </p>
            <button
              type="button"
              onClick={() => {
                setTwoFactorDisableOpen(true);
                setTwoFactorError(null);
                setTwoFactorSuccess(null);
              }}
              className="px-4 py-2 rounded-lg border border-[#D8341B]/50 bg-white text-[#D8341B] hover:bg-[#FDE7E2] text-xs font-mono font-bold transition-colors cursor-pointer shrink-0"
            >
              Disable 2FA
            </button>
          </div>
        ) : (
          <form onSubmit={handleDisableTwoFactor} className="space-y-4 p-4 rounded-xl bg-[#FDE7E2]/40 border border-[#D8341B]/25">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {user?.hasPassword !== false && (
                <div>
                  <label className="block text-[11px] font-mono text-[#6B675C] uppercase mb-1">
                    Current Password
                  </label>
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={twoFactorDisablePassword}
                    onChange={(e) => setTwoFactorDisablePassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
                  />
                </div>
              )}
              <div>
                <label className="block text-[11px] font-mono text-[#6B675C] uppercase mb-1">
                  Authenticator or Recovery Code
                </label>
                <input
                  type="text"
                  autoComplete="one-time-code"
                  value={twoFactorDisableCode}
                  onChange={(e) => setTwoFactorDisableCode(e.target.value.toUpperCase())}
                  placeholder="123456 or XXXX-XXXX"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setTwoFactorDisableOpen(false);
                  setTwoFactorDisablePassword('');
                  setTwoFactorDisableCode('');
                  setTwoFactorError(null);
                }}
                className="px-3.5 py-2 rounded-lg border border-[#DCD8CB] bg-white text-xs font-mono font-bold text-[#6B675C] hover:text-[#0D0D0C] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={twoFactorLoading}
                className="px-4 py-2 rounded-lg bg-[#D8341B] text-white text-xs font-mono font-bold hover:bg-[#b52813] disabled:opacity-50 cursor-pointer"
              >
                {twoFactorLoading ? 'Disabling...' : 'Confirm Disable 2FA'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* 3. Plan & Quotas Section */}
      <div className="bg-white border border-[#DCD8CB] rounded-xl p-6 shadow-xs space-y-5">
        <div className="flex items-center justify-between border-b border-[#DCD8CB] pb-3">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-[#0D0D0C]" />
            <h2 className="font-mono font-bold text-sm uppercase tracking-wider text-[#0D0D0C]">
              Subscription Plan & Usage
            </h2>
          </div>

          <span className="font-mono text-xs font-extrabold uppercase px-2.5 py-0.5 rounded-full bg-[#C8F031] text-[#0D0D0C] border border-[#0D0D0C]/20">
            {plan.toUpperCase()} TIER
          </span>
        </div>

        {/* Usage meters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Projects Meter */}
          <div className="p-4 rounded-xl border border-[#DCD8CB] bg-[#F3F1EA]/50 space-y-2">
            <div className="flex items-center justify-between font-mono text-xs">
              <span className="text-[#6B675C] flex items-center gap-1.5 font-bold">
                <Layers className="w-3.5 h-3.5 text-[#0D0D0C]" />
                Projects Capacity
              </span>
              <span className="font-extrabold text-[#0D0D0C]">
                {planData?.usage.projects ?? 0} / {planData?.limits.maxProjects ?? 1}
              </span>
            </div>
            <div className="w-full bg-[#DCD8CB] h-2 rounded-full overflow-hidden">
              <div
                className="bg-[#0D0D0C] h-full transition-all duration-300"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round(
                      ((planData?.usage.projects ?? 0) / (planData?.limits.maxProjects ?? 1)) * 100
                    )
                  )}%`
                }}
              />
            </div>
          </div>

          {/* Monitored Dependencies Meter */}
          <div className="p-4 rounded-xl border border-[#DCD8CB] bg-[#F3F1EA]/50 space-y-2">
            <div className="flex items-center justify-between font-mono text-xs">
              <span className="text-[#6B675C] flex items-center gap-1.5 font-bold">
                <Layers className="w-3.5 h-3.5 text-[#0D0D0C]" />
                Dependencies Monitored
              </span>
              <span className="font-extrabold text-[#0D0D0C]">
                {planData?.usage.dependencies ?? 0} / {planData?.limits.maxDependencies ?? 3}
              </span>
            </div>
            <div className="w-full bg-[#DCD8CB] h-2 rounded-full overflow-hidden">
              <div
                className="bg-[#C8F031] h-full transition-all duration-300"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round(
                      ((planData?.usage.dependencies ?? 0) / (planData?.limits.maxDependencies ?? 3)) * 100
                    )
                  )}%`
                }}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
          <div className="text-xs font-mono text-[#6B675C]">
            Scan Interval:{' '}
            <strong className="text-[#0D0D0C]">
              {formatScanInterval(planData?.limits.scanIntervalMinutes)}
            </strong>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {hasManageableRecurringSub && !subscription?.cancelAtPeriodEnd && (
              <button
                type="button"
                onClick={() => setCancelSubConfirmOpen(true)}
                className="px-3.5 py-2 rounded-lg border border-[#DCD8CB] bg-white hover:bg-[#FDE7E2] hover:border-[#D8341B]/40 text-xs font-mono font-bold text-[#6B675C] hover:text-[#D8341B] transition-colors cursor-pointer"
              >
                Cancel Auto-Renew
              </button>
            )}

            <Button onClick={() => setIsUpgradeModalOpen(true)} className="gap-2">
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {(planData?.plan || user?.plan || 'free').toLowerCase() === 'enterprise'
                  ? 'Manage Plan & Quotas'
                  : 'Upgrade Subscription'}
              </span>
            </Button>
          </div>
        </div>

        {/* Recurring Subscription Status Bar (when active via Stripe / Razorpay) */}
        {subscription && subscription.status !== 'none' && (
          <div className="p-4 rounded-xl border border-[#DCD8CB] bg-[#FAF9F5] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs font-mono">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold uppercase text-[#0D0D0C]">
                  {subscription.provider !== 'none'
                    ? `${String(subscription.provider).toUpperCase()} Subscription`
                    : 'Subscription Status'}
                </span>
                <span
                  className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${
                    subscription.status === 'active' || subscription.status === 'trialing'
                      ? 'bg-[#E3EFE7] text-[#1F5A3A] border-[#1F5A3A]/30'
                      : subscription.status === 'past_due'
                      ? 'bg-[#FFF8E1] text-[#A66E00] border-[#A66E00]/30'
                      : 'bg-[#F3F1EA] text-[#6B675C] border-[#DCD8CB]'
                  }`}
                >
                  {subscription.status}
                </span>
                {subscription.cancelAtPeriodEnd && (
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#FFF8E1] text-[#A66E00] border border-[#A66E00]/30">
                    Cancels at period end
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#6B675C]">
                {subscription.billingCycle ? `Cycle: ${subscription.billingCycle}` : 'Recurring plan'}
                {subscription.currentPeriodEnd
                  ? ` · Current period ends ${new Date(subscription.currentPeriodEnd).toLocaleDateString()}`
                  : ''}
              </p>
            </div>
            {subscription.cancelAtPeriodEnd && (
              <span className="text-[11px] text-[#6B675C] shrink-0">
                Reverts to Free tier after period end
              </span>
            )}
          </div>
        )}
      </div>

      {/* 3B. Scoped CLI & CI/CD API Keys */}
      <div className="bg-white border border-[#DCD8CB] rounded-xl p-6 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCD8CB] pb-3">
          <div className="flex items-center gap-2">
            <Key className="w-4 h-4 text-[#0D0D0C]" />
            <h2 className="font-mono font-bold text-sm uppercase tracking-wider text-[#0D0D0C]">
              Scoped CLI &amp; CI/CD API Keys
            </h2>
          </div>
          <span className="text-[10px] font-mono font-bold uppercase px-2.5 py-0.5 rounded-full bg-[#F3F1EA] text-[#1F5A3A] border border-[#DCD8CB]">
            SHA-256 Hashed · Scan &amp; Push Only
          </span>
        </div>

        <p className="text-xs font-mono text-[#6B675C] leading-relaxed">
          Generate <code className="text-[#0D0D0C] font-bold">ubk_...</code> keys to run{' '}
          <code className="text-[#0D0D0C]">npx @unbrekt/cli scan --stdio &quot;...&quot; --push</code> locally or inside CI/CD pipelines. For security, scoped API keys cannot modify billing, account passwords, or key settings.
        </p>

        {apiKeysError && (
          <div className="p-3 rounded-lg bg-[#FDE7E2] border border-[#D8341B]/30 flex items-center gap-2 text-xs font-mono text-[#D8341B]">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{apiKeysError}</span>
          </div>
        )}

        {newlyCreatedToken && (
          <div className="p-4 rounded-xl bg-[#0D0D0C] text-[#F3F1EA] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-bold uppercase text-[#C8F031] flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5" />
                <span>Save Your New CLI API Key Now</span>
              </span>
              <button
                type="button"
                onClick={() => setNewlyCreatedToken(null)}
                className="p-1 rounded hover:bg-white/10 cursor-pointer"
                aria-label="Dismiss API key banner"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-[11px] font-mono text-[#A8A59A]">
              Copy this token immediately — Unbrekt stores only its SHA-256 digest and will not display the plaintext key again.
            </p>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <code className="flex-1 px-3 py-2 rounded-lg bg-white/10 border border-white/15 font-mono text-xs text-[#C8F031] break-all">
                {newlyCreatedToken}
              </code>
              <button
                type="button"
                onClick={() => handleCopyValue(newlyCreatedToken, 'cli_token')}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#C8F031] text-[#0D0D0C] font-mono text-xs font-bold hover:bg-[#b8df24] cursor-pointer shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copiedKey === 'cli_token' ? 'Copied Key' : 'Copy Key'}</span>
              </button>
            </div>
            <div className="pt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-t border-white/10 text-[11px] font-mono">
              <code className="text-[#DCD8CB] truncate">
                {`npx @unbrekt/cli scan --stdio "npx -y @modelcontextprotocol/server-filesystem ." --push --api-key ${newlyCreatedToken}`}
              </code>
              <button
                type="button"
                onClick={() =>
                  handleCopyValue(
                    `npx @unbrekt/cli scan --stdio "npx -y @modelcontextprotocol/server-filesystem ." --push --api-key ${newlyCreatedToken}`,
                    'cli_cmd'
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-[#F3F1EA] cursor-pointer shrink-0 self-start sm:self-auto"
              >
                <Copy className="w-3 h-3" />
                <span>{copiedKey === 'cli_cmd' ? 'Copied' : 'Copy Command'}</span>
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleCreateApiKey} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-6">
            <label className="block text-[11px] font-mono text-[#6B675C] uppercase mb-1">
              Key Label
            </label>
            <input
              type="text"
              maxLength={64}
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              placeholder="e.g. GitHub Actions CI, Local Dev CLI"
              className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-mono text-[#6B675C] uppercase mb-1">
              Expiration
            </label>
            <select
              value={newKeyExpiryDays}
              onChange={(e) => setNewKeyExpiryDays(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
            >
              <option value="30">30 Days</option>
              <option value="90">90 Days</option>
              <option value="365">365 Days</option>
              <option value="never">No Expiry</option>
            </select>
          </div>
          <div className="sm:col-span-3">
            <Button
              type="submit"
              disabled={creatingKey}
              className="w-full py-2 px-3.5 text-xs font-mono gap-1.5"
            >
              {creatingKey ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              <span>{creatingKey ? 'Generating...' : 'Create Key'}</span>
            </Button>
          </div>
        </form>

        {/* Active API Keys List */}
        {apiKeysLoading ? (
          <div className="text-xs font-mono text-[#6B675C] py-3">Loading API keys...</div>
        ) : apiKeys.length === 0 ? (
          <div className="p-4 rounded-xl border border-dashed border-[#DCD8CB] bg-[#FAF9F5] text-xs font-mono text-[#6B675C] text-center">
            No active CLI API keys yet. Create one above to push local <code className="text-[#0D0D0C]">stdio</code> MCP scans from CLI or CI.
          </div>
        ) : (
          <div className="rounded-xl border border-[#DCD8CB] divide-y divide-[#DCD8CB] overflow-hidden">
            {apiKeys.map((k) => (
              <div
                key={k.id}
                className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[#FAF9F5]/60 hover:bg-[#F3F1EA]/50 transition-colors"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#0D0D0C] truncate">
                      {k.name}
                    </span>
                    <code className="text-[11px] font-mono px-2 py-0.5 rounded bg-white border border-[#DCD8CB] text-[#1F5A3A]">
                      {k.keyPrefix}••••
                    </code>
                  </div>
                  <div className="text-[11px] font-mono text-[#6B675C] flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span>Created {new Date(k.createdAt).toLocaleDateString()}</span>
                    <span>
                      Last used: {k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleDateString() : 'Never'}
                    </span>
                    <span>
                      {k.expiresAt
                        ? `Expires ${new Date(k.expiresAt).toLocaleDateString()}`
                        : 'No expiration'}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setKeyToRevoke(k)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCD8CB] bg-white hover:bg-[#FDE7E2] hover:border-[#D8341B]/40 text-xs font-mono font-bold text-[#6B675C] hover:text-[#D8341B] transition-colors cursor-pointer shrink-0 self-end sm:self-auto"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Revoke</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 4. Danger Zone */}
      <div className="bg-white border border-[#D8341B]/30 rounded-xl p-6 shadow-xs space-y-4">
        <div className="flex items-center gap-2 border-b border-[#D8341B]/20 pb-3">
          <AlertTriangle className="w-4 h-4 text-[#D8341B]" />
          <h2 className="font-mono font-bold text-sm uppercase tracking-wider text-[#D8341B]">
            Danger Zone
          </h2>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="font-mono text-xs font-bold text-[#0D0D0C] block">
              Delete Account & Workspaces
            </span>
            <p className="font-mono text-[11px] text-[#6B675C]">
              Permanently purges all monitored MCP dependencies, historical schema snapshots, and change records.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowDeleteModal(true)}
            className="px-4 py-2 rounded-lg border border-[#D8341B] bg-white text-[#D8341B] hover:bg-[#D8341B]/10 font-mono text-xs font-bold transition-colors cursor-pointer shrink-0"
          >
            Delete Account
          </button>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D0D0C]/60 backdrop-blur-xs">
          <div className="bg-white border border-[#DCD8CB] rounded-xl max-w-md w-full p-6 shadow-2xl space-y-4 animate-in fade-in">
            <h3 className="text-lg font-bold uppercase font-sans text-[#D8341B]">
              Confirm Account Deletion
            </h3>
            <p className="text-xs font-mono text-[#6B675C] leading-relaxed">
              This action cannot be undone. To confirm, type <strong>DELETE</strong> below:
            </p>
            <input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="DELETE"
              className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#D8341B]"
            />
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                className="px-3 py-2 rounded-lg border border-[#DCD8CB] text-xs font-mono text-[#6B675C] hover:text-[#0D0D0C]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteConfirmText !== 'DELETE' || deleting}
                onClick={handleDeleteAccount}
                className="px-4 py-2 rounded-lg bg-[#D8341B] text-white text-xs font-mono font-bold hover:bg-[#b52813] disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Permanently Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(keyToRevoke)}
        title="Revoke CLI API Key"
        message={`Revoke "${keyToRevoke?.name}" (${keyToRevoke?.keyPrefix}••••)? Any local or CI workflow pushing snapshots with this token will stop immediately.`}
        confirmLabel="Revoke Key"
        confirmVariant="danger"
        loading={revokingKey}
        onConfirm={handleRevokeApiKey}
        onCancel={() => setKeyToRevoke(null)}
      />

      <ConfirmDialog
        isOpen={cancelSubConfirmOpen}
        title="Cancel Subscription Auto-Renew"
        message={`Disable automatic renewal for your ${subscription?.provider?.toUpperCase() || ''} ${plan.toUpperCase()} subscription? You will keep all paid quotas until the end of the current billing period.`}
        confirmLabel="Disable Auto-Renew"
        confirmVariant="danger"
        loading={cancelingSub}
        onConfirm={handleCancelSubscription}
        onCancel={() => setCancelSubConfirmOpen(false)}
      />

      <UpgradeModal
        isOpen={isUpgradeModalOpen}
        onClose={() => {
          setIsUpgradeModalOpen(false);
          reloadPlan();
          refreshUser().catch(() => {});
          triggerSync();
        }}
      />
    </div>
  );
}
