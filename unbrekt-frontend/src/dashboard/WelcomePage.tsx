import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../shared/lib/api';
import { Button } from '../shared/ui/Button';
import { HeadingBackButton } from '../shared/ui/HeadingBackButton';
import { useToast } from '../shared/ui/useToast';
import { ArrowRight } from 'lucide-react';
import { BrandLogo } from '../shared/ui/BrandLogo';

export default function WelcomePage() {
  const navigate = useNavigate();
  const toast = useToast();

  const [step, setStep] = useState<1 | 2>(1);
  const [projectName, setProjectName] = useState('Production AI Agent');
  const [serverName, setServerName] = useState('');
  const [serverUrl, setServerUrl] = useState('');
  const [serverType, setServerType] = useState<'mcp' | 'openai' | 'api'>('mcp');
  const [authToken, setAuthToken] = useState('');

  const [submitting, setSubmitting] = useState(false);

  const handleFinish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectName.trim() || !serverUrl.trim()) return;

    try {
      setSubmitting(true);

      // Step 1: Create project
      const project = await api<{ _id: string; name: string }>('/projects', {
        method: 'POST',
        body: { name: projectName.trim() }
      });

      // Step 2: Register dependency & baseline snapshot
      await api(`/projects/${project._id}/dependencies`, {
        method: 'POST',
        body: {
          name: serverName.trim() || 'Primary MCP Server',
          url: serverUrl.trim(),
          type: serverType,
          authToken: authToken.trim() || undefined
        }
      });

      toast.success(`Project "${projectName.trim()}" initialized.`);
      // Redirect to overview
      navigate('/app');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to initialize project.');
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F3F1EA] text-[#0D0D0C] flex flex-col justify-center items-center p-4 sm:p-6 selection:bg-[#C8F031] selection:text-[#0D0D0C]">
      <h1 className="sr-only">Workspace Quick Setup Wizard</h1>
      {/* Brand logo */}
      <div className="mb-8">
        <BrandLogo size="lg" />
      </div>

      <div className="bg-white border border-[#DCD8CB] rounded-2xl max-w-lg w-full p-6 sm:p-8 shadow-xl space-y-5">
        {step === 1 ? (
          <HeadingBackButton fallback="/app" label="Back to console" />
        ) : (
          <HeadingBackButton onClick={() => setStep(1)} label="Back to step 1" />
        )}

        {/* Step indicator */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[#6B675C] border-b border-[#DCD8CB] pb-4">
          <div className="flex items-center gap-2 whitespace-nowrap">
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center font-bold shrink-0 ${
                step === 1 ? 'bg-[#0D0D0C] text-[#C8F031]' : 'bg-[#1F5A3A] text-white'
              }`}
            >
              1
            </span>
            <span className={step === 1 ? 'font-bold text-[#0D0D0C]' : ''}>Create Project</span>
          </div>

          <div className="h-px w-6 sm:w-8 bg-[#DCD8CB] hidden sm:block" />

          <div className="flex items-center gap-2 whitespace-nowrap">
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center font-bold shrink-0 ${
                step === 2 ? 'bg-[#0D0D0C] text-[#C8F031]' : 'bg-[#F3F1EA] text-[#6B675C]'
              }`}
            >
              2
            </span>
            <span className={step === 2 ? 'font-bold text-[#0D0D0C]' : ''}>Connect MCP Server</span>
          </div>
        </div>

        {/* Step 1: Project Name */}
        {step === 1 ? (
          <div className="space-y-5 animate-in fade-in">
            <div className="space-y-1 min-w-0">
              <h2 className="text-xl font-bold font-sans uppercase tracking-tight text-[#0D0D0C]">
                Name Your First Project
              </h2>
              <p className="text-xs font-mono text-[#6B675C] leading-relaxed">
                A project groups your AI agents, MCP dependencies, and automated schema drift alerts together.
              </p>
            </div>

            <div>
              <label className="block text-[11px] font-mono uppercase text-[#6B675C] mb-1.5 font-bold">
                Project Name
              </label>
              <input
                type="text"
                autoFocus
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="e.g. Customer Support Agent, Coding Assistant"
                className="w-full px-3.5 py-2.5 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => navigate('/app')}
                className="text-xs font-mono text-[#6B675C] hover:text-[#0D0D0C] cursor-pointer"
              >
                Skip to Dashboard
              </button>

              <Button
                onClick={() => {
                  if (projectName.trim()) setStep(2);
                }}
                disabled={!projectName.trim()}
              >
                <span>Next: Add MCP Server</span>
                <ArrowRight className="w-4 h-4 ml-1.5" />
              </Button>
            </div>
          </div>
        ) : (
          /* Step 2: MCP Server */
          <form onSubmit={handleFinish} className="space-y-5 animate-in fade-in">
            <div className="space-y-1 min-w-0">
              <h2 className="text-xl font-bold font-sans uppercase tracking-tight text-[#0D0D0C]">
                Connect Your First MCP Server
              </h2>
              <p className="text-xs font-mono text-[#6B675C] leading-relaxed">
                Provide your MCP Streamable HTTP / SSE URL, OpenAPI JSON URL, or OpenAI tool schema to create your baseline snapshot and run initial security checks.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-mono uppercase text-[#6B675C] mb-1 font-bold">
                  Server Name
                </label>
                <input
                  type="text"
                  value={serverName}
                  onChange={(e) => setServerName(e.target.value)}
                  placeholder="e.g. GitHub MCP Server, Postgres Tools"
                  className="w-full px-3.5 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase text-[#6B675C] mb-1 font-bold">
                  Protocol Type
                </label>
                <select
                  value={serverType}
                  onChange={(e) => setServerType(e.target.value as any)}
                  className="w-full px-3.5 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden cursor-pointer"
                >
                  <option value="mcp">MCP Server (Streamable HTTP JSON / SSE &amp; /sse)</option>
                  <option value="openai">OpenAI Tools (JSON Array / GET URL)</option>
                  <option value="api">OpenAPI 3.0 REST Contract (JSON)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase text-[#6B675C] mb-1 font-bold">
                  {serverType === 'openai' ? 'Endpoint URL or Inline JSON Schema' : 'Endpoint URL'}
                </label>
                {serverType === 'openai' ? (
                  <textarea
                    rows={3}
                    required
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    placeholder='https://api.example.com/tools.json or [{"type":"function","function":{"name":"lookup"}}]'
                    className="w-full px-3.5 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C] resize-y"
                  />
                ) : (
                  <input
                    type="url"
                    required
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    placeholder="https://mcp.your-domain.com/mcp"
                    className="w-full px-3.5 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
                  />
                )}
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase text-[#6B675C] mb-1 font-bold">
                  Authorization Header / Token (Optional)
                </label>
                <input
                  type="password"
                  value={authToken}
                  onChange={(e) => setAuthToken(e.target.value)}
                  placeholder="Bearer token or API key (optional, stored encrypted)"
                  className="w-full px-3.5 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end pt-2">
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Connecting & Scanning...' : 'Complete Setup & Launch'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
