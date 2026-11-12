import React, { useState } from 'react';
import {
  Shield,
  Mail,
  CreditCard,
  Lock,
  Eye,
  EyeOff,
  Save,
  Send,
  RotateCcw,
  Server
} from 'lucide-react';
import { api } from '../../shared/lib/api';
import { useToast } from '../../shared/ui/useToast';
import { siteConfig } from '../../config/site';

const supportEmailDomain = siteConfig.supportEmail.includes('@')
  ? siteConfig.supportEmail.split('@')[1]
  : 'unbrekt.com';

export type SecretFieldName =
  | 'resendApiKey'
  | 'smtpPass'
  | 'turnstileSecretKey'
  | 'turnstileSecondarySecretKey'
  | 'razorpayKeySecret'
  | 'razorpayWebhookSecret'
  | 'stripeSecretKey'
  | 'stripeWebhookSecret'
  | 'googleClientSecret'
  | 'githubClientSecret';

export interface SecretStatusSummary {
  configured: boolean;
  source: 'admin' | 'env' | 'none';
  mask: string | null;
}

export type TriStateMode = 'inherit' | 'on' | 'off';
export type EmailProviderMode = 'auto' | 'resend_only' | 'smtp_only' | 'disabled';

export interface AdminDynamicPlanTier {
  id: 'free' | 'developer' | 'team' | 'pro' | 'enterprise';
  name: string;
  maxProjects: number;
  maxDependencies: number;
  scanIntervalMinutes: number;
  limitsText: string;
  features: string[];
  isPick: boolean;
  monthlyDiscountPercent?: number;
  annualDiscountPercent?: number;
  pricing: {
    inr: { monthly: number; annual: number };
    usd: { monthly: number; annual: number };
  };
}

export interface SystemConfigData {
  paymentsEnabled: boolean;
  paymentProvider: 'upi_qr' | 'razorpay' | 'stripe' | 'manual';
  upiVpa: string;
  upiPayeeName: string;
  razorpayKeyId: string;
  stripePublishableKey: string;

  turnstileMode: TriStateMode;
  turnstileEnabledEffective: boolean;
  turnstileSiteKey: string;

  emailProviderMode: 'inherit' | EmailProviderMode;
  emailProviderEffective: EmailProviderMode;
  emailFrom: string;
  emailNoreplyFrom: string;
  emailSupportFrom: string;
  emailReplyTo: string;
  smtpUser: string;

  enablePublicSignupMode: TriStateMode;
  enablePublicSignupEffective: boolean;
  enableGoogleAuthMode: TriStateMode;
  enableGoogleAuthEffective: boolean;
  enableGithubAuthMode: TriStateMode;
  enableGithubAuthEffective: boolean;
  googleClientId: string;
  githubClientId: string;
  supportEmail: string;
  appTagline: string;
  jwtExpiresIn: string;
  jwtExpiresInEffective: string;
  adminJwtExpiresIn: string;
  adminJwtExpiresInEffective: string;

  scanEnabled: boolean;
  scanTimeoutMs: number;
  maxConcurrentScans: number;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  plans: AdminDynamicPlanTier[];

  secrets?: Record<SecretFieldName, SecretStatusSummary>;
  envFallbackHints?: {
    turnstileEnabledEnv: string;
    turnstileSiteKeySet: boolean;
    emailProviderEnv: EmailProviderMode;
    emailFrom: string;
    emailNoreplyFrom: string;
    emailSupportFrom: string;
    emailReplyTo: string;
    smtpUser: string;
    razorpayKeyId: string;
    stripePublishableKey: string;
    enablePublicSignupEnv: boolean;
    enableGoogleAuthEnv: boolean;
    enableGithubAuthEnv: boolean;
    googleClientIdSet: boolean;
    githubClientIdSet: boolean;
    supportEmail: string;
    appTagline: string;
    jwtExpiresInEnv: string;
    adminJwtExpiresInEnv: string;
  };
  bootstrapStatus?: {
    nodeEnv: string;
    appUrl: string;
    apiUrl: string;
    jwtConfigured: boolean;
    encryptionConfigured: boolean;
    superAdminCount: number;
  };
  updatedBy?: string;
}

