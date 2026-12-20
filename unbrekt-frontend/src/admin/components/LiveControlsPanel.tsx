import React, { useState } from 'react';
import {
  Shield,
  Mail,
  CreditCard,
  Lock,
  Save,
  Send,
  Server,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  RotateCcw,
  ChevronDown,
  KeyRound
} from 'lucide-react';
import { api } from '../../shared/lib/api';
import { useToast } from '../../shared/ui/useToast';
import {
  evaluateClientGatePreview,
  type ConfigSourceState,
  type CredentialDraftInput,
  type EmailProviderMode,
  type PaymentProviderType,
  type SystemConfigData,
  type TrialEligibleTier
} from '../adminTypes';

type ResetScope = 'all' | 'turnstile' | 'payments' | 'trial' | 'email' | 'auth' | 'scanner';

function SourceBadge({ source }: { source?: ConfigSourceState }) {
  if (source === 'admin') {
    return (
      <span className="px-2 py-0.5 rounded bg-[#0D0D0C] text-[#C8F031] font-mono text-[10px] font-bold uppercase whitespace-nowrap shrink-0">
        Admin Override
      </span>
    );
  }
  if (source === 'fallback_env') {
    return (
      <span className="px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-900 font-mono text-[10px] font-bold uppercase whitespace-nowrap shrink-0">
        Fallback → .env
      </span>
    );
  }
  return (
    <span className="px-2 py-0.5 rounded bg-[#F3F1EA] border border-[#DCD8CB] text-[#6B675C] font-mono text-[10px] font-bold uppercase whitespace-nowrap shrink-0">
      From .env
    </span>
  );
}

export function EnvWarningBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-mono text-amber-900">
      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
      <div className="leading-relaxed">{message}</div>
    </div>
  );
}

const WarningBanner = EnvWarningBanner;

