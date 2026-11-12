import React, { useState } from 'react';
import { api } from '../../shared/lib/api';
import { useApi } from '../hooks/useApi';
import { useToast } from '../../shared/ui/useToast';
import {
  GitPullRequest,
  ShieldCheck,
  Lock,
  ExternalLink,
  AppWindow
} from 'lucide-react';
import { siteConfig } from '../../config/site';

interface IntegrationsTabProps {
  projectId: string;
  initialSlackWebhook?: string;
  initialGithubRepo?: string;
  initialGithubToken?: string;
  hasGithubToken?: boolean;
  initialGithubAuthMode?: 'pat' | 'app';
  initialGithubInstallationId?: number;
  callerRole?: 'owner' | 'admin' | 'editor' | 'viewer';
  onUpdate: () => void;
}

export default function IntegrationsTab({
  projectId,
  initialSlackWebhook = '',
  initialGithubRepo = '',
  initialGithubToken = '',
  hasGithubToken = false,
  initialGithubAuthMode = 'pat',
  initialGithubInstallationId,
  callerRole = 'owner',
  onUpdate
}: IntegrationsTabProps) {
  const toast = useToast();
  const canManageIntegrations = callerRole === 'owner' || callerRole === 'admin';
  const { data: githubAppStatus } = useApi<{
    configured: boolean;
    slug: string;
    installUrl: string | null;
  }>('/projects/github-app/status');

  const [slackDraft, setSlackDraft] = useState<string | null>(null);
  const [githubRepoDraft, setGithubRepoDraft] = useState<string | null>(null);
  const [githubTokenDraft, setGithubTokenDraft] = useState<string | null>(null);
  const [installIdDraft, setInstallIdDraft] = useState<string | null>(null);

  const slackWebhook = slackDraft ?? initialSlackWebhook;
  const githubRepo = githubRepoDraft ?? initialGithubRepo;
  const githubToken = githubTokenDraft ?? initialGithubToken;
  const installationIdInput =
    installIdDraft ?? (initialGithubInstallationId ? String(initialGithubInstallationId) : '');

  const setSlackWebhook = (val: string) => setSlackDraft(val);
  const setGithubRepo = (val: string) => setGithubRepoDraft(val);
  const setGithubToken = (val: string) => setGithubTokenDraft(val);

  const [saving, setSaving] = useState(false);
  const [connectingApp, setConnectingApp] = useState(false);
  const [launchingInstall, setLaunchingInstall] = useState(false);
  const [testingSlack, setTestingSlack] = useState(false);

  const handleInstallGithubApp = async () => {
    if (!canManageIntegrations) return;
    try {
      setLaunchingInstall(true);
      const data = await api<{ installUrl: string }>(`/projects/${projectId}/github-app/install-url`);
      if (data?.installUrl) {
        window.open(data.installUrl, '_blank', 'noopener,noreferrer');
      } else if (githubAppStatus?.installUrl) {
        window.open(githubAppStatus.installUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err: any) {
      if (githubAppStatus?.installUrl) {
        window.open(githubAppStatus.installUrl, '_blank', 'noopener,noreferrer');
      } else {
        toast.error(err?.message || 'Unable to launch GitHub App installer.');
      }
    } finally {
      setLaunchingInstall(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageIntegrations) return;
    setSaving(true);

    try {
      await api(`/projects/${projectId}/integrations`, {
        method: 'PATCH',
        body: {
          slackWebhookUrl: slackWebhook,
          githubRepo: githubRepo,
          githubToken: githubToken
        }
      });

      setSlackDraft(null);
      setGithubRepoDraft(null);
      setGithubTokenDraft(null);
      toast.success('Project integrations saved.');
      onUpdate();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save integrations.');
    } finally {
      setSaving(false);
    }
  };

  const handleConnectGithubApp = async () => {
    if (!canManageIntegrations) return;
    const trimmed = installationIdInput.trim();
    if (!/^\d+$/.test(trimmed)) {
      toast.error('Enter the numeric GitHub App Installation ID (found at the end of github.com/settings/installations/<ID>).');
      return;
    }

    try {
      setConnectingApp(true);
      await api(`/projects/${projectId}/github-app/connect`, {
        method: 'POST',
        body: { installationId: Number(trimmed), authMode: 'app' }
      });
      setInstallIdDraft(null);
      toast.success(`Connected GitHub App installation #${trimmed}. Scoped short-lived tokens are now active.`);
      onUpdate();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to verify GitHub App installation ID.');
    } finally {
      setConnectingApp(false);
    }
  };

  const handleSwitchToPat = async () => {
    if (!canManageIntegrations) return;
    try {
      setConnectingApp(true);
      await api(`/projects/${projectId}/github-app/connect`, {
        method: 'POST',
        body: { authMode: 'pat' }
      });
      toast.success('Switched project GitHub auth mode back to Project PAT.');
      onUpdate();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to switch GitHub auth mode.');
    } finally {
      setConnectingApp(false);
    }
  };

  const handleTestSlack = async () => {
    if (!slackWebhook) return;
    setTestingSlack(true);

    try {
      const data = await api<{ success: boolean; message: string }>(`/projects/${projectId}/test-slack`, {
        method: 'POST',
        body: { slackWebhookUrl: slackWebhook }
      });

      toast.success(data.message || 'Slack webhook test dispatched.');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to dispatch Slack webhook test.');
    } finally {
      setTestingSlack(false);
    }
  };

  return (
    <div className="space-y-8">
      {!canManageIntegrations && (
        <div className="p-3.5 rounded-xl border border-[#DCD8CB] bg-[#FAF9F5] text-xs font-mono text-[#6B675C]">
          Workspace role is <strong className="uppercase text-[#0D0D0C]">{callerRole}</strong>. Only project owners or admins can modify webhooks, GitHub App bindings, or PAT credentials.
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* Slack Integration Card */}
        <div className="p-5 sm:p-6 rounded-2xl border border-[#DCD8CB] bg-white shadow-sm space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-[#1F5A3A] shrink-0" />
                <h2 className="font-extrabold text-base uppercase tracking-tight text-[#0D0D0C] font-sans">
                  Slack Drift Alerting
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-[#6B675C] mt-1">
                Receive automated breaking schema drift alerts, tool-poisoning security warnings, and blast radius reports directly in your Slack channel.
              </p>
            </div>
            <span className="font-mono text-[10px] uppercase font-bold tracking-wider px-2.5 py-0.5 rounded bg-[#ECE9DF] text-[#6B675C] whitespace-nowrap shrink-0">
              Webhook
            </span>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-mono uppercase tracking-wider text-[#6B675C]">
              Incoming Webhook URL
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                inputMode="url"
                value={slackWebhook}
                onChange={(e) => setSlackWebhook(e.target.value)}
                placeholder="https://hooks.slack.com/services/T000/B000/XXXX"
                className="min-w-0 grow px-3.5 py-2.5 rounded-lg border border-[#DCD8CB] font-mono text-xs focus:outline-none focus:border-[#0D0D0C] bg-[#FAF9F5]"
              />
              <button
                type="button"
                disabled={!slackWebhook || testingSlack}
                onClick={handleTestSlack}
                className="px-4 py-2.5 rounded-lg border border-[#DCD8CB] font-mono text-xs font-bold text-[#0D0D0C] hover:bg-[#C8F031] hover:border-[#0D0D0C] transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                {testingSlack ? 'Sending...' : 'Test Webhook'}
              </button>
            </div>
            {slackWebhook.includes('••••') && (
              <p className="text-[11px] font-mono text-[#1F5A3A]">
                Existing webhook is encrypted on the server. Leave as-is to keep it, or paste a new webhook URL to update.
              </p>
            )}
          </div>
        </div>

        {/* GitHub Integration Card */}
        <div className="p-5 sm:p-6 rounded-2xl border border-[#DCD8CB] bg-white shadow-sm space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 min-w-0">
                <GitPullRequest className="w-4 h-4 text-[#0D0D0C] shrink-0" />
                <h2 className="font-extrabold text-base uppercase tracking-tight text-[#0D0D0C] font-sans">
                  GitHub Remediation &amp; PR Generator
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-[#6B675C] mt-1">
                When upstream tool contracts mutate, {siteConfig.name} generates multi-file remediation PRs (<code className="text-[#0D0D0C]">.mcp.json</code>, <code className="text-[#0D0D0C]">.d.ts</code>, <code className="text-[#0D0D0C]">security-quarantine.json</code>, <code className="text-[#0D0D0C]">@unbrekt-sync</code>, and <code className="text-[#0D0D0C]">.patch</code>) plus opt-in GitHub agent discovery.
              </p>
            </div>
            <span className="font-mono text-[10px] uppercase font-bold tracking-wider px-2.5 py-0.5 rounded bg-[#C8F031] text-[#0D0D0C] whitespace-nowrap shrink-0">
              Multi-File PRs
            </span>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-mono uppercase tracking-wider text-[#6B675C]">
              Target GitHub Repository (owner/repo)
            </label>
            <input
              type="text"
              value={githubRepo}
              onChange={(e) => setGithubRepo(e.target.value)}
              placeholder="e.g. acme-corp/agent-service"
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD8CB] font-mono text-xs focus:outline-none focus:border-[#0D0D0C] bg-[#FAF9F5]"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-mono uppercase tracking-wider text-[#6B675C] truncate min-w-0">
                Project GitHub Personal Access Token (Optional PAT)
              </label>
              {(hasGithubToken || githubToken.includes('••••')) && (
                <button
                  type="button"
                  onClick={() => setGithubToken('')}
                  className="text-[11px] font-mono font-bold text-[#D8341B] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                >
                  Clear Token
                </button>
              )}
            </div>
            <input
              type="password"
              autoComplete="off"
              value={githubToken}
              onChange={(e) => setGithubToken(e.target.value)}
              placeholder="github_pat_... or ghp_... (optional for private repos & live PRs)"
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD8CB] font-mono text-xs focus:outline-none focus:border-[#0D0D0C] bg-[#FAF9F5]"
            />
            {githubToken.includes('••••') ? (
              <p className="text-[11px] font-mono text-[#1F5A3A] flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Token saved. Leave blank to keep it, paste a new one to replace it, or click Clear Token.
                </span>
              </p>
            ) : (
              <p className="text-[11px] font-mono text-[#6B675C] leading-relaxed">
                GitHub Sign-In stays read-only. Supplying a fine-grained Personal Access Token here (for this repo only) is optional and stored encrypted for private repo discovery and automated Pull Requests.
              </p>
            )}
          </div>

          {/* GitHub App Installation Section */}
          <div className="p-4 rounded-xl bg-[#FAF9F5] border border-[#DCD8CB] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <AppWindow className="w-4 h-4 text-[#1F5A3A] shrink-0" />
                <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#0D0D0C] truncate">
                  GitHub App Installation (Recommended for Orgs)
                </span>
              </div>
              {initialGithubAuthMode === 'app' && initialGithubInstallationId ? (
                <span className="px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase bg-[#E3EFE7] text-[#1F5A3A] border border-[#1F5A3A]/30 whitespace-nowrap shrink-0">
                  Connected · App #{initialGithubInstallationId}
                </span>
              ) : (
                <span className="font-mono text-[11px] text-[#6B675C] whitespace-nowrap shrink-0">
                  Not connected
                </span>
              )}
            </div>

            <p className="text-[11px] font-mono text-[#6B675C] leading-relaxed">
              Use short-lived GitHub App tokens with automatic expiry instead of long-lived Personal Access Tokens.
              {!githubAppStatus?.configured && (
                <> Server admin can enable one-click installs by setting <code className="text-[#0D0D0C]">GITHUB_APP_ID</code> and <code className="text-[#0D0D0C]">GITHUB_APP_PRIVATE_KEY</code>.</>
              )}
            </p>

            <div className="flex flex-col lg:flex-row lg:items-center gap-2">
              {githubAppStatus?.installUrl && (
                <button
                  type="button"
                  disabled={!canManageIntegrations || launchingInstall}
                  onClick={handleInstallGithubApp}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#DCD8CB] bg-white hover:border-[#0D0D0C] font-mono text-xs font-bold text-[#0D0D0C] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <span>{launchingInstall ? 'Preparing...' : 'Install GitHub App'}</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </button>
              )}

              <input
                type="text"
                inputMode="numeric"
                disabled={!canManageIntegrations}
                value={installationIdInput}
                onChange={(e) => setInstallIdDraft(e.target.value)}
                placeholder="Installation ID (e.g. 58291042)"
                className="min-w-0 flex-1 px-3 py-2 rounded-lg border border-[#DCD8CB] bg-white font-mono text-xs text-[#0D0D0C] disabled:opacity-60"
              />

              <div className="flex items-center gap-2 shrink-0 flex-nowrap">
                <button
                  type="button"
                  disabled={!canManageIntegrations || connectingApp}
                  onClick={handleConnectGithubApp}
                  className="px-4 py-2 rounded-lg bg-[#0D0D0C] text-[#C8F031] font-mono text-xs font-bold uppercase tracking-wider disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {connectingApp ? 'Verifying...' : 'Bind GitHub App'}
                </button>

                {initialGithubAuthMode === 'app' && (
                  <button
                    type="button"
                    disabled={!canManageIntegrations || connectingApp}
                    onClick={handleSwitchToPat}
                    className="px-3 py-2 rounded-lg border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] font-mono text-xs font-semibold text-[#6B675C] disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Use PAT
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#FAF9F5] border border-[#DCD8CB] flex items-center gap-2 text-xs font-mono text-[#6B675C]">
            <ShieldCheck className="w-4 h-4 text-[#1F5A3A] shrink-0" />
            <span>Non-destructive workflow: commits only to a new remediation branch, or returns copyable diff previews when no token is configured.</span>
          </div>
        </div>

        {/* Save Bar */}
        <div className="flex items-center justify-end gap-3">
          <button
            type="submit"
            disabled={saving || !canManageIntegrations}
            className="px-6 py-2.5 rounded-lg bg-[#0D0D0C] text-[#F3F1EA] hover:bg-[#C8F031] hover:text-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider transition-colors disabled:opacity-50 cursor-pointer shadow-xs whitespace-nowrap"
          >
            {saving ? 'Saving...' : 'Save Integrations'}
          </button>
        </div>
      </form>
    </div>
  );
}