interface TriStateSwitchProps {
  label: string;
  value: TriStateMode;
  envLabel: string;
  effective: boolean;
  onChange: (next: TriStateMode) => void;
}

function TriStateSwitch({ label, value, envLabel, effective, onChange }: TriStateSwitchProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-lg bg-[#F3F1EA]/70 border border-[#DCD8CB]">
      <div className="min-w-0 flex-1">
        <div className="font-mono text-xs font-bold text-[#0D0D0C] truncate">{label}</div>
        <div className="font-mono text-[10px] text-[#6B675C]">
          Live: <strong className={effective ? 'text-[#1F5A3A]' : 'text-[#D8341B]'}>{effective ? 'ON' : 'OFF'}</strong> · .env default: {envLabel}
        </div>
      </div>
      <div className="inline-flex rounded-md border border-[#DCD8CB] bg-white p-0.5 font-mono text-[10px] font-bold uppercase whitespace-nowrap shrink-0 self-start sm:self-auto">
        {(['inherit', 'on', 'off'] as TriStateMode[]).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => onChange(option)}
            className={`px-2.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap ${
              value === option
                ? 'bg-[#0D0D0C] text-[#C8F031]'
                : 'text-[#6B675C] hover:text-[#0D0D0C]'
            }`}
          >
            {option === 'inherit' ? 'Auto (.env)' : option === 'on' ? 'ON' : 'OFF'}
          </button>
        ))}
      </div>
    </div>
  );
}

interface SecretInputRowProps {
  label: string;
  field: SecretFieldName;
  summary?: SecretStatusSummary;
  draftValue: string;
  markedForClear: boolean;
  placeholder?: string;
  onDraftChange: (val: string) => void;
  onToggleClear: () => void;
}