export function EnvReadyPill({
  label,
  ok,
  okText = 'Ready',
  failText = 'Missing'
}: {
  label: string;
  ok: boolean;
  okText?: string;
  failText?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono text-[10px] font-bold ${
        ok
          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
          : 'bg-amber-50 border-amber-200 text-amber-800'
      }`}
    >
      {ok ? (
        <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
      ) : (
        <XCircle className="w-3 h-3 text-amber-600 shrink-0" />
      )}
      <span>
        {label}: {ok ? okText : failText}
      </span>
    </span>
  );
}

interface OperationalSwitchProps {
  label: string;
  adminValue: boolean;
  envSummary: string;
  effective: boolean;
  warning: string | null;
  onChange: (next: boolean) => void;
}

function OperationalSwitch({
  label,
  adminValue,
  envSummary,
  effective,
  warning,
  onChange
}: OperationalSwitchProps) {
  return (
    <div className="space-y-2 p-3 rounded-lg bg-[#F3F1EA]/70 border border-[#DCD8CB]">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="font-mono text-xs font-bold text-[#0D0D0C] truncate">{label}</div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-[#6B675C]">
            <span>
              Live:{' '}
              <strong className={effective ? 'text-[#1F5A3A]' : 'text-[#D8341B]'}>
                {effective ? 'ON' : 'OFF'}
              </strong>
            </span>
            <span>·</span>
            <span>
              .env Default: <strong>{envSummary}</strong>
            </span>
          </div>
        </div>

        <div className="inline-flex rounded-md border border-[#DCD8CB] bg-white p-0.5 font-mono text-[10px] font-bold uppercase whitespace-nowrap shrink-0 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => onChange(true)}
            className={`px-3 py-1 rounded transition-colors cursor-pointer ${
              adminValue
                ? 'bg-[#0D0D0C] text-[#C8F031]'
                : 'text-[#6B675C] hover:text-[#0D0D0C]'
            }`}
          >
            ON
          </button>
          <button
            type="button"
            onClick={() => onChange(false)}
            className={`px-3 py-1 rounded transition-colors cursor-pointer ${
              !adminValue
                ? 'bg-[#0D0D0C] text-white'
                : 'text-[#6B675C] hover:text-[#0D0D0C]'
            }`}
          >
            OFF
          </button>
        </div>
      </div>

      <WarningBanner message={warning} />
    </div>
  );
}

interface LiveControlsPanelProps {
  sysForm: SystemConfigData;
  setSysForm: React.Dispatch<React.SetStateAction<SystemConfigData | null>>;
  savingConfig: boolean;
  onSave: (e: React.FormEvent) => void;
  onResetScope: (scope: ResetScope) => Promise<void>;
  defaultTestEmail: string;
}

export function LiveControlsPanel({
  sysForm,
  setSysForm,
  savingConfig,
  onSave,
  onResetScope,
  defaultTestEmail
}: LiveControlsPanelProps) {
  const toast = useToast();
  const [testEmailTo, setTestEmailTo] = useState(defaultTestEmail);
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const [showEmailCreds, setShowEmailCreds] = useState(false);
  const [showPaymentCreds, setShowPaymentCreds] = useState(false);
  const [showOAuthCreds, setShowOAuthCreds] = useState(false);

  const env = sysForm.envStatus;
  const creds = sysForm.credentials;
  const sources = sysForm.sources;
  const draft = sysForm.credentialDraft || {};
  const clearedSet = new Set(sysForm.clearKeysDraft || []);
  const preview = evaluateClientGatePreview(sysForm);

  const updateCredential = <K extends keyof CredentialDraftInput>(
    key: K,
    val: string
  ) => {
    setSysForm((prev) => {
      if (!prev) return prev;
      const nextCleared = (prev.clearKeysDraft || []).filter((item) => item !== key);
      return {
        ...prev,
        credentialDraft: {
          ...(prev.credentialDraft || {}),
          [key]: val
        },
        clearKeysDraft: nextCleared
      };
    });
  };

  const clearCredentialOverride = (key: keyof CredentialDraftInput) => {
    setSysForm((prev) => {
      if (!prev) return prev;
      const nextDraft = { ...(prev.credentialDraft || {}) };
      delete nextDraft[key];
      const nextCleared = Array.from(new Set([...(prev.clearKeysDraft || []), key]));
      return {
        ...prev,
        credentialDraft: nextDraft,
        clearKeysDraft: nextCleared
      };
    });
  };

  const getPlainValue = (key: keyof CredentialDraftInput, savedVal = '') => {
    if (clearedSet.has(key)) return '';
    if (draft[key] !== undefined) return draft[key]!;
    return savedVal;
  };

  const handleSendTestEmail = async () => {
    if (!testEmailTo.trim()) {
      toast.error('Enter a target email address first.');
      return;
    }
    try {
      setSendingTestEmail(true);
      const res = await api<{ success: boolean; message: string }>('/admin/test-email', {
        method: 'POST',
        body: { to: testEmailTo.trim() }
      });
      toast.success(res.message || 'Test email sent!');
    } catch (err: any) {
      toast.error(err.message || 'Test email delivery failed.');
    } finally {
      setSendingTestEmail(false);
    }
  };

  const anyOverrideActive = Boolean(
    sources &&
      Object.values(sources).some((s) => s === 'admin' || s === 'fallback_env')
  );

  return (
    <form onSubmit={onSave} className="space-y-6">
      {/* Top Action Bar */}
      <div className="bg-white rounded-xl border border-[#DCD8CB] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-2xs">
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="font-sans font-extrabold text-base text-[#0D0D0C] truncate">
            Live Controls &amp; Overrides (.env Default + Auto-Fallback)
          </h2>
          <p className="text-xs font-mono text-[#6B675C]">
            Defaults match server <code className="px-1 bg-[#F3F1EA] rounded">.env</code>. Saving edits here overrides <code className="px-1 bg-[#F3F1EA] rounded">.env</code>; if an override fails or has missing credentials, Unbrekt automatically falls back to <code className="px-1 bg-[#F3F1EA] rounded">.env</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {anyOverrideActive && (
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => void onResetScope('all')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-md border border-[#DCD8CB] bg-[#FAF9F5] hover:bg-[#F3F1EA] text-[#0D0D0C] font-mono text-xs font-bold uppercase cursor-pointer transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset All to .env</span>
            </button>
          )}
          <button
            type="submit"
            disabled={savingConfig}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-md bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{savingConfig ? 'Saving...' : 'Save Changes'}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* CARD 1: CLOUDFLARE TURNSTILE PROTECTION */}
        <div className="bg-white rounded-xl border border-[#DCD8CB] p-6 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between gap-3 border-b border-[#DCD8CB] pb-3">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-8 h-8 rounded-lg bg-[#0D0D0C] text-[#C8F031] flex items-center justify-center shrink-0">
                <Shield className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-sans font-extrabold text-sm text-[#0D0D0C] truncate">
                  Cloudflare Turnstile Protection
                </h3>
                <p className="text-[11px] font-mono text-[#6B675C]">
                  Bot check on Login · Signup OTP · Forgot Password · Contact
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <SourceBadge source={sources?.turnstile} />
              <span
                className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase whitespace-nowrap ${
                  preview.turnstileEffective
                    ? 'bg-[#C8F031] text-[#0D0D0C]'
                    : 'bg-[#F3F1EA] text-[#6B675C]'
                }`}
              >
                {preview.turnstileEffective ? 'Live ON' : 'Live OFF'}
              </span>
            </div>
          </div>

          <OperationalSwitch
            label="Turnstile Verification"
            adminValue={sysForm.turnstileAdminEnabled}
            envSummary={
              env
                ? `${env.turnstileEnvEnabled ? 'ON' : 'OFF'} (TURNSTILE_ENABLED=${env.turnstileEnvMode}${env.turnstileEnvReady ? ', .env Keys Ready' : ', No .env Keys'})`
                : 'unknown'
            }
            effective={preview.turnstileEffective}
            warning={preview.turnstileWarning}
            onChange={(next) => setSysForm({ ...sysForm, turnstileAdminEnabled: next })}
          />

          {/* Cloudflare Turnstile Keys Directly Editable in Admin Panel */}
          <div className="rounded-xl border border-[#DCD8CB] bg-[#FAF9F5] p-3.5 space-y-3 font-mono text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-[#0D0D0C] flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#1F5A3A]" />
                <span>Cloudflare Turnstile Keys (Optional .env Override)</span>
              </span>
              {sources?.turnstile !== 'env' && (
                <button
                  type="button"
                  disabled={savingConfig}
                  onClick={() => void onResetScope('turnstile')}
                  className="text-[10px] font-bold text-[#6B675C] hover:text-[#0D0D0C] underline cursor-pointer"
                >
                  Reset to .env
                </button>
              )}
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] text-[#6B675C]">
                Turnstile Site Key (Public)
              </label>
              <input
                type="text"
                value={getPlainValue('turnstileSiteKey', creds?.turnstileSiteKey || '')}
                onChange={(e) => updateCredential('turnstileSiteKey', e.target.value)}
                placeholder={
                  creds?.turnstileEffectiveSiteKey
                    ? `Active: ${creds.turnstileEffectiveSiteKey}`
                    : '0x4AAAAAAA... (from Cloudflare Dashboard -> Turnstile)'
                }
                className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-white text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <label className="text-[11px] text-[#6B675C]">Secret Key</label>
                  {creds?.hasTurnstileSecretOverride && !clearedSet.has('turnstileSecretKey') && (
                    <button
                      type="button"
                      onClick={() => clearCredentialOverride('turnstileSecretKey')}
                      className="text-[10px] text-[#D8341B] hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  value={draft.turnstileSecretKey ?? ''}
                  onChange={(e) => updateCredential('turnstileSecretKey', e.target.value)}
                  placeholder={
                    creds?.hasTurnstileSecretOverride && !clearedSet.has('turnstileSecretKey')
                      ? `Saved override (${creds.turnstileSecretPreview})`
                      : env?.turnstileEnvReady
                      ? 'Using .env secret key'
                      : '0x4AAAAAAA... secret key'
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-white text-xs"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <label className="text-[11px] text-[#6B675C]">Secondary Secret (Optional)</label>
                  {creds?.hasTurnstileSecondaryOverride &&
                    !clearedSet.has('turnstileSecondarySecretKey') && (
                      <button
                        type="button"
                        onClick={() => clearCredentialOverride('turnstileSecondarySecretKey')}
                        className="text-[10px] text-[#D8341B] hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                </div>
                <input
                  type="password"
                  value={draft.turnstileSecondarySecretKey ?? ''}
                  onChange={(e) =>
                    updateCredential('turnstileSecondarySecretKey', e.target.value)
                  }
                  placeholder={
                    creds?.hasTurnstileSecondaryOverride &&
                    !clearedSet.has('turnstileSecondarySecretKey')
                      ? 'Saved rotation secret'
                      : 'Optional backup secret'
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-white text-xs"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <EnvReadyPill
              label="Effective Keys"
              ok={Boolean(env?.turnstileEffectiveReady || draft.turnstileSiteKey)}
              okText="Configured"
              failText="Not Set"
            />
            <EnvReadyPill
              label=".env Backup"
              ok={Boolean(env?.turnstileEnvReady)}
              okText="Ready"
              failText="Not in .env"
            />
          </div>
        </div>

        {/* CARD 2: EMAIL DELIVERY OPERATIONS */}
        <div className="bg-white rounded-xl border border-[#DCD8CB] p-6 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between gap-3 border-b border-[#DCD8CB] pb-3">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-8 h-8 rounded-lg bg-[#0D0D0C] text-[#C8F031] flex items-center justify-center shrink-0">
                <Mail className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-sans font-extrabold text-sm text-[#0D0D0C] truncate">
                  Email Delivery Method
                </h3>
                <p className="text-[11px] font-mono text-[#6B675C]">
                  Auto-falls back to .env credentials if an override fails
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <SourceBadge source={sources?.email} />
              <span className="px-2 py-0.5 rounded bg-[#F3F1EA] border border-[#DCD8CB] font-mono text-[10px] font-bold uppercase whitespace-nowrap">
                {preview.emailEffective}
              </span>
            </div>
          </div>

          <div className="font-mono text-xs space-y-1.5">
            <label htmlFor="admin-email-provider-select" className="block text-[11px] text-[#6B675C]">
              Delivery Routing Method (.env default: {env?.emailProviderEnv || 'auto'})
            </label>
            <select
              id="admin-email-provider-select"
              value={sysForm.emailProvider}
              onChange={(e) =>
                setSysForm({
                  ...sysForm,
                  emailProvider: e.target.value as EmailProviderMode
                })
              }
              className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
            >
              <option value="auto">Resend Primary → SMTP Fallback</option>
              <option value="resend_only">Resend API Only</option>
              <option value="smtp_only">SMTP Relay Only</option>
              <option value="disabled">Disabled (Email OFF)</option>
            </select>
          </div>

          <WarningBanner message={preview.emailWarning} />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <EnvReadyPill
                label="Resend"
                ok={Boolean(env?.effectiveResendConfigured ?? env?.resendConfigured)}
                okText="Ready"
              />
              <EnvReadyPill
                label="SMTP"
                ok={Boolean(env?.effectiveSmtpConfigured ?? env?.smtpConfigured)}
                okText="Ready"
              />
            </div>

            {sources?.email !== 'env' && (
              <button
                type="button"
                disabled={savingConfig}
                onClick={() => void onResetScope('email')}
                className="font-mono text-[10px] font-bold text-[#6B675C] hover:text-[#0D0D0C] underline cursor-pointer"
              >
                Reset to .env
              </button>
            )}
          </div>

          {/* Collapsible Email Credential Overrides */}
          <div className="rounded-xl border border-[#DCD8CB] bg-[#FAF9F5] p-3 font-mono text-xs">
            <button
              type="button"
              onClick={() => setShowEmailCreds((v) => !v)}
              className="w-full flex items-center justify-between gap-2 text-[11px] font-bold text-[#0D0D0C] cursor-pointer"
            >
              <span>Override Email Keys / Sender (Optional)</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${showEmailCreds ? 'rotate-180' : ''}`}
              />
            </button>

            {showEmailCreds && (
              <div className="pt-3 mt-2.5 border-t border-[#DCD8CB] space-y-2.5">
                <div>
                  <label className="block text-[11px] text-[#6B675C] mb-1">Resend API Key</label>
                  <input
                    type="password"
                    value={draft.resendApiKey ?? ''}
                    onChange={(e) => updateCredential('resendApiKey', e.target.value)}
                    placeholder={
                      creds?.hasResendKeyOverride
                        ? `Saved override (${creds.resendKeyPreview})`
                        : env?.resendConfigured
                        ? 'Using .env RESEND_API_KEY'
                        : 're_...'
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-[#DCD8CB] bg-white text-xs"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-[#6B675C] mb-1">SMTP User</label>
                    <input
                      type="text"
                      value={getPlainValue('smtpUser', creds?.smtpUser || '')}
                      onChange={(e) => updateCredential('smtpUser', e.target.value)}
                      placeholder={env?.smtpConfigured ? 'Using .env SMTP_USER' : 'alerts@gmail.com'}
                      className="w-full px-3 py-1.5 rounded-lg border border-[#DCD8CB] bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#6B675C] mb-1">SMTP App Password</label>
                    <input
                      type="password"
                      value={draft.smtpPass ?? ''}
                      onChange={(e) => updateCredential('smtpPass', e.target.value)}
                      placeholder={
                        creds?.hasSmtpPassOverride
                          ? `Saved (${creds.smtpPassPreview})`
                          : env?.smtpConfigured
                          ? 'Using .env SMTP_PASS'
                          : 'App password'
                      }
                      className="w-full px-3 py-1.5 rounded-lg border border-[#DCD8CB] bg-white text-xs"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-[#6B675C] mb-1">Alerts From</label>
                    <input
                      type="text"
                      value={getPlainValue('emailFrom', creds?.emailFrom || '')}
                      onChange={(e) => updateCredential('emailFrom', e.target.value)}
                      placeholder={env?.emailFromEnv || 'Unbrekt <alerts@unbrekt.com>'}
                      className="w-full px-3 py-1.5 rounded-lg border border-[#DCD8CB] bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#6B675C] mb-1">Reply-To</label>
                    <input
                      type="text"
                      value={getPlainValue('emailReplyTo', creds?.emailReplyTo || '')}
                      onChange={(e) => updateCredential('emailReplyTo', e.target.value)}
                      placeholder={env?.emailReplyToEnv || 'support@unbrekt.com'}
                      className="w-full px-3 py-1.5 rounded-lg border border-[#DCD8CB] bg-white text-xs"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Send Test Email */}
          <div className="pt-2 border-t border-[#DCD8CB] space-y-1.5">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="email"
                value={testEmailTo}
                onChange={(e) => setTestEmailTo(e.target.value)}
                placeholder="recipient@domain.com"
                className="flex-1 px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA] text-xs font-mono"
              />
              <button
                type="button"
                disabled={sendingTestEmail}
                onClick={handleSendTestEmail}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0D0D0C] text-[#C8F031] hover:bg-[#262522] font-mono text-xs font-bold uppercase cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sendingTestEmail ? 'Sending...' : 'Send Test Email'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* CARD 3: PAYMENT GATEWAY OPERATIONS */}
        <div className="bg-white rounded-xl border border-[#DCD8CB] p-6 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between gap-3 border-b border-[#DCD8CB] pb-3">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-8 h-8 rounded-lg bg-[#0D0D0C] text-[#C8F031] flex items-center justify-center shrink-0">
                <CreditCard className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-sans font-extrabold text-sm text-[#0D0D0C] truncate">
                  Payment Checkout &amp; Method
                </h3>
                <p className="text-[11px] font-mono text-[#6B675C]">
                  Toggle checkout, switch gateway, or override gateway keys
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <SourceBadge source={sources?.payments} />
              <span
                className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase whitespace-nowrap ${
                  preview.paymentsEffective
                    ? 'bg-[#C8F031] text-[#0D0D0C]'
                    : 'bg-[#F3F1EA] text-[#6B675C]'
                }`}
              >
                {preview.paymentsEffective ? 'Live ON' : 'Live OFF'}
              </span>
            </div>
          </div>

          <OperationalSwitch
            label="Online Checkout Availability"
            adminValue={sysForm.paymentsAdminEnabled}
            envSummary={
              env
                ? `${env.paymentsEnvEnabled ? 'ON' : 'OFF'} (${env.paymentProviderEnv.toUpperCase()})`
                : 'unknown'
            }
            effective={preview.paymentsEffective}
            warning={preview.paymentsWarning}
            onChange={(next) => setSysForm({ ...sysForm, paymentsAdminEnabled: next })}
          />

          <div className="font-mono text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="admin-payment-method-select" className="text-[11px] text-[#6B675C]">
                Active Payment Method (.env default: {env?.paymentProviderEnv || 'upi_qr'})
              </label>
              {sources?.payments !== 'env' && (
                <button
                  type="button"
                  disabled={savingConfig}
                  onClick={() => void onResetScope('payments')}
                  className="text-[10px] font-bold text-[#6B675C] hover:text-[#0D0D0C] underline cursor-pointer"
                >
                  Reset to .env
                </button>
              )}
            </div>
            <select
              id="admin-payment-method-select"
              value={sysForm.paymentProvider}
              onChange={(e) =>
                setSysForm({
                  ...sysForm,
                  paymentProvider: e.target.value as PaymentProviderType
                })
              }
              className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
            >
              <option value="razorpay">Razorpay (Cards, UPI, NetBanking)</option>
              <option value="stripe">Stripe Checkout</option>
              <option value="upi_qr">Direct UPI QR + UTR Verification</option>
              <option value="manual">Manual Invoice Only</option>
            </select>
          </div>

          {/* Collapsible Payment Credentials Override */}
          <div className="rounded-xl border border-[#DCD8CB] bg-[#FAF9F5] p-3 font-mono text-xs">
            <button
              type="button"
              onClick={() => setShowPaymentCreds((v) => !v)}
              className="w-full flex items-center justify-between gap-2 text-[11px] font-bold text-[#0D0D0C] cursor-pointer"
            >
              <span>Gateway Credentials ({sysForm.paymentProvider.toUpperCase()} / All)</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${showPaymentCreds ? 'rotate-180' : ''}`}
              />
            </button>

            {showPaymentCreds && (
              <div className="pt-3 mt-2.5 border-t border-[#DCD8CB] space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-[#6B675C] mb-1">UPI VPA</label>
                    <input
                      type="text"
                      value={getPlainValue('upiVpa', creds?.upiVpa || '')}
                      onChange={(e) => updateCredential('upiVpa', e.target.value)}
                      placeholder={env?.providersConfigured?.upi_qr ? 'Using .env UPI_VPA' : 'merchant@upi'}
                      className="w-full px-3 py-1.5 rounded-lg border border-[#DCD8CB] bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#6B675C] mb-1">UPI Payee Name</label>
                    <input
                      type="text"
                      value={getPlainValue('upiPayeeName', creds?.upiPayeeName || '')}
                      onChange={(e) => updateCredential('upiPayeeName', e.target.value)}
                      placeholder="Unbrekt"
                      className="w-full px-3 py-1.5 rounded-lg border border-[#DCD8CB] bg-white text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] text-[#6B675C] mb-1">Razorpay Key ID</label>
                    <input
                      type="text"
                      value={getPlainValue('razorpayKeyId', creds?.razorpayKeyId || '')}
                      onChange={(e) => updateCredential('razorpayKeyId', e.target.value)}
                      placeholder={env?.razorpayKeyIdPreview || 'rzp_live_...'}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#DCD8CB] bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#6B675C] mb-1">Razorpay Secret</label>
                    <input
                      type="password"
                      value={draft.razorpayKeySecret ?? ''}
                      onChange={(e) => updateCredential('razorpayKeySecret', e.target.value)}
                      placeholder={
                        creds?.hasRazorpaySecretOverride
                          ? creds.razorpaySecretPreview
                          : 'Secret override'
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#DCD8CB] bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#6B675C] mb-1">Razorpay Webhook</label>
                    <input
                      type="password"
                      value={draft.razorpayWebhookSecret ?? ''}
                      onChange={(e) => updateCredential('razorpayWebhookSecret', e.target.value)}
                      placeholder={
                        creds?.hasRazorpayWebhookOverride
                          ? creds.razorpayWebhookPreview
                          : 'Webhook secret'
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#DCD8CB] bg-white text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] text-[#6B675C] mb-1">Stripe Publishable</label>
                    <input
                      type="text"
                      value={getPlainValue('stripePublishableKey', creds?.stripePublishableKey || '')}
                      onChange={(e) => updateCredential('stripePublishableKey', e.target.value)}
                      placeholder="pk_live_..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#DCD8CB] bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#6B675C] mb-1">Stripe Secret</label>
                    <input
                      type="password"
                      value={draft.stripeSecretKey ?? ''}
                      onChange={(e) => updateCredential('stripeSecretKey', e.target.value)}
                      placeholder={
                        creds?.hasStripeSecretOverride
                          ? creds.stripeSecretPreview
                          : 'sk_live_...'
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#DCD8CB] bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#6B675C] mb-1">Stripe Webhook</label>
                    <input
                      type="password"
                      value={draft.stripeWebhookSecret ?? ''}
                      onChange={(e) => updateCredential('stripeWebhookSecret', e.target.value)}
                      placeholder={
                        creds?.hasStripeWebhookOverride
                          ? creds.stripeWebhookPreview
                          : 'whsec_...'
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#DCD8CB] bg-white text-xs"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Free Trial + Auto-Pay Controls */}
          <div className="pt-2 border-t border-[#DCD8CB] space-y-3">
            <OperationalSwitch
              label="Free Trial + Auto-Pay Subscriptions"
              adminValue={sysForm.trialAdminEnabled ?? true}
              envSummary={env ? `${env.trialEnvEnabled ? 'ON' : 'OFF'}` : 'unknown'}
              effective={preview.trialEffective}
              warning={preview.trialWarning}
              onChange={(next) => setSysForm({ ...sysForm, trialAdminEnabled: next })}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono text-xs">
              <div>
                <label htmlFor="admin-trial-days-input" className="block text-[11px] text-[#6B675C] mb-1">
                  Trial Window (Days, 1–30)
                </label>
                <input
                  id="admin-trial-days-input"
                  type="number"
                  min={1}
                  max={30}
                  value={sysForm.trialDays ?? 7}
                  onChange={(e) => {
                    const parsed = Number.parseInt(e.target.value, 10);
                    setSysForm({
                      ...sysForm,
                      trialDays: Number.isFinite(parsed) ? Math.min(30, Math.max(1, parsed)) : 7
                    });
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
                />
              </div>

              <div>
                <div className="block text-[11px] text-[#6B675C] mb-1">Trial-Eligible Tiers</div>
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {(['developer', 'team', 'pro'] as TrialEligibleTier[]).map((tierId) => {
                    const currentPlans = sysForm.trialEligiblePlans || ['developer', 'team', 'pro'];
                    const selected = currentPlans.includes(tierId);
                    return (
                      <button
                        key={tierId}
                        type="button"
                        onClick={() => {
                          const next = selected
                            ? currentPlans.filter((p) => p !== tierId)
                            : [...currentPlans, tierId];
                          setSysForm({ ...sysForm, trialEligiblePlans: next });
                        }}
                        className={`px-2.5 py-1.5 rounded-md border text-[11px] font-bold uppercase transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#0D0D0C] border-[#0D0D0C] text-[#C8F031]'
                            : 'bg-[#F3F1EA] border-[#DCD8CB] text-[#6B675C] hover:text-[#0D0D0C]'
                        }`}
                      >
                        {tierId}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <EnvReadyPill
              label="Razorpay"
              ok={Boolean(env?.effectiveProvidersConfigured?.razorpay ?? env?.providersConfigured?.razorpay)}
            />
            <EnvReadyPill
              label="Stripe"
              ok={Boolean(env?.effectiveProvidersConfigured?.stripe ?? env?.providersConfigured?.stripe)}
            />
            <EnvReadyPill
              label="UPI VPA"
              ok={Boolean(env?.effectiveProvidersConfigured?.upi_qr ?? env?.providersConfigured?.upi_qr)}
            />
          </div>
        </div>

        {/* CARD 4: AUTH ACCESS, SESSIONS & MAINTENANCE */}
        <div className="bg-white rounded-xl border border-[#DCD8CB] p-6 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between gap-3 border-b border-[#DCD8CB] pb-3">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-8 h-8 rounded-lg bg-[#0D0D0C] text-[#C8F031] flex items-center justify-center shrink-0">
                <Lock className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-sans font-extrabold text-sm text-[#0D0D0C] truncate">
                  Auth Access, Sessions &amp; Maintenance
                </h3>
                <p className="text-[11px] font-mono text-[#6B675C]">
                  Signups, OAuth Sign-In, Token Expiry &amp; Maintenance
                </p>
              </div>
            </div>
            {(sources?.publicSignup === 'admin' ||
              sources?.googleAuth === 'admin' ||
              sources?.githubAuth === 'admin') && (
              <button
                type="button"
                disabled={savingConfig}
                onClick={() => void onResetScope('auth')}
                className="font-mono text-[10px] font-bold text-[#6B675C] hover:text-[#0D0D0C] underline cursor-pointer shrink-0"
              >
                Reset to .env
              </button>
            )}
          </div>

          <div className="space-y-2.5">
            <OperationalSwitch
              label="Public Account Signups"
              adminValue={sysForm.enablePublicSignupAdmin}
              envSummary={env?.publicSignupEnvEnabled ? 'ON' : 'OFF'}
              effective={preview.publicSignupEffective}
              warning={preview.publicSignupWarning}
              onChange={(next) => setSysForm({ ...sysForm, enablePublicSignupAdmin: next })}
            />
            <OperationalSwitch
              label="Google OAuth Sign-In"
              adminValue={sysForm.enableGoogleAuthAdmin}
              envSummary={env?.googleEnvReady ? 'ON (Keys Ready)' : 'OFF / Missing'}
              effective={preview.googleAuthEffective}
              warning={preview.googleAuthWarning}
              onChange={(next) => setSysForm({ ...sysForm, enableGoogleAuthAdmin: next })}
            />
            <OperationalSwitch
              label="GitHub OAuth Sign-In"
              adminValue={sysForm.enableGithubAuthAdmin}
              envSummary={env?.githubEnvReady ? 'ON (Keys Ready)' : 'OFF / Missing'}
              effective={preview.githubAuthEffective}
              warning={preview.githubAuthWarning}
              onChange={(next) => setSysForm({ ...sysForm, enableGithubAuthAdmin: next })}
            />
          </div>

          {/* Collapsible OAuth Credentials Override */}
          <div className="rounded-xl border border-[#DCD8CB] bg-[#FAF9F5] p-3 font-mono text-xs">
            <button
              type="button"
              onClick={() => setShowOAuthCreds((v) => !v)}
              className="w-full flex items-center justify-between gap-2 text-[11px] font-bold text-[#0D0D0C] cursor-pointer"
            >
              <span>Override Google / GitHub OAuth &amp; Support Info</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${showOAuthCreds ? 'rotate-180' : ''}`}
              />
            </button>

            {showOAuthCreds && (
              <div className="pt-3 mt-2.5 border-t border-[#DCD8CB] space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-[#6B675C] mb-1">Google Client ID</label>
                    <input
                      type="text"
                      value={getPlainValue('googleClientId', creds?.googleClientId || '')}
                      onChange={(e) => updateCredential('googleClientId', e.target.value)}
                      placeholder="Using .env if blank"
                      className="w-full px-3 py-1.5 rounded-lg border border-[#DCD8CB] bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#6B675C] mb-1">Google Client Secret</label>
                    <input
                      type="password"
                      value={draft.googleClientSecret ?? ''}
                      onChange={(e) => updateCredential('googleClientSecret', e.target.value)}
                      placeholder={
                        creds?.hasGoogleSecretOverride ? 'Saved override' : 'Using .env if blank'
                      }
                      className="w-full px-3 py-1.5 rounded-lg border border-[#DCD8CB] bg-white text-xs"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-[#6B675C] mb-1">GitHub Client ID</label>
                    <input
                      type="text"
                      value={getPlainValue('githubClientId', creds?.githubClientId || '')}
                      onChange={(e) => updateCredential('githubClientId', e.target.value)}
                      placeholder="Using .env if blank"
                      className="w-full px-3 py-1.5 rounded-lg border border-[#DCD8CB] bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#6B675C] mb-1">GitHub Client Secret</label>
                    <input
                      type="password"
                      value={draft.githubClientSecret ?? ''}
                      onChange={(e) => updateCredential('githubClientSecret', e.target.value)}
                      placeholder={
                        creds?.hasGithubSecretOverride ? 'Saved override' : 'Using .env if blank'
                      }
                      className="w-full px-3 py-1.5 rounded-lg border border-[#DCD8CB] bg-white text-xs"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono text-xs pt-1">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] text-[#6B675C]">User Auth Token Expiry</label>
                <span className="text-[10px] font-bold text-[#1F5A3A]">
                  Live: {sysForm.jwtExpiresInEffective}
                </span>
              </div>
              <select
                value={sysForm.jwtExpiresIn}
                onChange={(e) => setSysForm({ ...sysForm, jwtExpiresIn: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
              >
                <option value="">Server .env default ({env?.jwtExpiresInEnv || '7d'})</option>
                <option value="1h">1 Hour (1h)</option>
                <option value="12h">12 Hours (12h)</option>
                <option value="1d">1 Day / 24h (1d)</option>
                <option value="3d">3 Days (3d)</option>
                <option value="7d">7 Days (7d)</option>
                <option value="14d">14 Days (14d)</option>
                <option value="30d">30 Days (30d)</option>
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] text-[#6B675C]">Admin Auth Token Expiry</label>
                <span className="text-[10px] font-bold text-[#1F5A3A]">
                  Live: {sysForm.adminJwtExpiresInEffective}
                </span>
              </div>
              <select
                value={sysForm.adminJwtExpiresIn}
                onChange={(e) => setSysForm({ ...sysForm, adminJwtExpiresIn: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
              >
                <option value="">Server .env default ({env?.adminJwtExpiresInEnv || '1d'})</option>
                <option value="1h">1 Hour (1h)</option>
                <option value="6h">6 Hours (6h)</option>
                <option value="12h">12 Hours (12h)</option>
                <option value="1d">1 Day / 24h (1d)</option>
                <option value="3d">3 Days (3d)</option>
                <option value="7d">7 Days (7d)</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5 font-mono text-xs pt-1 border-t border-[#DCD8CB]">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] text-[#6B675C]">Maintenance Banner Message</label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sysForm.maintenanceMode}
                  onChange={(e) => setSysForm({ ...sysForm, maintenanceMode: e.target.checked })}
                  className="w-3.5 h-3.5 accent-[#D8341B]"
                />
                <span className="text-[10px] font-bold uppercase text-[#D8341B]">
                  Maintenance Mode
                </span>
              </label>
            </div>
            <input
              type="text"
              value={sysForm.maintenanceMessage}
              onChange={(e) => setSysForm({ ...sysForm, maintenanceMessage: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
            />
          </div>
        </div>
      </div>

      {/* Server Infrastructure Status */}
      {sysForm.bootstrapStatus && (
        <div className="bg-white rounded-xl border border-[#DCD8CB] p-5 space-y-3 shadow-2xs">
          <div className="flex items-center gap-2 min-w-0">
            <Server className="w-4 h-4 text-[#1F5A3A] shrink-0" />
            <h3 className="font-sans font-extrabold text-sm text-[#0D0D0C] truncate">
              Server .env Infrastructure
            </h3>
          </div>
          <div className="flex flex-wrap gap-2 font-mono text-[11px]">
            <span className="px-2.5 py-1 rounded bg-[#F3F1EA] border border-[#DCD8CB]">
              ENV: <strong>{sysForm.bootstrapStatus.nodeEnv}</strong>
            </span>
            <span className="px-2.5 py-1 rounded bg-[#F3F1EA] border border-[#DCD8CB] break-all">
              APP_URL: <strong>{sysForm.bootstrapStatus.appUrl}</strong>
            </span>
            <span className="px-2.5 py-1 rounded bg-[#F3F1EA] border border-[#DCD8CB] break-all">
              API_URL: <strong>{sysForm.bootstrapStatus.apiUrl}</strong>
            </span>
            <span className="px-2.5 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800">
              JWT_SECRET: {sysForm.bootstrapStatus.jwtConfigured ? 'Configured' : 'Missing'}
            </span>
            <span className="px-2.5 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800">
              ENCRYPTION_KEY: {sysForm.bootstrapStatus.encryptionConfigured ? 'Configured' : 'Missing'}
            </span>
          </div>
        </div>
      )}

      {/* Bottom Save Button */}
      <div className="flex justify-end">
        <button
          type="submit"
          disabled={savingConfig}
          className="inline-flex items-center gap-2 px-6 py-2.5 rounded-md bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors whitespace-nowrap"
        >
          <Save className="w-4 h-4 shrink-0" />
          <span>{savingConfig ? 'Saving...' : 'Save Changes'}</span>
        </button>
      </div>
    </form>
  );
}
