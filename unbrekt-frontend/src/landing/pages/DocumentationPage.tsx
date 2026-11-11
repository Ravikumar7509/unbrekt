import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  Terminal,
  Cpu,
  ShieldAlert,
  Bell,
  Lock,
  Layers,
  AlertTriangle
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { siteConfig } from '../../config/site';
import { BrandLogo } from '../../shared/ui/BrandLogo';
import Footer from '../components/Footer';

interface CopyBlockProps {
  title: string;
  code: string;
  id: string;
  copiedId: string | null;
  onCopy: (id: string, text: string) => void;
}

function CopyCodeBlock({ title, code, id, copiedId, onCopy }: CopyBlockProps) {
  const isCopied = copiedId === id;
  return (
    <div className="rounded-xl bg-[#0D0D0C] border border-[#2A2B31] overflow-hidden font-mono text-xs shadow-sm">
      <div className="px-4 py-2.5 bg-[#161618] border-b border-[#2A2B31] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2.5 h-2.5 rounded-full bg-[#FF5F56]" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#FFBD2E]" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#27C93F]" />
          <span className="text-[11px] text-[#77746A] ml-1 truncate">{title}</span>
        </div>
        <button
          type="button"
          onClick={() => onCopy(id, code)}
          className="px-2.5 py-1 rounded bg-[#1C1D24] hover:bg-[#2A2B31] text-[#C9C6BA] text-[11px] inline-flex items-center gap-1.5 transition-colors border border-[#2A2B31] cursor-pointer shrink-0"
        >
          {isCopied ? <Check className="w-3 h-3 text-[#C8F031]" /> : <Copy className="w-3 h-3" />}
          <span>{isCopied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-4 text-[#C9C6BA] overflow-x-auto leading-relaxed whitespace-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
}

const tocSections = [
  { id: 'quickstart', label: '01. Quickstart' },
  { id: 'protocols', label: '02. Supported Protocols' },
  { id: 'cli', label: '03. CLI Scanner & Diff' },
  { id: 'risk-engine', label: '04. Drift & Risk Engine' },
  { id: 'alerts', label: '05. Schedules & Alerts' },
  { id: 'security-scope', label: '06. Read-Only Boundaries' }
];

const riskRows = [
  {
    kind: 'tool_removed',
    severity: 'CRITICAL',
    badgeClass: 'bg-[#FDE7E2] text-[#D8341B] border-[#D8341B]/30',
    confidence: '98%',
    trigger: 'Previously registered tool is missing from upstream schema response'
  },
  {
    kind: 'required_param_added',
    severity: 'HIGH',
    badgeClass: 'bg-[#FBEBDD] text-[#C2570C] border-[#C2570C]/30',
    confidence: '98%',
    trigger: 'New required parameter added, or an optional parameter became required'
  },
  {
    kind: 'param_type_changed',
    severity: 'HIGH',
    badgeClass: 'bg-[#FBEBDD] text-[#C2570C] border-[#C2570C]/30',
    confidence: '98%',
    trigger: 'Existing inputSchema property type mutated (e.g. string to integer)'
  },
  {
    kind: 'param_removed',
    severity: 'MEDIUM',
    badgeClass: 'bg-[#F6EFCF] text-[#8A6D00] border-[#8A6D00]/30',
    confidence: '98%',
    trigger: 'Parameter key removed from tool inputSchema.properties'
  },
  {
    kind: 'tool_added',
    severity: 'LOW',
    badgeClass: 'bg-[#E8EAEC] text-[#55606B] border-[#55606B]/30',
    confidence: '98%',
    trigger: 'New tool discovered on endpoint'
  },
  {
    kind: 'schema_modified',
    severity: 'LOW',
    badgeClass: 'bg-[#E8EAEC] text-[#55606B] border-[#55606B]/30',
    confidence: '98%',
    trigger: 'New optional parameter added without breaking existing callers'
  },
  {
    kind: 'description_changed',
    severity: 'LOW',
    badgeClass: 'bg-[#E8EAEC] text-[#55606B] border-[#55606B]/30',
    confidence: '85%',
    trigger: 'Tool description text changed (monitored for prompt/semantic drift)'
  }
];

const planCadenceRows = [
  { plan: 'Free', projects: '1', dependencies: '3', cadence: 'Daily (24 hours)' },
  { plan: 'Developer', projects: '5', dependencies: '20', cadence: 'Hourly (60 min)' },
  { plan: 'Team', projects: '20', dependencies: '100', cadence: 'Every 15 min' },
  { plan: 'Pro', projects: '100', dependencies: '500', cadence: 'Every 5 min' },
  { plan: 'Enterprise', projects: 'Custom', dependencies: 'Custom', cadence: 'Every 5 min' }
];

/** Product Documentation Screen detailing setup, supported protocols, CLI usage, and drift engine rules. */
export default function DocumentationPage() {
  const { isLoggedIn } = useAuth();
  const location = useLocation();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const initialHashId = location.hash.replace(/^#/, '');
  const [activeSectionId, setActiveSectionId] = useState<string>(
    tocSections.some((s) => s.id === initialHashId) ? initialHashId : tocSections[0].id
  );
  const clickLockUntilRef = useRef<number>(0);

  useEffect(() => {
    if (location.hash) {
      const targetId = location.hash.replace(/^#/, '');
      const el = document.getElementById(targetId);
      if (el) {
        clickLockUntilRef.current = Date.now() + 700;
        setTimeout(() => {
          if (tocSections.some((s) => s.id === targetId)) {
            setActiveSectionId(targetId);
          }
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
      }
    } else {
      window.scrollTo({ top: 0 });
    }
  }, [location.hash]);

  useEffect(() => {
    const handleScroll = () => {
      if (Date.now() < clickLockUntilRef.current) return;

      const atBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 40;
      if (atBottom) {
        setActiveSectionId(tocSections[tocSections.length - 1].id);
        return;
      }

      let currentId = tocSections[0].id;
      for (const item of tocSections) {
        const el = document.getElementById(item.id);
        if (el && el.getBoundingClientRect().top <= 160) {
          currentId = item.id;
        }
      }
      setActiveSectionId(currentId);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const mcpRpcExample = `// Outbound POST request sent by ${siteConfig.name} to MCP endpoints
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/list",
  "params": {}
}

// Accepted response shape
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "tools": [
      {
        "name": "create_issue",
        "description": "Create a repository issue",
        "inputSchema": {
          "type": "object",
          "properties": {
            "title": { "type": "string" },
            "repository_id": { "type": "string" }
          },
          "required": ["title", "repository_id"]
        }
      }
    ]
  }
}`;

  const cliUsageExample = `# 1. Scan an MCP server and export a baseline schema snapshot
unbrekt scan https://mcp.example.com/rpc --type mcp --token YOUR_BEARER_TOKEN --out baseline.json

# 2. Scan an OpenAI function calling schema or REST/OpenAPI endpoint
unbrekt scan https://api.example.com/openapi.json --type api --out api-baseline.json
unbrekt scan https://api.example.com/tools.json --type openai --out openai-baseline.json

# 3. Compare two snapshots and fail CI builds on CRITICAL or HIGH drift
unbrekt diff baseline.json current.json --fail-on-breaking`;

  const ciWorkflowExample = `# Example GitHub Actions schema contract gate
name: Schema Drift Check
on: [pull_request]

jobs:
  unbrekt-check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
      - run: node packages/cli/bin/unbrekt.js scan \${{ secrets.MCP_ENDPOINT_URL }} --token \${{ secrets.MCP_TOKEN }} --out current.json
      - run: node packages/cli/bin/unbrekt.js diff baseline.json current.json --fail-on-breaking`;

  return (
    <div className="min-h-screen bg-[#F3F1EA] text-[#0D0D0C] selection:bg-[#C8F031] selection:text-[#0D0D0C] flex flex-col">
      {/* Sticky Documentation Navbar */}
      <header className="sticky top-0 z-40 bg-[#F3F1EA]/90 backdrop-blur-md border-b border-[#DCD8CB]">
        <div className="max-w-7xl mx-auto px-6 h-[62px] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link to="/" className="inline-flex group">
              <BrandLogo size="md" />
            </Link>
            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded bg-white border border-[#DCD8CB] font-mono text-[11px] font-semibold text-[#6B675C] uppercase tracking-wider">
              Docs
            </span>
          </div>

          <div className="flex items-center gap-4">
            <Link
              to={isLoggedIn ? '/app' : '/'}
              className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-[#6B675C] hover:text-[#0D0D0C] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Home</span>
            </Link>
            {!isLoggedIn && (
              <Link
                to="/signup"
                className="inline-flex items-center gap-1.5 rounded-md py-2 px-3.5 bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] text-xs font-bold font-mono uppercase tracking-wider transition-colors"
              >
                <span>Start free</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Layout */}
      <div className="flex-1 max-w-7xl w-full mx-auto px-6 py-10 lg:py-14 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
        {/* Left Sticky Navigation */}
        <aside className="lg:col-span-3">
          <div className="lg:sticky lg:top-24 rounded-xl border border-[#DCD8CB] bg-white p-5 shadow-2xs space-y-4">
            <div className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-[#0D0D0C]">
              <BookOpen className="w-3.5 h-3.5 text-[#1F5A3A]" />
              <span>Documentation</span>
            </div>
            <nav className="flex flex-wrap lg:flex-col gap-1.5">
              {tocSections.map((item) => {
                const isActive = activeSectionId === item.id;
                return (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    onClick={() => {
                      clickLockUntilRef.current = Date.now() + 700;
                      setActiveSectionId(item.id);
                    }}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-mono transition-colors ${
                      isActive
                        ? 'bg-[#F3F1EA] text-[#0D0D0C] font-medium'
                        : 'text-[#6B675C] hover:text-[#0D0D0C] hover:bg-[#F3F1EA]'
                    }`}
                  >
                    {item.label}
                  </a>
                );
              })}
            </nav>
            <div className="pt-3 border-t border-[#DCD8CB] space-y-2">
              <div className="text-[11px] font-mono text-[#6B675C]">
                Need endpoint onboarding help?
              </div>
              <Link
                to={isLoggedIn ? '/app/support' : '/#contact'}
                className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-[#1F5A3A] hover:underline"
              >
                <span>Contact Engineering</span>
                <ArrowRight className="w-3 h-3" />
              </Link>
            </div>
          </div>
        </aside>

        {/* Right Documentation Article */}
        <main className="lg:col-span-9 space-y-10 min-w-0">
          {/* Hero Card */}
          <section className="rounded-xl border border-[#DCD8CB] bg-white p-6 sm:p-10 shadow-sm">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#E3EFE7] border border-[#1F5A3A]/20 text-[11px] font-mono font-bold uppercase tracking-wider text-[#1F5A3A] mb-4">
              <Layers className="w-3.5 h-3.5" />
              <span>Platform Reference</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight font-sans text-[#0D0D0C] mb-3">
              {siteConfig.name} Documentation
            </h1>
            <p className="text-sm sm:text-base text-[#6B675C] leading-relaxed max-w-2xl">
              Learn how to connect MCP servers, OpenAI tool schemas, and REST APIs, detect breaking contract mutations before production agents fail, and enforce schema gates with the Unbrekt CLI.
            </p>
          </section>

          {/* 01. Quickstart */}
          <section id="quickstart" className="scroll-mt-24 rounded-xl border border-[#DCD8CB] bg-white p-6 sm:p-8 shadow-2xs space-y-5">
            <div className="space-y-1">
              <div className="font-mono text-xs font-bold uppercase tracking-wider text-[#1F5A3A]">01 · Quickstart</div>
              <h2 className="text-2xl font-extrabold tracking-tight text-[#0D0D0C] font-sans">
                Start monitoring in 3 steps
              </h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] space-y-2">
                <div className="font-mono text-xs font-bold text-[#0D0D0C]">STEP 1 · CREATE PROJECT</div>
                <p className="text-xs text-[#6B675C] leading-relaxed">
                  Create a project workspace in <Link to="/app/projects" className="text-[#1F5A3A] underline font-semibold">/app/projects</Link> and optionally map your production agent names to the tool names they depend on.
                </p>
              </div>
              <div className="p-4 rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] space-y-2">
                <div className="font-mono text-xs font-bold text-[#0D0D0C]">STEP 2 · ADD ENDPOINT</div>
                <p className="text-xs text-[#6B675C] leading-relaxed">
                  Register an endpoint URL (<code className="text-[#0D0D0C]">mcp</code>, <code className="text-[#0D0D0C]">openai</code>, or <code className="text-[#0D0D0C]">api</code>) with an optional Bearer token. Unbrekt captures the baseline snapshot immediately.
                </p>
              </div>
              <div className="p-4 rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] space-y-2">
                <div className="font-mono text-xs font-bold text-[#0D0D0C]">STEP 3 · ROUTE ALERTS</div>
                <p className="text-xs text-[#6B675C] leading-relaxed">
                  Configure email or HTTPS Slack webhook notifications in <Link to="/app/alerts" className="text-[#1F5A3A] underline font-semibold">/app/alerts</Link> to catch breaking schema diffs automatically.
                </p>
              </div>
            </div>
            <div className="p-4 rounded-lg bg-[#E3EFE7]/60 border border-[#1F5A3A]/20 text-xs text-[#3A3832] leading-relaxed">
              <strong className="text-[#0D0D0C] font-mono uppercase">Blast-Radius Tip:</strong> Mapping agents to tools (for example <code className="bg-white px-1 py-0.5 rounded border border-[#DCD8CB] font-mono text-[#0D0D0C]">triage-agent → [&quot;create_issue&quot;, &quot;assign_owner&quot;]</code>) lets Unbrekt pinpoint which agents break whenever a schema mutates.
            </div>
          </section>

          {/* 02. Supported Protocols */}
          <section id="protocols" className="scroll-mt-24 rounded-xl border border-[#DCD8CB] bg-white p-6 sm:p-8 shadow-2xs space-y-6">
            <div className="space-y-1">
              <div className="font-mono text-xs font-bold uppercase tracking-wider text-[#1F5A3A] flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5" />
                <span>02 · Supported Protocols</span>
              </div>
              <h2 className="text-2xl font-extrabold tracking-tight text-[#0D0D0C] font-sans">
                MCP, OpenAI Tool Schemas &amp; REST APIs
              </h2>
              <p className="text-sm text-[#6B675C]">
                Every scan resolves remote HTTP/HTTPS JSON definitions into canonical <code className="font-mono text-xs bg-[#F3F1EA] px-1.5 py-0.5 rounded border border-[#DCD8CB] text-[#0D0D0C]">MCPTool</code> contracts with a strict 20-second timeout, 2 MB response ceiling, and 250-tool cap per endpoint.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-lg border border-[#DCD8CB] bg-[#FAF9F5] space-y-2">
                <div className="font-mono text-xs font-bold text-[#0D0D0C] flex items-center justify-between gap-2">
                  <span>MCP</span>
                  <code className="text-[11px] font-normal px-1.5 py-0.5 rounded bg-white border border-[#DCD8CB] text-[#1F5A3A]">type: mcp</code>
                </div>
                <p className="text-xs text-[#6B675C] leading-relaxed">
                  Sends a JSON-RPC 2.0 <code className="font-mono text-[#0D0D0C]">POST</code> call with <code className="font-mono text-[#0D0D0C]">method: &quot;tools/list&quot;</code>. Also accepts direct <code className="font-mono text-[#0D0D0C]">{`{ tools: [...] }`}</code> or JSON array responses.
                </p>
              </div>
              <div className="p-4 rounded-lg border border-[#DCD8CB] bg-[#FAF9F5] space-y-2">
                <div className="font-mono text-xs font-bold text-[#0D0D0C] flex items-center justify-between gap-2">
                  <span>OpenAI</span>
                  <code className="text-[11px] font-normal px-1.5 py-0.5 rounded bg-white border border-[#DCD8CB] text-[#1F5A3A]">type: openai</code>
                </div>
                <p className="text-xs text-[#6B675C] leading-relaxed">
                  Fetches OpenAI Function Calling / Structured Outputs schemas via HTTP <code className="font-mono text-[#0D0D0C]">GET</code> and normalizes <code className="font-mono text-[#0D0D0C]">function.parameters</code> and <code className="font-mono text-[#0D0D0C]">strict</code> flags.
                </p>
              </div>
              <div className="p-4 rounded-lg border border-[#DCD8CB] bg-[#FAF9F5] space-y-2">
                <div className="font-mono text-xs font-bold text-[#0D0D0C] flex items-center justify-between gap-2">
                  <span>REST / OpenAPI</span>
                  <code className="text-[11px] font-normal px-1.5 py-0.5 rounded bg-white border border-[#DCD8CB] text-[#1F5A3A]">type: api</code>
                </div>
                <p className="text-xs text-[#6B675C] leading-relaxed">
                  Parses OpenAPI 3.0 <code className="font-mono text-[#0D0D0C]">paths</code> specs or custom tool JSON manifests into trackable route and parameter schemas.
                </p>
              </div>
            </div>

            <CopyCodeBlock
              id="mcp-rpc"
              title="mcp-jsonrpc-handshake.json"
              code={mcpRpcExample}
              copiedId={copiedId}
              onCopy={handleCopy}
            />

            <div className="p-3.5 rounded-lg bg-[#F6EFCF]/60 border border-[#8A6D00]/25 flex items-start gap-2.5 text-xs text-[#3A3832]">
              <AlertTriangle className="w-4 h-4 text-[#8A6D00] shrink-0 mt-0.5" />
              <span>
                <strong className="text-[#0D0D0C]">HTTP/HTTPS Endpoints Only:</strong> Remote cloud scans require reachable HTTP/HTTPS URLs. Local <code className="font-mono text-[#0D0D0C]">stdio</code> MCP child processes are not remotely polled; run a local HTTP bridge or use the CLI against local endpoints during development.
              </span>
            </div>
          </section>

          {/* 03. CLI Reference */}
          <section id="cli" className="scroll-mt-24 rounded-xl border border-[#DCD8CB] bg-white p-6 sm:p-8 shadow-2xs space-y-6">
            <div className="space-y-1">
              <div className="font-mono text-xs font-bold uppercase tracking-wider text-[#1F5A3A] flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5" />
                <span>03 · CLI Scanner &amp; Diff</span>
              </div>
              <h2 className="text-2xl font-extrabold tracking-tight text-[#0D0D0C] font-sans flex flex-wrap items-center gap-2.5">
                <span>Unbrekt CLI</span>
                <code className="text-sm font-mono font-semibold px-2 py-0.5 rounded bg-[#F3F1EA] border border-[#DCD8CB] text-[#1F5A3A]">@unbrekt/cli</code>
              </h2>
              <p className="text-sm text-[#6B675C]">
                Run deterministic contract snapshots locally or gate pull requests in CI/CD when breaking schema changes appear.
              </p>
            </div>

            <div className="overflow-x-auto rounded-lg border border-[#DCD8CB]">
              <table className="w-full text-left border-collapse text-xs font-mono">
                <thead className="bg-[#F3F1EA] text-[#0D0D0C] border-b border-[#DCD8CB]">
                  <tr>
                    <th className="p-3">Command / Flag</th>
                    <th className="p-3">Description</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCD8CB] bg-white">
                  <tr>
                    <td className="p-3 font-bold text-[#0D0D0C]">scan &lt;url&gt;</td>
                    <td className="p-3 text-[#6B675C]">Fetch tools, print normalized parameters, and compute SHA-256 contract hash</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-bold text-[#0D0D0C]">diff &lt;file1&gt; &lt;file2&gt;</td>
                    <td className="p-3 text-[#6B675C]">Compare two exported JSON snapshot files and report severity &amp; confidence</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-bold text-[#0D0D0C]">--type &lt;mcp|openai|api&gt;</td>
                    <td className="p-3 text-[#6B675C]">Select target protocol parser (defaults to <code className="text-[#0D0D0C]">mcp</code>)</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-bold text-[#0D0D0C]">--token &lt;token&gt;</td>
                    <td className="p-3 text-[#6B675C]">Send <code className="text-[#0D0D0C]">Authorization: Bearer</code> header to protected endpoints</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-bold text-[#0D0D0C]">--out &lt;file&gt;</td>
                    <td className="p-3 text-[#6B675C]">Write discovered tool array JSON snapshot to disk</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-bold text-[#0D0D0C]">--fail-on-breaking</td>
                    <td className="p-3 text-[#6B675C]">Exit with code <code className="text-[#D8341B] font-bold">1</code> when <code className="text-[#0D0D0C]">diff</code> detects <code className="text-[#0D0D0C]">CRITICAL</code> or <code className="text-[#0D0D0C]">HIGH</code> drift</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <CopyCodeBlock
              id="cli-usage"
              title="unbrekt-cli-commands.sh"
              code={cliUsageExample}
              copiedId={copiedId}
              onCopy={handleCopy}
            />

            <CopyCodeBlock
              id="ci-workflow"
              title=".github/workflows/unbrekt-drift-gate.yml"
              code={ciWorkflowExample}
              copiedId={copiedId}
              onCopy={handleCopy}
            />
          </section>

          {/* 04. Drift & Risk Engine */}
          <section id="risk-engine" className="scroll-mt-24 rounded-xl border border-[#DCD8CB] bg-white p-6 sm:p-8 shadow-2xs space-y-5">
            <div className="space-y-1">
              <div className="font-mono text-xs font-bold uppercase tracking-wider text-[#1F5A3A] flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>04 · Drift &amp; Risk Engine</span>
              </div>
              <h2 className="text-2xl font-extrabold tracking-tight text-[#0D0D0C] font-sans">
                Deterministic hashing &amp; severity classification
              </h2>
              <p className="text-sm text-[#6B675C]">
                Each scan sorts tools alphabetically, normalizes object keys deterministically, and computes a SHA-256 contract hash. If the hash matches the latest snapshot, status stays <code className="font-mono text-xs bg-[#F3F1EA] px-1.5 py-0.5 rounded border border-[#DCD8CB] text-[#0D0D0C]">unchanged</code>. When it differs, the diff engine classifies every change:
              </p>
            </div>

            <div className="overflow-x-auto rounded-lg border border-[#DCD8CB]">
              <table className="w-full text-left border-collapse text-xs font-mono">
                <thead className="bg-[#F3F1EA] text-[#0D0D0C] border-b border-[#DCD8CB]">
                  <tr>
                    <th className="p-3">Change Kind</th>
                    <th className="p-3">Severity</th>
                    <th className="p-3">Confidence</th>
                    <th className="p-3">Condition</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCD8CB] bg-white">
                  {riskRows.map((row) => (
                    <tr key={row.kind}>
                      <td className="p-3 font-bold text-[#0D0D0C]">{row.kind}</td>
                      <td className="p-3">
                        <span className={`inline-block px-2 py-0.5 rounded border text-[10px] font-bold ${row.badgeClass}`}>
                          {row.severity}
                        </span>
                      </td>
                      <td className="p-3 text-[#0D0D0C]">{row.confidence}</td>
                      <td className="p-3 text-[#6B675C] font-sans">{row.trigger}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 05. Schedules & Alerts */}
          <section id="alerts" className="scroll-mt-24 rounded-xl border border-[#DCD8CB] bg-white p-6 sm:p-8 shadow-2xs space-y-5">
            <div className="space-y-1">
              <div className="font-mono text-xs font-bold uppercase tracking-wider text-[#1F5A3A] flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5" />
                <span>05 · Schedules &amp; Alerts</span>
              </div>
              <h2 className="text-2xl font-extrabold tracking-tight text-[#0D0D0C] font-sans">
                Automated monitoring intervals &amp; notifications
              </h2>
              <p className="text-sm text-[#6B675C]">
                The background scheduler evaluates dependency due times every 5 minutes based on your workspace plan tier, while manual rescans and Slack webhook tests are protected by a 15 requests / 5 minutes action rate limit.
              </p>
            </div>

            <div className="overflow-x-auto rounded-lg border border-[#DCD8CB]">
              <table className="w-full text-left border-collapse text-xs font-mono">
                <thead className="bg-[#F3F1EA] text-[#0D0D0C] border-b border-[#DCD8CB]">
                  <tr>
                    <th className="p-3">Plan Tier</th>
                    <th className="p-3">Max Projects</th>
                    <th className="p-3">Max Dependencies</th>
                    <th className="p-3">Scan Interval</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCD8CB] bg-white">
                  {planCadenceRows.map((row) => (
                    <tr key={row.plan}>
                      <td className="p-3 font-bold text-[#0D0D0C]">{row.plan}</td>
                      <td className="p-3 text-[#6B675C]">{row.projects}</td>
                      <td className="p-3 text-[#6B675C]">{row.dependencies}</td>
                      <td className="p-3 text-[#1F5A3A] font-semibold">{row.cadence}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="list-disc pl-5 space-y-1.5 text-xs font-mono text-[#3A3832]">
              <li><strong className="text-[#0D0D0C]">Minimum Risk Filtering:</strong> Choose whether alerts dispatch on <code className="text-[#0D0D0C]">low</code>, <code className="text-[#0D0D0C]">medium</code>, <code className="text-[#0D0D0C]">high</code>, or <code className="text-[#0D0D0C]">critical</code> drift events.</li>
              <li><strong className="text-[#0D0D0C]">Slack Incoming Webhooks:</strong> Supports formatted Block Kit notifications showing dependency name, confidence, affected agents, and schema change summary (requires HTTPS webhook URLs).</li>
              <li><strong className="text-[#0D0D0C]">Email Delivery:</strong> Sends structured plaintext alert summaries to your account or custom alert recipient address.</li>
            </ul>
          </section>

          {/* 06. Read-Only Boundaries */}
          <section id="security-scope" className="scroll-mt-24 rounded-xl border border-[#DCD8CB] bg-white p-6 sm:p-8 shadow-2xs space-y-4">
            <div className="space-y-1">
              <div className="font-mono text-xs font-bold uppercase tracking-wider text-[#1F5A3A] flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                <span>06 · Read-Only Boundaries</span>
              </div>
              <h2 className="text-2xl font-extrabold tracking-tight text-[#0D0D0C] font-sans">
                What {siteConfig.name} stores &amp; blocks
              </h2>
            </div>
            <ul className="list-disc pl-5 space-y-2 text-xs font-mono text-[#3A3832] leading-relaxed">
              <li><strong className="text-[#0D0D0C]">Metadata Only:</strong> Stores tool names, descriptions, input schemas, and contract hashes. Never calls tools with mutations, never reads user prompts or source files.</li>
              <li><strong className="text-[#0D0D0C]">Encrypted Bearer Tokens:</strong> Upstream auth tokens are encrypted at rest with AES-256-GCM before persisting in MongoDB.</li>
              <li><strong className="text-[#0D0D0C]">SSRF &amp; Redirect Guardrails:</strong> Blocks cloud metadata endpoints (<code className="text-[#0D0D0C]">169.254.169.254</code>), private RFC 1918 subnets in production, obfuscated IP encodings, and HTTP redirects (<code className="text-[#0D0D0C]">redirect: &apos;error&apos;</code>).</li>
            </ul>
          </section>
        </main>
      </div>

      {/* Shared Footer */}
      <Footer />
    </div>
  );
}
