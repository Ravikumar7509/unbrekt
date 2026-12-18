import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../shared/lib/api';
import { Button } from '../shared/ui/Button';
import { HeadingBackButton } from '../shared/ui/HeadingBackButton';
import { useToast } from '../shared/ui/useToast';
import { ArrowRight, Server, Globe, Code2, AlertCircle } from 'lucide-react';
import { BrandLogo } from '../shared/ui/BrandLogo';

export default function WelcomePage() {
  const navigate = useNavigate();
  const toast = useToast();

  const [step, setStep] = useState<1 | 2>(1);
  const [projectName, setProjectName] = useState('');
  const [serverName, setServerName] = useState('');
  const [serverUrl, setServerUrl] = useState('');
  const [serverType, setServerType] = useState<'mcp' | 'api' | 'openai'>('mcp');
  const [authToken, setAuthToken] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleFinish = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanProj = projectName.trim();
    const cleanUrl = serverUrl.trim();
    if (!cleanProj || !cleanUrl) {
      setFormError('Please provide both a project name and an endpoint URL.');
      return;
    }

    try {
      setSubmitting(true);

      const project = await api<{ _id: string; name: string }>('/projects', {
        method: 'POST',
        body: { name: cleanProj }
      });

      try {
        const depRes = await api<{ firstScan?: string; error?: string; changesCount?: number }>(
          `/projects/${project._id}/dependencies`,
          {
            method: 'POST',
            body: {
              name:
                serverName.trim() ||
                (serverType === 'api'
                  ? 'OpenAPI REST Endpoint'
                  : serverType === 'openai'
                  ? 'OpenAI Tools'
                  : 'MCP Server'),
              url: cleanUrl,
              type: serverType,
              authType: authToken.trim() ? 'bearer' : 'none',
              ...(authToken.trim() ? { authToken: authToken.trim() } : {})
            }
          }
        );

        if (depRes.firstScan === 'error') {
          toast.warning(
            `Project created, but the first scan failed: ${depRes.error || 'Could not reach the endpoint.'}`
          );
          navigate(`/app/projects/${project._id}`);
          return;
        }

        if ((depRes.changesCount ?? 0) > 0) {
          toast.warning(`Setup complete with ${depRes.changesCount} initial security warning(s).`);
        } else {
          toast.success(`Project "${cleanProj}" is live and baseline snapshot saved.`);
        }
        navigate(`/app/projects/${project._id}`);
      } catch (depErr: any) {
        toast.warning(
          `Project "${cleanProj}" created, but adding the endpoint failed: ${depErr?.message || 'Check your endpoint URL.'}`
        );
        navigate(`/app/projects/${project._id}`);
      }
    } catch (err: any) {
      setFormError(err?.message || 'Could not create project. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F3F1EA] text-[#0D0D0C] flex flex-col justify-center items-center p-4 sm:p-6 selection:bg-[#C8F031] selection:text-[#0D0D0C]">
      <h1 className="sr-only">Quick Setup</h1>
      <div className="mb-7">
        <BrandLogo size="lg" />
      </div>

      <div className="bg-white border border-[#DCD8CB] rounded-2xl max-w-lg w-full p-6 sm:p-8 shadow-xl space-y-5">
        {step === 1 ? (
          <HeadingBackButton fallback="/app" label="Back to Dashboard" />
        ) : (
          <HeadingBackButton onClick={() => setStep(1)} label="Back to Step 1" />
        )}

        <div className="flex items-center justify-between gap-2 text-xs text-[#6B675C] border-b border-[#DCD8CB] pb-4">
          <div className="flex items-center gap-2">
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center font-bold shrink-0 ${
                step === 1 ? 'bg-[#0D0D0C] text-[#C8F031]' : 'bg-[#1F5A3A] text-white'
              }`}
            >
              1
            </span>
            <span className={step === 1 ? 'font-bold text-[#0D0D0C]' : ''}>Name Project</span>
          </div>

          <div className="h-px flex-1 mx-2 bg-[#DCD8CB]" />

          <div className="flex items-center gap-2">
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center font-bold shrink-0 ${
                step === 2 ? 'bg-[#0D0D0C] text-[#C8F031]' : 'bg-[#F3F1EA] text-[#6B675C]'
              }`}
            >
              2
            </span>
            <span className={step === 2 ? 'font-bold text-[#0D0D0C]' : ''}>Connect Endpoint</span>
          </div>
        </div>

        {formError && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-[#FFF5F3] border border-[#D8341B]/30 text-xs text-[#D8341B] flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{formError}</span>
          </div>
        )}

        {step === 1 ? (
          <div className="space-y-5">
            <div className="space-y-1">
              <h2 className="text-xl font-extrabold font-sans text-[#0D0D0C]">
                Name your project
              </h2>
              <p className="text-xs text-[#6B675C] leading-relaxed">
                Group your AI agents, MCP servers, and OpenAPI / REST endpoints in one place.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0D0D0C] mb-1.5">
                Project Name
              </label>
              <input
                type="text"
                autoFocus
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="e.g. Support AI Agent, Billing Stack"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => navigate('/app')}
                className="text-xs font-medium text-[#6B675C] hover:text-[#0D0D0C] cursor-pointer"
              >
                Skip to Dashboard
              </button>

              <Button
                onClick={() => {
                  if (projectName.trim()) {
                    setFormError('');
                    setStep(2);
                  } else {
                    setFormError('Enter a project name first.');
                  }
                }}
              >
                <span>Next: Connect Endpoint</span>
                <ArrowRight className="w-4 h-4 ml-1.5" />
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleFinish} className="space-y-4">
            <div className="space-y-1">
              <h2 className="text-xl font-extrabold font-sans text-[#0D0D0C]">
                Connect your first endpoint
              </h2>
              <p className="text-xs text-[#6B675C] leading-relaxed">
                Choose MCP Server, OpenAPI / REST, or OpenAI tool schema.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'mcp' as const, label: 'MCP Server', icon: Server },
                { id: 'api' as const, label: 'OpenAPI / REST', icon: Globe },
                { id: 'openai' as const, label: 'OpenAI Tools', icon: Code2 }
              ].map((opt) => {
                const Icon = opt.icon;
                const active = serverType === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setServerType(opt.id)}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      active
                        ? 'bg-[#0D0D0C] text-white border-[#0D0D0C]'
                        : 'bg-[#FAF9F5] text-[#0D0D0C] border-[#DCD8CB] hover:border-[#0D0D0C]'
                    }`}
                  >
                    <Icon className={`w-4 h-4 mb-1 ${active ? 'text-[#C8F031]' : 'text-[#6B675C]'}`} />
                    <div className="text-xs font-bold">{opt.label}</div>
                  </button>
                );
              })}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0D0D0C] mb-1">
                Endpoint Name (Optional)
              </label>
              <input
                type="text"
                value={serverName}
                onChange={(e) => setServerName(e.target.value)}
                placeholder="e.g. GitHub MCP or Orders REST API"
                className="w-full px-3.5 py-2 text-xs rounded-xl border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0D0D0C] mb-1">
                {serverType === 'openai'
                  ? 'Tools URL or Inline JSON'
                  : serverType === 'api'
                  ? 'OpenAPI / Swagger JSON URL'
                  : 'MCP Endpoint URL'}
              </label>
              {serverType === 'openai' ? (
                <textarea
                  rows={3}
                  required
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder='https://api.example.com/tools.json or [{"type":"function","function":{"name":"lookup"}}]'
                  className="w-full px-3.5 py-2 text-xs font-mono rounded-xl border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C] resize-y"
                />
              ) : (
                <input
                  type="url"
                  required
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder={
                    serverType === 'api'
                      ? 'https://petstore3.swagger.io/api/v3/openapi.json'
                      : 'https://mcp.your-domain.com/mcp'
                  }
                  className="w-full px-3.5 py-2 text-xs font-mono rounded-xl border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
                />
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0D0D0C] mb-1">
                Bearer Token / API Key (Optional)
              </label>
              <input
                type="password"
                value={authToken}
                onChange={(e) => setAuthToken(e.target.value)}
                placeholder="Leave blank if endpoint is public"
                className="w-full px-3.5 py-2 text-xs rounded-xl border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
              />
            </div>

            <div className="flex items-center justify-end pt-2">
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Scanning Endpoint...' : 'Create & Scan Baseline'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
