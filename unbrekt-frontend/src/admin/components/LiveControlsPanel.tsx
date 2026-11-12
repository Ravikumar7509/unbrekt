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
  XCircle
} from 'lucide-react';
import { api } from '../../shared/lib/api';
import { useToast } from '../../shared/ui/useToast';
import {
  evaluateClientGatePreview,
  type EmailProviderMode,
  type PaymentProviderType,
  type SystemConfigData,
  type TrialEligibleTier
} from '../adminTypes';

interface EnvWarningBannerProps {
  message: string | null;
}

export function EnvWarningBanner({ message }: EnvWarningBannerProps) {
  if (!message) return null;
  return (
    <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-mono text-amber-900">
      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
      <div className="leading-relaxed">
        <strong>Blocked by server .env:</strong> {message}
      </div>
    </div>
  );
}

interface EnvReadyPillProps {
  label: string;
  ok: boolean;
  okText?: string;
  failText?: string;
}

export function EnvReadyPill({
  label,
  ok,
  okText = 'Configured in .env',
  failText = 'Missing / Off in .env'
}: EnvReadyPillProps) {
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
  envReady: boolean;
  envSummary: string;
  effective: boolean;
  warning: string | null;
  onChange: (next: boolean) => void;
}

function OperationalSwitch({
  label,
  adminValue,
  envReady,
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
            <span className={envReady ? 'text-emerald-700' : 'text-amber-700'}>
              .env Master: <strong>{envSummary}</strong>
            </span>
          </div>
        </div>

        <div className="inline-flex rounded-md border border-[#DCD8CB] bg-white p-0.5 font-mono text-[10px] font-bold uppercase whitespace-nowrap shrink-0 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => onChange(true)}
            className={`px-3 py-1 rounded transition-colors cursor-pointer ${
              adminValue
                ? envReady
                  ? 'bg-[#0D0D0C] text-[#C8F031]'
                  : 'bg-amber-600 text-white'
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

      <EnvWarningBanner message={warning} />
    </div>
  );
}

interface LiveControlsPanelProps {
  sysForm: SystemConfigData;
  setSysForm: React.Dispatch<React.SetStateAction<SystemConfigData | null>>;
  savingConfig: boolean;
  onSave: (e: React.FormEvent) => void;
  defaultTestEmail: string;
}

export function LiveControlsPanel({
  sysForm,
  setSysForm,
  savingConfig,
  onSave,
  defaultTestEmail
}: LiveControlsPanelProps) {
  const toast = useToast();
  const [testEmailTo, setTestEmailTo] = useState(defaultTestEmail);
  const [sendingTestEmail, setSendingTestEmail] = useState(false);

  const env = sysForm.envStatus;
  const preview = evaluateClientGatePreview(sysForm);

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
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="font-sans font-extrabold text-base text-[#0D0D0C] truncate">
            Live Operational Controls (.env Master Gated)
          </h2>
          <p className="text-xs font-mono text-[#6B675C]">
            All API keys, secrets &amp; credentials stay securely in server <code className="px-1 bg-[#F3F1EA] rounded">.env</code>. Use these switches to turn features ON/OFF or switch methods. Formula: <strong>Live = (.env TRUE + keys) AND (Admin ON)</strong>.
          </p>
        </div>
        <button
          type="submit"
          disabled={savingConfig}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-md bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          <span>{savingConfig ? 'Saving...' : 'Save Operational Controls'}</span>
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
                  Bot verification on Login · Signup OTP · Forgot Password · Contact
                </p>
              </div>
            </div>
            <span
              className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase whitespace-nowrap shrink-0 ${
                preview.turnstileEffective
                  ? 'bg-[#C8F031] text-[#0D0D0C]'
                  : 'bg-[#F3F1EA] text-[#6B675C]'
              }`}
            >
              {preview.turnstileEffective ? 'Live ON' : 'Live OFF'}
            </span>
          </div>

          <OperationalSwitch
            label="Turnstile Verification"
            adminValue={sysForm.turnstileAdminEnabled}
            envReady={Boolean(env?.turnstileEnvReady)}
            envSummary={
              env
                ? `TURNSTILE_ENABLED=${env.turnstileEnvMode}${env.turnstileEnvReady ? ' (Keys Ready)' : ' (Keys Missing / Off)'}`
                : 'unknown'
            }
            effective={preview.turnstileEffective}
            warning={preview.turnstileWarning}
            onChange={(next) => setSysForm({ ...sysForm, turnstileAdminEnabled: next })}
          />

          <div className="flex flex-wrap gap-2 pt-1">
            <EnvReadyPill
              label="TURNSTILE_ENABLED"
              ok={env?.turnstileEnvMode !== 'false'}
              okText={env?.turnstileEnvMode || 'auto'}
              failText="false"
            />
            <EnvReadyPill
              label="Site & Secret Keys"
              ok={Boolean(env?.turnstileEnvReady)}
              okText="Configured in .env"
              failText="Missing in .env"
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
                  Select live transport priority; API keys &amp; sender headers stay in <code className="px-1 bg-[#F3F1EA] rounded">.env</code>
                </p>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded bg-[#F3F1EA] border border-[#DCD8CB] font-mono text-[10px] font-bold uppercase whitespace-nowrap shrink-0">
              Live: {preview.emailEffective}
            </span>
          </div>

          <div className="font-mono text-xs space-y-1.5">
            <label htmlFor="admin-email-provider-select" className="block text-[11px] text-[#6B675C]">
              Delivery Routing Method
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

          <EnvWarningBanner message={preview.emailWarning} />

          <div className="flex flex-wrap gap-2">
            <EnvReadyPill
              label="EMAIL_PROVIDER"
              ok={env?.emailProviderEnv !== 'disabled'}
              okText={env?.emailProviderEnv || 'auto'}
              failText="disabled"
            />
            <EnvReadyPill label="Resend Key" ok={Boolean(env?.resendConfigured)} />
            <EnvReadyPill label="SMTP Credentials" ok={Boolean(env?.smtpConfigured)} />
          </div>

          {env && (
            <div className="rounded-lg bg-[#F3F1EA]/70 border border-[#DCD8CB] px-3 py-2 font-mono text-[10px] text-[#6B675C] space-y-0.5">
              <div className="truncate">
                <strong>Alerts From (.env):</strong> {env.emailFromEnv}
              </div>
              <div className="truncate">
                <strong>Reply-To (.env):</strong> {env.emailReplyToEnv || '(none)'}
              </div>
            </div>
          )}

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
                  Toggle online checkout ON/OFF or switch payment method (<code className="px-1 bg-[#F3F1EA] rounded">.env</code> keys locked on server)
                </p>
              </div>
            </div>
            <span
              className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase whitespace-nowrap shrink-0 ${
                preview.paymentsEffective
                  ? 'bg-[#C8F031] text-[#0D0D0C]'
                  : 'bg-[#F3F1EA] text-[#6B675C]'
              }`}
            >
              {preview.paymentsEffective ? 'Live ON' : 'Live OFF'}
            </span>
          </div>

          <OperationalSwitch
            label="Online Checkout Availability"
            adminValue={sysForm.paymentsAdminEnabled}
            envReady={
              Boolean(env?.paymentsEnvEnabled) &&
              Boolean(env?.providersConfigured?.[sysForm.paymentProvider])
            }
            envSummary={
              env
                ? `PAYMENTS_ENABLED=${env.paymentsEnvEnabled ? 'true' : 'false'}${
                    env.paymentsEnvEnabled
                      ? env.providersConfigured?.[sysForm.paymentProvider]
                        ? ` · ${sysForm.paymentProvider.toUpperCase()} Ready`
                        : ` · ${sysForm.paymentProvider.toUpperCase()} Keys Missing`
                      : ''
                  }`
                : 'unknown'
            }
            effective={preview.paymentsEffective}
            warning={preview.paymentsWarning}
            onChange={(next) => setSysForm({ ...sysForm, paymentsAdminEnabled: next })}
          />

          <div className="font-mono text-xs space-y-1.5">
            <label htmlFor="admin-payment-method-select" className="block text-[11px] text-[#6B675C]">
              Active Payment Method
            </label>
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

          {/* Free Trial + Auto-Pay Controls */}
          <div className="pt-2 border-t border-[#DCD8CB] space-y-3">
            <OperationalSwitch
              label="Free Trial + Auto-Pay Subscriptions"
              adminValue={sysForm.trialAdminEnabled ?? true}
              envReady={
                Boolean(env?.trialEnvEnabled ?? true) &&
                preview.paymentsEffective &&
                (sysForm.paymentProvider === 'razorpay' || sysForm.paymentProvider === 'stripe')
              }
              envSummary={
                env
                  ? `TRIAL_ENABLED=${env.trialEnvEnabled ? 'true' : 'false'}${
                      sysForm.paymentProvider === 'razorpay' || sysForm.paymentProvider === 'stripe'
                        ? ` · ${sysForm.paymentProvider.toUpperCase()} Mandate`
                        : ' · Requires Razorpay/Stripe'
                    }`
                  : 'unknown'
              }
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

          {/* Read-only server .env gateway readiness badges */}
          <div className="space-y-1.5 pt-1">
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#6B675C]">
              Server .env Gateway Readiness (Read-Only)
            </div>
            <div className="flex flex-wrap gap-2">
              <EnvReadyPill
                label="PAYMENTS_ENABLED"
                ok={Boolean(env?.paymentsEnvEnabled)}
                okText="true"
                failText="false"
              />
              <EnvReadyPill
                label="TRIAL_ENABLED"
                ok={Boolean(env?.trialEnvEnabled ?? true)}
                okText="true"
                failText="false"
              />
              <EnvReadyPill
                label="Razorpay Keys"
                ok={Boolean(env?.providersConfigured?.razorpay)}
                okText={
                  env?.razorpayKeyIdPreview ? `Ready (${env.razorpayKeyIdPreview})` : 'Ready'
                }
              />
              <EnvReadyPill
                label="Razorpay Webhook"
                ok={Boolean(env?.razorpayWebhookConfigured)}
                okText="Secret Set"
                failText="Missing Secret"
              />
              <EnvReadyPill label="Stripe Key" ok={Boolean(env?.providersConfigured?.stripe)} />
              <EnvReadyPill
                label="Stripe Webhook"
                ok={Boolean(env?.stripeWebhookConfigured)}
                okText="Secret Set"
                failText="Missing Secret"
              />
              <EnvReadyPill label="UPI VPA" ok={Boolean(env?.providersConfigured?.upi_qr)} />
            </div>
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
                  Toggle Signups, OAuth Sign-In, Session Expiry &amp; Maintenance Mode
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <OperationalSwitch
              label="Public Account Signups"
              adminValue={sysForm.enablePublicSignupAdmin}
              envReady={Boolean(env?.publicSignupEnvEnabled)}
              envSummary={`ENABLE_PUBLIC_SIGNUP=${env?.publicSignupEnvEnabled ? 'true' : 'false'}`}
              effective={preview.publicSignupEffective}
              warning={preview.publicSignupWarning}
              onChange={(next) => setSysForm({ ...sysForm, enablePublicSignupAdmin: next })}
            />
            <OperationalSwitch
              label="Google OAuth Sign-In"
              adminValue={sysForm.enableGoogleAuthAdmin}
              envReady={Boolean(env?.googleEnvReady)}
              envSummary={
                env
                  ? `ENABLE_GOOGLE_AUTH=${env.googleAuthEnvFlag ? 'true' : 'false'}${
                      env.googleEnvReady ? ' (Keys Ready)' : ' (Off / Keys Missing)'
                    }`
                  : 'unknown'
              }
              effective={preview.googleAuthEffective}
              warning={preview.googleAuthWarning}
              onChange={(next) => setSysForm({ ...sysForm, enableGoogleAuthAdmin: next })}
            />
            <OperationalSwitch
              label="GitHub OAuth Sign-In"
              adminValue={sysForm.enableGithubAuthAdmin}
              envReady={Boolean(env?.githubEnvReady)}
              envSummary={
                env
                  ? `ENABLE_GITHUB_AUTH=${env.githubAuthEnvFlag ? 'true' : 'false'}${
                      env.githubEnvReady ? ' (Keys Ready)' : ' (Off / Keys Missing)'
                    }`
                  : 'unknown'
              }
              effective={preview.githubAuthEffective}
              warning={preview.githubAuthWarning}
              onChange={(next) => setSysForm({ ...sysForm, enableGithubAuthAdmin: next })}
            />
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
                <option value="">Server .env default ({env?.adminJwtExpiresInEnv || '1d'})</option>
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

          {env && (
            <div className="rounded-lg bg-[#F3F1EA]/70 border border-[#DCD8CB] px-3 py-2 font-mono text-[10px] text-[#6B675C] space-y-0.5">
              <div className="truncate">
                <strong>Support Email (.env):</strong> {env.supportEmailEnv}
              </div>
              <div className="truncate">
                <strong>Auth Tagline (.env):</strong> {env.appTaglineEnv}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bootstrap .env Security Checklist (Read-Only) */}
      {sysForm.bootstrapStatus && (
        <div className="bg-white rounded-xl border border-[#DCD8CB] p-5 space-y-3 shadow-2xs">
          <div className="flex items-center gap-2 min-w-0">
            <Server className="w-4 h-4 text-[#1F5A3A] shrink-0" />
            <h3 className="font-sans font-extrabold text-sm text-[#0D0D0C] truncate">
              Server .env Infrastructure (Read-Only)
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
              JWT_SECRET: {sysForm.bootstrapStatus.jwtConfigured ? 'Configured' : 'Missing'}
            </span>
            <span className="px-2.5 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 max-w-full">
              ENCRYPTION_KEY: {sysForm.bootstrapStatus.encryptionConfigured ? 'Configured' : 'Missing'}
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
          <span>{savingConfig ? 'Saving...' : 'Save Operational Controls'}</span>
        </button>
      </div>
    </form>
  );
}