function SecretInputRow({
  label,
  summary,
  draftValue,
  markedForClear,
  placeholder,
  onDraftChange,
  onToggleClear
}: SecretInputRowProps) {
  const [reveal, setReveal] = useState(false);

  const badge = markedForClear ? (
    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
      Clearing override on save
    </span>
  ) : summary?.source === 'admin' ? (
    <span className="px-1.5 py-0.5 rounded bg-[#C8F031] text-[#0D0D0C] text-[10px] font-bold">
      Admin Encrypted ({summary.mask})
    </span>
  ) : summary?.source === 'env' ? (
    <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
      From .env ({summary.mask})
    </span>
  ) : (
    <span className="px-1.5 py-0.5 rounded bg-[#F3F1EA] text-[#6B675C] text-[10px] font-bold">
      Not configured
    </span>
  );

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <label className="text-[11px] font-mono text-[#6B675C]">{label}</label>
        <div className="flex items-center gap-1.5">
          {badge}
          {summary?.source === 'admin' && (
            <button
              type="button"
              onClick={onToggleClear}
              className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-[#D8341B] hover:underline cursor-pointer"
              title="Clear Admin override and revert to .env fallback"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              <span>{markedForClear ? 'Undo' : 'Revert .env'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="relative flex items-center">
        <input
          type={reveal ? 'text' : 'password'}
          autoComplete="new-password"
          value={draftValue}
          disabled={markedForClear}
          onChange={(e) => onDraftChange(e.target.value)}
          placeholder={
            markedForClear
              ? 'Will clear Admin DB key on save...'
              : placeholder || 'Leave blank to keep existing key'
          }
          className="w-full px-3 py-2 pr-9 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA] text-xs font-mono text-[#0D0D0C] focus:outline-none focus:border-[#0D0D0C] disabled:opacity-50"
        />
        <button
          type="button"
          onClick={() => setReveal((r) => !r)}
          className="absolute right-2.5 text-[#6B675C] hover:text-[#0D0D0C] cursor-pointer"
          title={reveal ? 'Hide' : 'Show'}
        >
          {reveal ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );
}

interface LiveControlsPanelProps {
  sysForm: SystemConfigData;
  setSysForm: React.Dispatch<React.SetStateAction<SystemConfigData | null>>;
  secretDrafts: Partial<Record<SecretFieldName, string>>;
  setSecretDrafts: React.Dispatch<React.SetStateAction<Partial<Record<SecretFieldName, string>>>>;
  clearSecrets: SecretFieldName[];
  setClearSecrets: React.Dispatch<React.SetStateAction<SecretFieldName[]>>;
  savingConfig: boolean;
  onSave: (e: React.FormEvent) => void;
  defaultTestEmail: string;
}

export function LiveControlsPanel({
  sysForm,
  setSysForm,
  secretDrafts,
  setSecretDrafts,
  clearSecrets,
  setClearSecrets,
  savingConfig,
  onSave,
  defaultTestEmail
}: LiveControlsPanelProps) {
  const toast = useToast();
  const [testEmailTo, setTestEmailTo] = useState(defaultTestEmail);
  const [sendingTestEmail, setSendingTestEmail] = useState(false);

  const hints = sysForm.envFallbackHints;
  const secrets = sysForm.secrets;

  const setDraft = (field: SecretFieldName, val: string) => {
    setSecretDrafts((prev) => ({ ...prev, [field]: val }));
    if (val.trim() && clearSecrets.includes(field)) {
      setClearSecrets((prev) => prev.filter((k) => k !== field));
    }
  };

  const toggleClear = (field: SecretFieldName) => {
    setClearSecrets((prev) =>
      prev.includes(field) ? prev.filter((k) => k !== field) : [...prev, field]
    );
    setSecretDrafts((prev) => ({ ...prev, [field]: '' }));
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

  return (
    <form onSubmit={onSave} className="space-y-6">
      {/* Top Action Bar */}
      <div className="bg-white rounded-xl border border-[#DCD8CB] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-2xs">
        <div className="min-w-0 flex-1">
          <h2 className="font-sans font-extrabold text-base text-[#0D0D0C] truncate">
            Live Environment, Security &amp; API Controls
          </h2>
          <p className="text-xs font-mono text-[#6B675C]">
            Operate Cloudflare Turnstile, Email APIs, Payment Secrets &amp; Auth toggles live from Admin. All API secrets saved here are AES-256-GCM encrypted in MongoDB and fall back to <code className="px-1 bg-[#F3F1EA] rounded">.env</code> when cleared.
          </p>
        </div>
        <button
          type="submit"
          disabled={savingConfig}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-md bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors whitespace-nowrap shrink-0"
        >
          <Save className="w-4 h-4" />
          <span>{savingConfig ? 'Saving...' : 'Save Live Controls'}</span>
        </button>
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
            <span
              className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase whitespace-nowrap shrink-0 ${
                sysForm.turnstileEnabledEffective
                  ? 'bg-[#C8F031] text-[#0D0D0C]'
                  : 'bg-[#F3F1EA] text-[#6B675C]'
              }`}
            >
              {sysForm.turnstileEnabledEffective ? 'Active' : 'Off'}
            </span>
          </div>

          <TriStateSwitch
            label="Turnstile Verification"
            value={sysForm.turnstileMode}
            envLabel={hints?.turnstileEnabledEnv || 'auto'}
            effective={sysForm.turnstileEnabledEffective}
            onChange={(next) => setSysForm({ ...sysForm, turnstileMode: next })}
          />

          <div className="space-y-1">
            <label className="block text-[11px] font-mono text-[#6B675C]">
              Turnstile Site Key (Public Widget Key)
            </label>
            <input
              type="text"
              value={sysForm.turnstileSiteKey}
              onChange={(e) => setSysForm({ ...sysForm, turnstileSiteKey: e.target.value })}
              placeholder={
                hints?.turnstileSiteKeySet
                  ? 'Inherited from .env (TURNSTILE_SITE_KEY)'
                  : 'Paste Cloudflare Site Key (e.g. 0x4AAAAAAA...)'
              }
              className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA] text-xs font-mono"
            />
          </div>

          <SecretInputRow
            label="Primary Secret Key (Server siteverify)"
            field="turnstileSecretKey"
            summary={secrets?.turnstileSecretKey}
            draftValue={secretDrafts.turnstileSecretKey || ''}
            markedForClear={clearSecrets.includes('turnstileSecretKey')}
            placeholder="Paste Cloudflare Secret Key (server-side)"
            onDraftChange={(v) => setDraft('turnstileSecretKey', v)}
            onToggleClear={() => toggleClear('turnstileSecretKey')}
          />

          <SecretInputRow
            label="Secondary Secret Key (Optional during key rotation)"
            field="turnstileSecondarySecretKey"
            summary={secrets?.turnstileSecondarySecretKey}
            draftValue={secretDrafts.turnstileSecondarySecretKey || ''}
            markedForClear={clearSecrets.includes('turnstileSecondarySecretKey')}
            placeholder="Optional 2nd Secret Key if Cloudflare shows two"
            onDraftChange={(v) => setDraft('turnstileSecondarySecretKey', v)}
            onToggleClear={() => toggleClear('turnstileSecondarySecretKey')}
          />
        </div>

        {/* CARD 2: EMAIL ENGINE & SENDER ROUTING */}
        <div className="bg-white rounded-xl border border-[#DCD8CB] p-6 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between gap-3 border-b border-[#DCD8CB] pb-3">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-8 h-8 rounded-lg bg-[#0D0D0C] text-[#C8F031] flex items-center justify-center shrink-0">
                <Mail className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-sans font-extrabold text-sm text-[#0D0D0C] truncate">
                  Email Engine &amp; API Routing
                </h3>
                <p className="text-[11px] font-mono text-[#6B675C]">
                  Switch Resend API Key, SMTP fallback &amp; From headers live
                </p>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded bg-[#F3F1EA] border border-[#DCD8CB] font-mono text-[10px] font-bold uppercase whitespace-nowrap shrink-0">
              {sysForm.emailProviderEffective}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono text-xs">
            <div>
              <label className="block text-[11px] text-[#6B675C] mb-1">Provider Mode</label>
              <select
                value={sysForm.emailProviderMode}
                onChange={(e) =>
                  setSysForm({
                    ...sysForm,
                    emailProviderMode: e.target.value as 'inherit' | EmailProviderMode
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
              >
                <option value="inherit">Auto (.env: {hints?.emailProviderEnv || 'auto'})</option>
                <option value="auto">Resend Primary → SMTP Fallback</option>
                <option value="resend_only">Resend API Only</option>
                <option value="smtp_only">Gmail SMTP Only</option>
                <option value="disabled">Disabled</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#6B675C] mb-1">Reply-To Address</label>
              <input
                type="text"
                value={sysForm.emailReplyTo}
                onChange={(e) => setSysForm({ ...sysForm, emailReplyTo: e.target.value })}
                placeholder={hints?.emailReplyTo || siteConfig.supportEmail}
                className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
              />
            </div>
          </div>

          <SecretInputRow
            label="Resend API Key"
            field="resendApiKey"
            summary={secrets?.resendApiKey}
            draftValue={secretDrafts.resendApiKey || ''}
            markedForClear={clearSecrets.includes('resendApiKey')}
            placeholder="Paste re_... key to override .env RESEND_API_KEY"
            onDraftChange={(v) => setDraft('resendApiKey', v)}
            onToggleClear={() => toggleClear('resendApiKey')}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 font-mono text-xs">
            <div>
              <label className="block text-[10px] text-[#6B675C] uppercase mb-1">Alerts From</label>
              <input
                type="text"
                value={sysForm.emailFrom}
                onChange={(e) => setSysForm({ ...sysForm, emailFrom: e.target.value })}
                placeholder={hints?.emailFrom || `${siteConfig.name} <alerts@${supportEmailDomain}>`}
                className="w-full px-2.5 py-1.5 rounded border border-[#DCD8CB] bg-[#F3F1EA]"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#6B675C] uppercase mb-1">
                No-Reply From
              </label>
              <input
                type="text"
                value={sysForm.emailNoreplyFrom}
                onChange={(e) => setSysForm({ ...sysForm, emailNoreplyFrom: e.target.value })}
                placeholder={hints?.emailNoreplyFrom || `${siteConfig.name} <noreply@${supportEmailDomain}>`}
                className="w-full px-2.5 py-1.5 rounded border border-[#DCD8CB] bg-[#F3F1EA]"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#6B675C] uppercase mb-1">Support From</label>
              <input
                type="text"
                value={sysForm.emailSupportFrom}
                onChange={(e) => setSysForm({ ...sysForm, emailSupportFrom: e.target.value })}
                placeholder={hints?.emailSupportFrom || `${siteConfig.name} <${siteConfig.supportEmail}>`}
                className="w-full px-2.5 py-1.5 rounded border border-[#DCD8CB] bg-[#F3F1EA]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono text-xs">
            <div>
              <label className="block text-[11px] text-[#6B675C] mb-1">
                Gmail SMTP User (Fallback)
              </label>
              <input
                type="text"
                value={sysForm.smtpUser}
                onChange={(e) => setSysForm({ ...sysForm, smtpUser: e.target.value })}
                placeholder={hints?.smtpUser || 'you@gmail.com'}
                className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
              />
            </div>
            <SecretInputRow
              label="Gmail SMTP App Password"
              field="smtpPass"
              summary={secrets?.smtpPass}
              draftValue={secretDrafts.smtpPass || ''}
              markedForClear={clearSecrets.includes('smtpPass')}
              placeholder="16-char App Password"
              onDraftChange={(v) => setDraft('smtpPass', v)}
              onToggleClear={() => toggleClear('smtpPass')}
            />
          </div>

          {/* Send Test Email */}
          <div className="pt-2 border-t border-[#DCD8CB] space-y-2">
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
            <p className="text-[10px] font-mono text-[#6B675C]">
              Save changes before testing if you edited the Resend key or SMTP settings above.
            </p>
          </div>
        </div>

        {/* CARD 3: PAYMENT GATEWAY KEYS & SECRETS */}
        <div className="bg-white rounded-xl border border-[#DCD8CB] p-6 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between gap-3 border-b border-[#DCD8CB] pb-3">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-8 h-8 rounded-lg bg-[#0D0D0C] text-[#C8F031] flex items-center justify-center shrink-0">
                <CreditCard className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-sans font-extrabold text-sm text-[#0D0D0C] truncate">
                  Payment Gateway API Keys
                </h3>
                <p className="text-[11px] font-mono text-[#6B675C]">
                  UPI VPA, Razorpay &amp; Stripe encrypted keys
                </p>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0">
              <input
                type="checkbox"
                checked={sysForm.paymentsEnabled}
                onChange={(e) => setSysForm({ ...sysForm, paymentsEnabled: e.target.checked })}
                className="w-4 h-4 accent-[#0D0D0C]"
              />
              <span className="font-mono text-xs font-bold uppercase">
                {sysForm.paymentsEnabled ? 'Checkout ON' : 'Checkout OFF'}
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs">
            <div>
              <label className="block text-[11px] text-[#6B675C] mb-1">Provider</label>
              <select
                value={sysForm.paymentProvider}
                onChange={(e) =>
                  setSysForm({
                    ...sysForm,
                    paymentProvider: e.target.value as SystemConfigData['paymentProvider']
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
              >
                <option value="upi_qr">UPI QR + UTR</option>
                <option value="razorpay">Razorpay</option>
                <option value="stripe">Stripe</option>
                <option value="manual">Manual Invoice</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#6B675C] mb-1">UPI VPA</label>
              <input
                type="text"
                value={sysForm.upiVpa}
                onChange={(e) => setSysForm({ ...sysForm, upiVpa: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#6B675C] mb-1">UPI Payee Name</label>
              <input
                type="text"
                value={sysForm.upiPayeeName}
                onChange={(e) => setSysForm({ ...sysForm, upiPayeeName: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-[#DCD8CB] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono text-xs">
              <div>
                <label className="block text-[11px] text-[#6B675C] mb-1">Razorpay Key ID</label>
                <input
                  type="text"
                  value={sysForm.razorpayKeyId}
                  onChange={(e) => setSysForm({ ...sysForm, razorpayKeyId: e.target.value })}
                  placeholder={hints?.razorpayKeyId || 'rzp_live_... or .env'}
                  className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
                />
              </div>
              <SecretInputRow
                label="Razorpay Key Secret"
                field="razorpayKeySecret"
                summary={secrets?.razorpayKeySecret}
                draftValue={secretDrafts.razorpayKeySecret || ''}
                markedForClear={clearSecrets.includes('razorpayKeySecret')}
                onDraftChange={(v) => setDraft('razorpayKeySecret', v)}
                onToggleClear={() => toggleClear('razorpayKeySecret')}
              />
            </div>

            <SecretInputRow
              label="Razorpay Webhook Secret"
              field="razorpayWebhookSecret"
              summary={secrets?.razorpayWebhookSecret}
              draftValue={secretDrafts.razorpayWebhookSecret || ''}
              markedForClear={clearSecrets.includes('razorpayWebhookSecret')}
              onDraftChange={(v) => setDraft('razorpayWebhookSecret', v)}
              onToggleClear={() => toggleClear('razorpayWebhookSecret')}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono text-xs pt-2 border-t border-dashed border-[#DCD8CB]">
              <div>
                <label className="block text-[11px] text-[#6B675C] mb-1">
                  Stripe Publishable Key
                </label>
                <input
                  type="text"
                  value={sysForm.stripePublishableKey}
                  onChange={(e) => setSysForm({ ...sysForm, stripePublishableKey: e.target.value })}
                  placeholder={hints?.stripePublishableKey || 'pk_live_... or .env'}
                  className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
                />
              </div>
              <SecretInputRow
                label="Stripe Secret Key"
                field="stripeSecretKey"
                summary={secrets?.stripeSecretKey}
                draftValue={secretDrafts.stripeSecretKey || ''}
                markedForClear={clearSecrets.includes('stripeSecretKey')}
                onDraftChange={(v) => setDraft('stripeSecretKey', v)}
                onToggleClear={() => toggleClear('stripeSecretKey')}
              />
            </div>

            <SecretInputRow
              label="Stripe Webhook Secret"
              field="stripeWebhookSecret"
              summary={secrets?.stripeWebhookSecret}
              draftValue={secretDrafts.stripeWebhookSecret || ''}
              markedForClear={clearSecrets.includes('stripeWebhookSecret')}
              onDraftChange={(v) => setDraft('stripeWebhookSecret', v)}
              onToggleClear={() => toggleClear('stripeWebhookSecret')}
            />
          </div>
        </div>

        {/* CARD 4: AUTH FEATURE FLAGS, OAUTH SECRETS & BRAND CONTROLS */}
        <div className="bg-white rounded-xl border border-[#DCD8CB] p-6 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between gap-3 border-b border-[#DCD8CB] pb-3">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-8 h-8 rounded-lg bg-[#0D0D0C] text-[#C8F031] flex items-center justify-center shrink-0">
                <Lock className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-sans font-extrabold text-sm text-[#0D0D0C] truncate">
                  Auth Providers &amp; Public Site Controls
                </h3>
                <p className="text-[11px] font-mono text-[#6B675C]">
                  Toggle signups, OAuth logins, support email &amp; maintenance notice
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <TriStateSwitch
              label="Public Account Signups"
              value={sysForm.enablePublicSignupMode}
              envLabel={hints?.enablePublicSignupEnv ? 'true' : 'false'}
              effective={sysForm.enablePublicSignupEffective}
              onChange={(next) => setSysForm({ ...sysForm, enablePublicSignupMode: next })}
            />
            <TriStateSwitch
              label="Google OAuth Sign-In"
              value={sysForm.enableGoogleAuthMode}
              envLabel={hints?.enableGoogleAuthEnv ? 'true' : 'false'}
              effective={sysForm.enableGoogleAuthEffective}
              onChange={(next) => setSysForm({ ...sysForm, enableGoogleAuthMode: next })}
            />
            <TriStateSwitch
              label="GitHub OAuth Sign-In"
              value={sysForm.enableGithubAuthMode}
              envLabel={hints?.enableGithubAuthEnv ? 'true' : 'false'}
              effective={sysForm.enableGithubAuthEffective}
              onChange={(next) => setSysForm({ ...sysForm, enableGithubAuthMode: next })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono text-xs">
            <div>
              <label className="block text-[11px] text-[#6B675C] mb-1">Public Support Email</label>
              <input
                type="email"
                value={sysForm.supportEmail}
                onChange={(e) => setSysForm({ ...sysForm, supportEmail: e.target.value })}
                placeholder={hints?.supportEmail || siteConfig.supportEmail}
                className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#6B675C] mb-1">Auth Page Tagline</label>
              <input
                type="text"
                value={sysForm.appTagline}
                onChange={(e) => setSysForm({ ...sysForm, appTagline: e.target.value })}
                placeholder={hints?.appTagline || siteConfig.tagline}
                className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
              />
            </div>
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
                <option value="">Auto (.env: {hints?.jwtExpiresInEnv || '7d'})</option>
                <option value="1h">1 Hour (1h)</option>
                <option value="12h">12 Hours (12h)</option>
                <option value="1d">1 Day / 24h (1d)</option>
                <option value="3d">3 Days (3d)</option>
                <option value="7d">7 Days (7d)</option>
                <option value="14d">14 Days (14d)</option>
                <option value="30d">30 Days (30d)</option>
                {sysForm.jwtExpiresIn &&
                  !['1h', '12h', '1d', '3d', '7d', '14d', '30d'].includes(sysForm.jwtExpiresIn) && (
                    <option value={sysForm.jwtExpiresIn}>Custom ({sysForm.jwtExpiresIn})</option>
                  )}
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
                <option value="">Auto (.env: {hints?.adminJwtExpiresInEnv || '1d'})</option>
                <option value="1h">1 Hour (1h)</option>
                <option value="6h">6 Hours (6h)</option>
                <option value="12h">12 Hours (12h)</option>
                <option value="1d">1 Day / 24h (1d)</option>
                <option value="3d">3 Days (3d)</option>
                <option value="7d">7 Days (7d)</option>
                {sysForm.adminJwtExpiresIn &&
                  !['1h', '6h', '12h', '1d', '3d', '7d'].includes(sysForm.adminJwtExpiresIn) && (
                    <option value={sysForm.adminJwtExpiresIn}>
                      Custom ({sysForm.adminJwtExpiresIn})
                    </option>
                  )}
              </select>
            </div>
          </div>
          <p className="text-[10px] font-mono text-[#6B675C] -mt-2">
            Applies to all newly issued login/OAuth tokens. Admin defaults to 1d for tighter security; Users default to 7d.
          </p>

          <div className="space-y-1.5 font-mono text-xs">
            <label className="block text-[11px] text-[#6B675C]">Maintenance Banner Message</label>
            <input
              type="text"
              value={sysForm.maintenanceMessage}
              onChange={(e) => setSysForm({ ...sysForm, maintenanceMessage: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
            />
          </div>

          <details className="rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]/40 p-3">
            <summary className="cursor-pointer font-mono text-xs font-bold text-[#0D0D0C]">
              OAuth Client Credentials (Google &amp; GitHub Override)
            </summary>
            <div className="mt-3 space-y-3 font-mono text-xs">
              <div>
                <label className="block text-[11px] text-[#6B675C] mb-1">Google Client ID</label>
                <input
                  type="text"
                  value={sysForm.googleClientId}
                  onChange={(e) => setSysForm({ ...sysForm, googleClientId: e.target.value })}
                  placeholder={
                    hints?.googleClientIdSet ? 'Inherited from .env' : 'Google Client ID'
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-white"
                />
              </div>
              <SecretInputRow
                label="Google Client Secret"
                field="googleClientSecret"
                summary={secrets?.googleClientSecret}
                draftValue={secretDrafts.googleClientSecret || ''}
                markedForClear={clearSecrets.includes('googleClientSecret')}
                onDraftChange={(v) => setDraft('googleClientSecret', v)}
                onToggleClear={() => toggleClear('googleClientSecret')}
              />
              <div>
                <label className="block text-[11px] text-[#6B675C] mb-1">GitHub Client ID</label>
                <input
                  type="text"
                  value={sysForm.githubClientId}
                  onChange={(e) => setSysForm({ ...sysForm, githubClientId: e.target.value })}
                  placeholder={
                    hints?.githubClientIdSet ? 'Inherited from .env' : 'GitHub Client ID'
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-white"
                />
              </div>
              <SecretInputRow
                label="GitHub Client Secret"
                field="githubClientSecret"
                summary={secrets?.githubClientSecret}
                draftValue={secretDrafts.githubClientSecret || ''}
                markedForClear={clearSecrets.includes('githubClientSecret')}
                onDraftChange={(v) => setDraft('githubClientSecret', v)}
                onToggleClear={() => toggleClear('githubClientSecret')}
              />
            </div>
          </details>
        </div>
      </div>

      {/* Bootstrap .env Security Checklist (Read-Only) */}
      {sysForm.bootstrapStatus && (
        <div className="bg-white rounded-xl border border-[#DCD8CB] p-5 space-y-3 shadow-2xs">
          <div className="flex items-center gap-2 min-w-0">
            <Server className="w-4 h-4 text-[#1F5A3A] shrink-0" />
            <h3 className="font-sans font-extrabold text-sm text-[#0D0D0C] truncate">
              Bootstrap Infrastructure (.env Only — Locked for Security)
            </h3>
          </div>
          <div className="flex flex-wrap gap-2 font-mono text-[11px]">
            <span className="px-2.5 py-1 rounded bg-[#F3F1EA] border border-[#DCD8CB] max-w-full">
              ENV: <strong>{sysForm.bootstrapStatus.nodeEnv}</strong>
            </span>
            <span className="px-2.5 py-1 rounded bg-[#F3F1EA] border border-[#DCD8CB] max-w-full break-all">
              APP_URL: <strong>{sysForm.bootstrapStatus.appUrl}</strong>
            </span>
            <span className="px-2.5 py-1 rounded bg-[#F3F1EA] border border-[#DCD8CB] max-w-full break-all">
              API_URL: <strong>{sysForm.bootstrapStatus.apiUrl}</strong>
            </span>
            <span className="px-2.5 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 max-w-full">
              JWT Secret: {sysForm.bootstrapStatus.jwtConfigured ? 'Configured' : 'Missing'}
            </span>
            <span className="px-2.5 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 max-w-full">
              DB Secret Encryption (AES-256-GCM):{' '}
              {sysForm.bootstrapStatus.encryptionConfigured ? 'Active' : 'Missing'}
            </span>
            <span className="px-2.5 py-1 rounded bg-[#F3F1EA] border border-[#DCD8CB] max-w-full">
              Super-Admins: <strong>{sysForm.bootstrapStatus.superAdminCount}</strong>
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
          <span>{savingConfig ? 'Saving...' : 'Save Live Controls'}</span>
        </button>
      </div>
    </form>
  );
}
