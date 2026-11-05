import React, { useState } from 'react';
import { api } from '../../shared/lib/api';
import { ErrorBox } from '../components/ErrorBox';
import { 
  GitPullRequest, 
  Check, 
  AlertCircle, 
  ShieldCheck, 
  CheckCircle2 
} from 'lucide-react';
import { siteConfig } from '../../config/site';

interface IntegrationsTabProps {
  projectId: string;
  initialSlackWebhook?: string;
  initialGithubRepo?: string;
  onUpdate: () => void;
}

export default function IntegrationsTab({
  projectId,
  initialSlackWebhook = '',
  initialGithubRepo = '',
  onUpdate
}: IntegrationsTabProps) {
  const [slackWebhook, setSlackWebhook] = useState(initialSlackWebhook);
  const [githubRepo, setGithubRepo] = useState(initialGithubRepo);
  
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [testingSlack, setTestingSlack] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(false);

    try {
      await api(`/projects/${projectId}/integrations`, {
        method: 'PATCH',
        body: {
          slackWebhookUrl: slackWebhook,
          githubRepo: githubRepo
        }
      });

      setSaveSuccess(true);
      onUpdate();
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err: any) {
      setSaveError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleTestSlack = async () => {
    if (!slackWebhook) return;
    setTestingSlack(true);
    setTestResult(null);

    try {
      const data = await api<{ success: boolean; message: string }>(`/projects/${projectId}/test-slack`, {
        method: 'POST',
        body: { slackWebhookUrl: slackWebhook }
      });

      setTestResult({ success: true, message: data.message });
    } catch (err: any) {
      setTestResult({ success: false, message: err.message });
    } finally {
      setTestingSlack(false);
    }
  };

  return (
    <div className="space-y-8">
      {saveError && <ErrorBox message={saveError} />}

      <form onSubmit={handleSave} className="space-y-6">
        {/* Slack Integration Card */}
        <div className="p-6 rounded-2xl border border-[#DCD8CB] bg-white shadow-sm space-y-4">
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#1F5A3A]" />
                <h3 className="font-extrabold text-base uppercase tracking-tight text-[#0D0D0C] font-sans">
                  Slack Drift Alerting
                </h3>
              </div>
              <p className="text-xs sm:text-sm text-[#6B675C] mt-1">
                Receive real-time breaking schema drift alerts and blast radius reports directly in your Slack channel.
              </p>
            </div>
            <span className="font-mono text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-[#ECE9DF] text-[#6B675C]">
              Webhook
            </span>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-mono uppercase tracking-wider text-[#6B675C]">
              Incoming Webhook URL
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={slackWebhook}
                onChange={(e) => setSlackWebhook(e.target.value)}
                placeholder="https://hooks.slack.com/services/T000/B000/XXXX"
                className="grow px-3.5 py-2.5 rounded-lg border border-[#DCD8CB] font-mono text-xs focus:outline-none focus:border-[#0D0D0C] bg-[#FAF9F5]"
              />
              <button
                type="button"
                disabled={!slackWebhook || testingSlack}
                onClick={handleTestSlack}
                className="px-4 py-2.5 rounded-lg border border-[#DCD8CB] font-mono text-xs font-bold text-[#0D0D0C] hover:bg-[#C8F031] hover:border-[#0D0D0C] transition-colors disabled:opacity-50 cursor-pointer shrink-0"
              >
                {testingSlack ? 'Sending...' : 'Test Webhook'}
              </button>
            </div>
          </div>

          {testResult && (
            <div
              className={`p-3 rounded-lg text-xs font-mono flex items-center gap-2 ${
                testResult.success
                  ? 'bg-[#DDF2E8] text-[#1F5A3A] border border-[#2E7D4F]/30'
                  : 'bg-[#FDE7E2] text-[#D8341B] border border-[#D8341B]/30'
              }`}
            >
              {testResult.success ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{testResult.message}</span>
            </div>
          )}
        </div>

        {/* GitHub Integration Card */}
        <div className="p-6 rounded-2xl border border-[#DCD8CB] bg-white shadow-sm space-y-4">
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-2">
                <GitPullRequest className="w-4 h-4 text-[#0D0D0C]" />
                <h3 className="font-extrabold text-base uppercase tracking-tight text-[#0D0D0C] font-sans">
                  GitHub Automated PR Generator
                </h3>
              </div>
              <p className="text-xs sm:text-sm text-[#6B675C] mt-1">
                When upstream tool contracts mutate, {siteConfig.name} generates unified diff patches and opens automated Pull Requests.
              </p>
            </div>
            <span className="font-mono text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-[#C8F031] text-[#0D0D0C]">
              Active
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

          <div className="p-3.5 rounded-xl bg-[#FAF9F5] border border-[#DCD8CB] flex items-center justify-between text-xs font-mono text-[#6B675C]">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#1F5A3A]" />
              <span>Read-only PR workflow: creates non-destructive branch patches only</span>
            </div>
          </div>
        </div>

        {/* Save Bar */}
        <div className="flex items-center justify-end gap-3">
          {saveSuccess && (
            <span className="text-xs font-mono text-[#1F5A3A] flex items-center gap-1">
              <Check className="w-3.5 h-3.5" /> Saved successfully
            </span>
          )}
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 rounded-lg bg-[#0D0D0C] text-[#F3F1EA] hover:bg-[#C8F031] hover:text-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider transition-colors disabled:opacity-50 cursor-pointer shadow-xs"
          >
            {saving ? 'Saving...' : 'Save Integrations'}
          </button>
        </div>
      </form>
    </div>
  );
}
