import { useState } from 'react';
import { useApi } from './hooks/useApi';
import { api, downloadApiFile } from '../shared/lib/api';
import { Button } from '../shared/ui/Button';
import { Spinner } from './components/Spinner';
import { ErrorBox } from './components/ErrorBox';
import { TimeAgo } from './components/TimeAgo';
import {
  Bell,
  Mail,
  Send,
  CheckCircle2,
  AlertCircle,
  History,
  Sliders,
  ShieldAlert,
  Download,
  Check,
  X
} from 'lucide-react';

interface AlertSettings {
  minRiskLevel: 'low' | 'medium' | 'high' | 'critical';
  alwaysAlertOnSecurity?: boolean;
  emailEnabled: boolean;
  emailRecipient?: string;
  slackEnabled: boolean;
  slackWebhookUrl?: string;
}

interface AlertHistoryItem {
  _id: string;
  projectName?: string;
  dependencyName?: string;
  channel: 'email' | 'slack';
  recipient: string;
  subject: string;
  risk: string;
  status: 'sent' | 'failed';
  error?: string;
  createdAt: string;
}

interface AlertsResponse {
  settings: AlertSettings;
  history: AlertHistoryItem[];
}

export default function AlertsPage() {
  const { data, error, loading, reload } = useApi<AlertsResponse>('/alerts');

  const [draft, setDraft] = useState<Partial<AlertSettings>>({});

  const minRiskLevel = draft.minRiskLevel ?? data?.settings?.minRiskLevel ?? 'high';
  const alwaysAlertOnSecurity =
    draft.alwaysAlertOnSecurity ?? data?.settings?.alwaysAlertOnSecurity ?? true;
  const emailEnabled = draft.emailEnabled ?? data?.settings?.emailEnabled ?? true;
  const emailRecipient = draft.emailRecipient ?? data?.settings?.emailRecipient ?? '';
  const slackEnabled = draft.slackEnabled ?? data?.settings?.slackEnabled ?? false;
  const slackWebhookUrl = draft.slackWebhookUrl ?? data?.settings?.slackWebhookUrl ?? '';

  const setMinRiskLevel = (val: 'low' | 'medium' | 'high' | 'critical') =>
    setDraft((prev) => ({ ...prev, minRiskLevel: val }));
  const setAlwaysAlertOnSecurity = (val: boolean) =>
    setDraft((prev) => ({ ...prev, alwaysAlertOnSecurity: val }));
  const setEmailEnabled = (val: boolean) =>
    setDraft((prev) => ({ ...prev, emailEnabled: val }));
  const setEmailRecipient = (val: string) =>
    setDraft((prev) => ({ ...prev, emailRecipient: val }));
  const setSlackEnabled = (val: boolean) =>
    setDraft((prev) => ({ ...prev, slackEnabled: val }));
  const setSlackWebhookUrl = (val: string) =>
    setDraft((prev) => ({ ...prev, slackWebhookUrl: val }));

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setActionError(null);
      setSaving(true);
      await api('/alerts', {
        method: 'PUT',
        body: {
          minRiskLevel,
          alwaysAlertOnSecurity,
          emailEnabled,
          emailRecipient: emailRecipient.trim(),
          slackEnabled,
          slackWebhookUrl: slackWebhookUrl.trim()
        }
      });
      setDraft({});
      setSaveSuccess(true);
      await reload();
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err: any) {
      setActionError(err.message || 'Failed to save alert settings');
    } finally {
      setSaving(false);
    }
  };

  const handleSendTestAlert = async () => {
    try {
      setActionError(null);
      setTesting(true);
      setTestResult(null);
      const res = await api<{ success: boolean; message: string }>('/alerts/test', {
        method: 'POST'
      });
      setTestResult(res.message || 'Test notification dispatched successfully!');
      await reload();
      setTimeout(() => setTestResult(null), 5000);
    } catch (err: any) {
      setActionError(err.message || 'Failed to trigger test alert');
    } finally {
      setTesting(false);
    }
  };

  if (loading && !data) {
    return <Spinner label="Loading alert preferences..." />;
  }

  if (error || !data) {
    return <ErrorBox message={error || 'Failed to load alert configuration'} onRetry={reload} />;
  }

  const riskOptions: Array<{ id: 'critical' | 'high' | 'medium' | 'low'; label: string; desc: string }> = [
    { id: 'critical', label: 'Critical Only', desc: 'Breaking tool removals, critical poisoning, and newly required parameters.' },
    { id: 'high', label: 'High & Critical (Recommended)', desc: 'All breaking schema changes and high-severity poisoning or contract mutations.' },
    { id: 'medium', label: 'Medium & Above', desc: 'Type changes, enum narrowing, description shifts, and risky parameter edits.' },
    { id: 'low', label: 'All Changes', desc: 'Notify on every tool schema modification or security finding including optional fields.' }
  ];

  return (
    <div className="space-y-8 animate-in fade-in duration-200">
      {/* Page Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#DCD8CB]/70">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-[#0D0D0C] font-sans">
            Alert Channels & Rules
          </h1>
          <p className="text-xs sm:text-sm text-[#6B675C] mt-1 font-mono">
            Define schema drift and tool-poisoning severity thresholds for instant Email or Slack alerts.
          </p>
        </div>

        <button
          type="button"
          onClick={handleSendTestAlert}
          disabled={testing}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-mono font-bold uppercase rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] hover:bg-[#F3F1EA] transition-colors cursor-pointer self-start sm:self-auto disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Send className={`w-3.5 h-3.5 shrink-0 ${testing ? 'animate-pulse text-[#E56D00]' : ''}`} />
          <span className="whitespace-nowrap">{testing ? 'Dispatching...' : 'Send Test Alert'}</span>
        </button>
      </div>

      {actionError && (
        <div className="rounded-xl border border-[#D8341B]/30 bg-[#FDE7E2] p-4 text-xs font-mono font-bold text-[#D8341B] flex items-center justify-between gap-2 animate-in fade-in">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="p-0.5 hover:opacity-75 cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {testResult && (
        <div className="rounded-xl border border-[#1F5A3A]/30 bg-[#1F5A3A]/10 p-4 text-xs font-mono font-bold text-[#1F5A3A] flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{testResult}</span>
        </div>
      )}

      {/* Main Alert Configuration Form */}
      <form onSubmit={handleSave} className="space-y-6">
        {/* Section 1: Severity Threshold */}
        <div className="bg-white border border-[#DCD8CB] rounded-xl p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-2 border-b border-[#DCD8CB] pb-3">
            <Sliders className="w-4 h-4 text-[#0D0D0C]" />
            <h2 className="font-mono font-bold text-sm uppercase tracking-wider text-[#0D0D0C]">
              1. Alert Trigger Threshold
            </h2>
          </div>

          <p className="text-xs font-mono text-[#6B675C]">
            Select the minimum risk level that triggers an automated security notification.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 pt-1">
            {riskOptions.map((opt) => {
              const isSelected = minRiskLevel === opt.id;
              return (
                <button
                  type="button"
                  key={opt.id}
                  aria-pressed={isSelected}
                  onClick={() => setMinRiskLevel(opt.id)}
                  className={`p-4 rounded-xl border text-left cursor-pointer transition-all flex flex-col justify-between min-h-[96px] ${
                    isSelected
                      ? 'border-[#0D0D0C] bg-[#F3F1EA] shadow-xs ring-1 ring-[#0D0D0C]'
                      : 'border-[#DCD8CB] bg-white hover:bg-[#F3F1EA]/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5 w-full">
                    <span className="font-mono text-xs font-bold text-[#0D0D0C] truncate" title={opt.label}>
                      {opt.label}
                    </span>
                    <span
                      className={`w-4 h-4 rounded-full border shrink-0 flex items-center justify-center ${
                        isSelected ? 'border-[#0D0D0C] bg-[#0D0D0C]' : 'border-[#DCD8CB]'
                      }`}
                    >
                      {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-[#C8F031]" />}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-[#6B675C] leading-snug line-clamp-2">
                    {opt.desc}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Security Poisoning Override Toggle */}
          <label className="mt-2 p-4 rounded-xl border border-[#D8341B]/30 bg-[#FFF8F6] flex items-start justify-between gap-4 cursor-pointer">
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-4 h-4 text-[#D8341B] shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <span className="text-xs font-mono font-bold text-[#0D0D0C] block">
                  Always Alert Immediately on MCP Tool Poisoning (High / Critical Security)
                </span>
                <span className="text-[11px] font-mono text-[#6B675C] block leading-relaxed">
                  Dispatches immediate Email &amp; Slack security alerts for prompt-injection or covert exfiltration indicators even if your schema drift threshold above is set higher.
                </span>
              </div>
            </div>
            <input
              type="checkbox"
              checked={alwaysAlertOnSecurity}
              onChange={(e) => setAlwaysAlertOnSecurity(e.target.checked)}
              className="w-4 h-4 mt-1 rounded-sm border-[#D8341B] accent-[#D8341B] cursor-pointer shrink-0"
            />
          </label>
        </div>

        {/* Section 2: Channels */}
        <div className="bg-white border border-[#DCD8CB] rounded-xl p-6 shadow-xs space-y-5">
          <div className="flex items-center gap-2 border-b border-[#DCD8CB] pb-3">
            <Bell className="w-4 h-4 text-[#0D0D0C]" />
            <h2 className="font-mono font-bold text-sm uppercase tracking-wider text-[#0D0D0C]">
              2. Notification Channels
            </h2>
          </div>

          {/* Channel A: Email */}
          <div className="space-y-3 pb-4 border-b border-[#DCD8CB]/60">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Mail className="w-4 h-4 text-[#6B675C]" />
                <div>
                  <span className="text-xs font-mono font-bold text-[#0D0D0C] block">
                    Email Notifications
                  </span>
                  <span className="text-[11px] font-mono text-[#6B675C]">
                    Instant email dispatch whenever schema drift or security alerts exceed your rules.
                  </span>
                </div>
              </div>

              <input
                type="checkbox"
                checked={emailEnabled}
                onChange={(e) => setEmailEnabled(e.target.checked)}
                className="w-4 h-4 rounded-sm border-[#DCD8CB] text-[#0D0D0C] focus:ring-0 cursor-pointer"
              />
            </div>

            {emailEnabled && (
              <div className="pt-2 pl-7">
                <label className="block text-[11px] font-mono text-[#6B675C] mb-1">
                  Recipient Email Address (leave blank to use your verified account email)
                </label>
                <input
                  type="email"
                  placeholder="alerts@company.com"
                  value={emailRecipient}
                  onChange={(e) => setEmailRecipient(e.target.value)}
                  className="w-full max-w-md px-3 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
                />
              </div>
            )}
          </div>

          {/* Channel B: Slack Webhook */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Bell className="w-4 h-4 text-[#6B675C]" />
                <div>
                  <span className="text-xs font-mono font-bold text-[#0D0D0C] block">
                    Slack Incoming Webhook
                  </span>
                  <span className="text-[11px] font-mono text-[#6B675C]">
                    Automated Block Kit alerts dispatched directly into your dev team channel.
                  </span>
                </div>
              </div>

              <input
                type="checkbox"
                checked={slackEnabled}
                onChange={(e) => setSlackEnabled(e.target.checked)}
                className="w-4 h-4 rounded-sm border-[#DCD8CB] text-[#0D0D0C] focus:ring-0 cursor-pointer"
              />
            </div>

            {slackEnabled && (
              <div className="pt-2 pl-7 space-y-1">
                <label className="block text-[11px] font-mono text-[#6B675C] mb-1">
                  Slack Webhook URL
                </label>
                <input
                  type="text"
                  inputMode="url"
                  placeholder="https://hooks.slack.com/services/T000/B000/XXXX"
                  value={slackWebhookUrl}
                  onChange={(e) => setSlackWebhookUrl(e.target.value)}
                  className="w-full max-w-md px-3 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
                />
                {slackWebhookUrl.includes('••••') && (
                  <p className="text-[10px] font-mono text-[#1F5A3A]">
                    Webhook saved securely. Leave unchanged to preserve existing URL, or paste a new URL to replace it.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Save Bar */}
        <div className="flex items-center justify-between pt-2">
          {saveSuccess ? (
            <span className="text-xs font-mono font-bold text-[#1F5A3A] flex items-center gap-1.5 animate-in fade-in">
              <Check className="w-4 h-4" />
              Settings saved successfully
            </span>
          ) : (
            <span className="text-[11px] font-mono text-[#6B675C]">
              Changes apply immediately across all future MCP scan cycles.
            </span>
          )}

          <Button type="submit" disabled={saving}>
            {saving ? 'Saving...' : 'Save Alert Settings'}
          </Button>
        </div>
      </form>

      {/* Section 3: Recent Alert History */}
      <div className="bg-white border border-[#DCD8CB] rounded-xl p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCD8CB] pb-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#0D0D0C]" />
            <h2 className="font-mono font-bold text-sm uppercase tracking-wider text-[#0D0D0C]">
              Alert Delivery History
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {(['csv', 'json'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => {
                  downloadApiFile(`/alerts/export?format=${fmt}`, `unbrekt-alerts.${fmt}`).catch((err: any) =>
                    setActionError(err?.message || 'Failed to export alerts')
                  );
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-mono font-bold uppercase rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]/60 text-[#0D0D0C] hover:bg-[#F3F1EA] transition-colors cursor-pointer"
              >
                <Download className="w-3 h-3" />
                <span>{fmt}</span>
              </button>
            ))}
          </div>
        </div>

        {data.history.length === 0 ? (
          <div className="text-center py-8 text-[#6B675C] font-mono text-xs">
            <p>No alerts dispatched yet.</p>
            <p className="text-[11px] text-[#9A978B] mt-1">
              When breaking changes occur or you trigger a test alert, records will appear here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-xs">
              <thead className="border-b border-[#DCD8CB] text-[#6B675C] uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="pb-2">Timestamp</th>
                  <th className="pb-2">Channel</th>
                  <th className="pb-2">Recipient / Endpoint</th>
                  <th className="pb-2">Subject / Dependency</th>
                  <th className="pb-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCD8CB]">
                {data.history.map((item) => (
                  <tr key={item._id} className="hover:bg-[#F3F1EA]/50">
                    <td className="py-3 text-[#6B675C] whitespace-nowrap">
                      <TimeAgo date={item.createdAt} />
                    </td>
                    <td className="py-3 uppercase font-bold text-[10px] text-[#0D0D0C]">
                      {item.channel}
                    </td>
                    <td className="py-3 text-[#33312C] max-w-[200px] truncate">
                      {item.recipient}
                    </td>
                    <td className="py-3 text-[#0D0D0C] font-semibold">
                      {item.subject}
                    </td>
                    <td className="py-3">
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                          item.status === 'sent'
                            ? 'bg-[#1F5A3A]/15 text-[#1F5A3A]'
                            : 'bg-[#D8341B]/15 text-[#D8341B]'
                        }`}
                      >
                        {item.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
