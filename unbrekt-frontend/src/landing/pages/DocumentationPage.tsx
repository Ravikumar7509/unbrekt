import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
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
  { id: 'protocols', label: '02. Protocols & Stdio' },
  { id: 'cli', label: '03. CLI & Cloud Push' },
  { id: 'risk-engine', label: '04. Drift & Risk Engine' },
  { id: 'alerts', label: '05. PRs, Canaries & Alerts' },
  { id: 'security-scope', label: '06. Security & Billing' }
];

const riskRows = [
  {
    kind: 'tool_poisoning_suspected',
    severity: 'CRITICAL',
    badgeClass: 'bg-[#FDE7E2] text-[#D8341B] border-[#D8341B]/30',
    confidence: '98%',
    trigger:
      'Prompt-override directives (<IMPORTANT>, ignore instructions), sensitive file exfil (~/.ssh, .env), invisible Unicode Tags, or smuggling params'
  },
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
    trigger: 'New required parameter added (top-level or nested path), or an optional parameter became required'
  },
  {
    kind: 'param_type_changed',
    severity: 'HIGH',
    badgeClass: 'bg-[#FBEBDD] text-[#C2570C] border-[#C2570C]/30',
    confidence: '98%',
    trigger: 'Existing inputSchema or array items[] property type mutated (e.g. string to integer)'
  },
  {
    kind: 'enum_changed',
    severity: 'HIGH / LOW',
    badgeClass: 'bg-[#FBEBDD] text-[#C2570C] border-[#C2570C]/30',
    confidence: '98%',
    trigger: 'Allowed enum choices removed (HIGH) or added (LOW) anywhere in nested schemas'
  },
  {
    kind: 'union_changed',
    severity: 'HIGH / MED',
    badgeClass: 'bg-[#FBEBDD] text-[#C2570C] border-[#C2570C]/30',
    confidence: '98%',
    trigger: 'Nullable type unions or anyOf / oneOf / allOf branches modified'
  },
  {
    kind: 'strict_mode_changed',
    severity: 'HIGH / LOW',
    badgeClass: 'bg-[#FBEBDD] text-[#C2570C] border-[#C2570C]/30',
    confidence: '98%',
    trigger: 'OpenAI strict structured output enforcement toggled on (HIGH) or off (LOW)'
  },
  {
    kind: 'output_schema_changed',
    severity: 'HIGH / MED',
    badgeClass: 'bg-[#F6EFCF] text-[#8A6D00] border-[#8A6D00]/30',
    confidence: '98%',
    trigger: 'MCP tool outputSchema field removed, retyped, or enum/union mutated'
  },
  {
    kind: 'param_removed',
    severity: 'MEDIUM',
    badgeClass: 'bg-[#F6EFCF] text-[#8A6D00] border-[#8A6D00]/30',
    confidence: '98%',
    trigger: 'Parameter key removed from top-level or nested object properties'
  },
  {
    kind: 'tool_added',
    severity: 'LOW',
    badgeClass: 'bg-[#E8EAEC] text-[#55606B] border-[#55606B]/30',
    confidence: '98%',
    trigger: 'New tool discovered on endpoint (scanned for poisoning patterns automatically)'
  },
  {
    kind: 'schema_modified',
    severity: 'LOW / HIGH',
    badgeClass: 'bg-[#E8EAEC] text-[#55606B] border-[#55606B]/30',
    confidence: '98%',
    trigger: 'Optional params added (LOW), constraints edited, or additionalProperties tightened to false (HIGH)'
  },
  {
    kind: 'description_changed',
    severity: 'LOW',
    badgeClass: 'bg-[#E8EAEC] text-[#55606B] border-[#55606B]/30',
    confidence: '85%',
    trigger: 'Tool or parameter description text changed (including empty-to-populated updates)'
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
  const navigate = useNavigate();
  const hasPreviousRouteRef = useRef(location.key !== 'default');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const initialHashId = location.hash.replace(/^#/, '');
  const [activeSectionId, setActiveSectionId] = useState<string>(
    tocSections.some((s) => s.id === initialHashId) ? initialHashId : tocSections[0].id
  );
  const clickLockUntilRef = useRef<number>(0);

  const handleBack = () => {
    if (hasPreviousRouteRef.current) {
      navigate(-1);
    } else {
      navigate(isLoggedIn ? '/app' : '/');
    }
  };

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

  const cliUsageExample = `# 1. Scan an MCP endpoint (JSON-RPC, Streamable SSE, or Legacy /sse) with poisoning checks
unbrekt scan https://mcp.example.com/mcp --type mcp --token YOUR_BEARER_TOKEN --fail-on-breaking

# 2. Inspect a local MCP stdio server (shell: false) & push snapshots cleanly to ${siteConfig.name} Cloud
unbrekt scan --stdio "npx -y @modelcontextprotocol/server-filesystem ." --push --api-key ubk_... --project prod-agents --dep local-fs --fail-on-breaking

# 3. Export a canonical tool schema snapshot locally
unbrekt snapshot --stdio "node server.js" --out baseline.json

# 4. Scan OpenAI functions or OpenAPI specs & compare local snapshots in CI/CD
unbrekt scan https://api.example.com/openapi.json --type api --out api-baseline.json
unbrekt diff baseline.json current.json --fail-on-breaking`;

  const ciWorkflowExample = `# Example GitHub Actions schema, stdio & poisoning contract gate
name: Schema & Security Contract Check
on: [pull_request]

jobs:
  unbrekt-check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
      - run: npx @unbrekt/cli scan --stdio "node ./dist/mcp-server.js" --push --project my-agents --dep core-mcp --fail-on-breaking
        env:
          UNBREKT_API_KEY: \${{ secrets.UNBREKT_API_KEY }}
      - run: npx @unbrekt/cli diff baseline.json current.json --fail-on-breaking`;

  return (
    <div className="min-h-screen bg-[#F3F1EA] text-[#0D0D0C] selection:bg-[#C8F031] selection:text-[#0D0D0C] flex flex-col">
      {/* Sticky Documentation Navbar */}
      <header className="sticky top-0 z-40 bg-[#F3F1EA]/90 backdrop-blur-md border-b border-[#DCD8CB]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-[62px] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link to="/" className="inline-flex group shrink-0">
              <BrandLogo size="md" />
            </Link>
            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded bg-white border border-[#DCD8CB] font-mono text-[11px] font-semibold text-[#6B675C] uppercase tracking-wider whitespace-nowrap shrink-0">
              Docs · v2.1
            </span>
          </div>

          {!isLoggedIn && (
            <div className="flex items-center gap-3 sm:gap-4 shrink-0">
              <Link
                to="/signup"
                className="inline-flex items-center gap-1.5 rounded-md py-2 px-3.5 bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] text-xs font-bold font-mono uppercase tracking-wider transition-colors whitespace-nowrap"
              >
                <span>Start free</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}
        </div>
      </header>

      {/* Main Content Layout */}
      <div className="flex-1 max-w-7xl w-full mx-auto px-6 py-10 lg:py-14 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
        {/* Left Sticky Navigation */}
        <aside className="lg:col-span-3">
          <div className="lg:sticky lg:top-24 rounded-xl border border-[#DCD8CB] bg-white p-5 shadow-2xs space-y-4">
            <div className="pb-3 border-b border-[#DCD8CB]">
              <button
                type="button"
                onClick={handleBack}
                className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-[#6B675C] hover:text-[#0D0D0C] transition-colors whitespace-nowrap cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            </div>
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
                    onClick={(e) => {
                      e.preventDefault();
                      clickLockUntilRef.current = Date.now() + 700;
                      setActiveSectionId(item.id);
                      navigate({ hash: `#${item.id}` }, { replace: true });
                      document.getElementById(item.id)?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'start'
                      });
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
                Need help getting started?
              </div>
              <Link
                to={isLoggedIn ? '/app/support' : '/contact'}
                className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-[#1F5A3A] hover:underline"
              >
                <span>Contact Support</span>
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
              <span>Platform Guide</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight font-sans text-[#0D0D0C] mb-3">
              {siteConfig.name} Documentation
            </h1>
            <p className="text-sm sm:text-base text-[#6B675C] leading-relaxed max-w-2xl">
              Connect your MCP servers, OpenAI tools, or REST APIs—catch breaking changes early, spot security risks, and alert your team before agents break.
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
                  Create a project in <Link to="/app/projects" className="text-[#1F5A3A] underline font-semibold">Projects</Link> and add your AI agents manually or import them from GitHub.
                </p>
              </div>
              <div className="p-4 rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] space-y-2">
                <div className="font-mono text-xs font-bold text-[#0D0D0C]">STEP 2 · CONNECT A SERVER</div>
                <p className="text-xs text-[#6B675C] leading-relaxed">
                  Add your server URL, or connect a local server using your CLI API key (<code className="text-[#0D0D0C]">unbrekt scan --stdio &quot;...&quot; --push</code>).
                </p>
              </div>
              <div className="p-4 rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] space-y-2">
                <div className="font-mono text-xs font-bold text-[#0D0D0C]">STEP 3 · TURN ON ALERTS</div>
                <p className="text-xs text-[#6B675C] leading-relaxed">
                  Set up Email or Slack notifications in <Link to="/app/alerts" className="text-[#1F5A3A] underline font-semibold">Alerts</Link>, enable optional health checks, and get automatic fix PRs on GitHub.
                </p>
              </div>
            </div>
            <div className="p-4 rounded-lg bg-[#E3EFE7]/60 border border-[#1F5A3A]/20 text-xs text-[#3A3832] leading-relaxed">
              <strong className="text-[#0D0D0C] font-mono uppercase">Tip:</strong> Connect each agent to the tools it uses (for example, <code className="bg-white px-1 py-0.5 rounded border border-[#DCD8CB] font-mono text-[#0D0D0C]">triage-agent → create_issue</code>) in the <strong className="text-[#0D0D0C]">Agents</strong> tab or via GitHub—so {siteConfig.name} shows which agents are affected when a tool changes.
            </div>
          </section>

          {/* 02. Supported Protocols */}
          <section id="protocols" className="scroll-mt-24 rounded-xl border border-[#DCD8CB] bg-white p-6 sm:p-8 shadow-2xs space-y-6">
            <div className="space-y-1">
              <div className="font-mono text-xs font-bold uppercase tracking-wider text-[#1F5A3A] flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5" />
                <span>02 · Supported Protocols &amp; Transports</span>
              </div>
              <h2 className="text-2xl font-extrabold tracking-tight text-[#0D0D0C] font-sans">
                MCP (HTTP, SSE &amp; CLI Stdio), OpenAI &amp; REST APIs
              </h2>
              <p className="text-sm text-[#6B675C]">
                Scans support both remote URLs and local CLI <code className="font-mono text-xs bg-[#F3F1EA] px-1.5 py-0.5 rounded border border-[#DCD8CB] text-[#0D0D0C]">stdio</code> servers, tracking up to 250 tools per server cleanly in one place.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-lg border border-[#DCD8CB] bg-[#FAF9F5] space-y-2 min-w-0">
                <div className="font-mono text-xs font-bold text-[#0D0D0C] flex items-center justify-between gap-2">
                  <span className="truncate">MCP (JSON + SSE)</span>
                  <code className="text-[11px] font-normal px-1.5 py-0.5 rounded bg-white border border-[#DCD8CB] text-[#1F5A3A] whitespace-nowrap shrink-0">http</code>
                </div>
                <p className="text-xs text-[#6B675C] leading-relaxed">
                  Supports Streamable HTTP JSON &amp; <code className="font-mono text-[#0D0D0C]">text/event-stream</code>, automatic <code className="font-mono text-[#0D0D0C]">initialize</code> + <code className="font-mono text-[#0D0D0C]">Mcp-Session-Id</code> handshakes, and legacy HTTP+SSE <code className="font-mono text-[#0D0D0C]">/sse</code> endpoints.
                </p>
              </div>
              <div className="p-4 rounded-lg border border-[#DCD8CB] bg-[#FAF9F5] space-y-2 min-w-0">
                <div className="font-mono text-xs font-bold text-[#0D0D0C] flex items-center justify-between gap-2">
                  <span className="truncate">MCP Local Stdio</span>
                  <code className="text-[11px] font-normal px-1.5 py-0.5 rounded bg-white border border-[#DCD8CB] text-[#1F5A3A] whitespace-nowrap shrink-0">cli --stdio</code>
                </div>
                <p className="text-xs text-[#6B675C] leading-relaxed">
                  Runs local <code className="font-mono text-[#0D0D0C]">stdio</code> MCP commands safely on your machine or CI and syncs tool snapshots to {siteConfig.name} Cloud.
                </p>
              </div>
              <div className="p-4 rounded-lg border border-[#DCD8CB] bg-[#FAF9F5] space-y-2 min-w-0">
                <div className="font-mono text-xs font-bold text-[#0D0D0C] flex items-center justify-between gap-2">
                  <span className="truncate">OpenAI</span>
                  <code className="text-[11px] font-normal px-1.5 py-0.5 rounded bg-white border border-[#DCD8CB] text-[#1F5A3A] whitespace-nowrap shrink-0">type: openai</code>
                </div>
                <p className="text-xs text-[#6B675C] leading-relaxed">
                  Accepts inline Function / Structured Output JSON (<code className="font-mono text-[#0D0D0C]">[...]</code>) or HTTP <code className="font-mono text-[#0D0D0C]">GET</code> URLs, normalizing parameters, unions, and <code className="font-mono text-[#0D0D0C]">strict</code> flags.
                </p>
              </div>
              <div className="p-4 rounded-lg border border-[#DCD8CB] bg-[#FAF9F5] space-y-2 min-w-0">
                <div className="font-mono text-xs font-bold text-[#0D0D0C] flex items-center justify-between gap-2">
                  <span className="truncate">REST / OpenAPI</span>
                  <code className="text-[11px] font-normal px-1.5 py-0.5 rounded bg-white border border-[#DCD8CB] text-[#1F5A3A] whitespace-nowrap shrink-0">type: api</code>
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

            <div className="p-3.5 rounded-lg bg-[#E3EFE7]/60 border border-[#1F5A3A]/20 flex items-start gap-2.5 text-xs text-[#3A3832]">
              <AlertTriangle className="w-4 h-4 text-[#1F5A3A] shrink-0 mt-0.5" />
              <span>
                <strong className="text-[#0D0D0C]">Security Separation for Local stdio:</strong> {siteConfig.name} Cloud never executes your local <code className="font-mono text-[#0D0D0C]">stdio</code> commands on cloud servers. Run <code className="font-mono text-[#0D0D0C]">unbrekt scan --stdio &quot;...&quot; --push --api-key ubk_...</code> from your workstation or CI runner—only tool contract definitions are synced to your project, and cloud scans automatically skip local <code className="font-mono text-[#0D0D0C]">stdio://</code> entries.
              </span>
            </div>
          </section>

          {/* 03. CLI Reference */}
          <section id="cli" className="scroll-mt-24 rounded-xl border border-[#DCD8CB] bg-white p-6 sm:p-8 shadow-2xs space-y-6">
            <div className="space-y-1">
              <div className="font-mono text-xs font-bold uppercase tracking-wider text-[#1F5A3A] flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5" />
                <span>03 · CLI Scanner, Stdio &amp; Cloud Push</span>
              </div>
              <h2 className="text-2xl font-extrabold tracking-tight text-[#0D0D0C] font-sans flex flex-wrap items-center gap-2.5">
                <span>{siteConfig.name} CLI</span>
                <code className="text-sm font-mono font-semibold px-2 py-0.5 rounded bg-[#F3F1EA] border border-[#DCD8CB] text-[#1F5A3A]">@unbrekt/cli v2.1</code>
              </h2>
              <p className="text-sm text-[#6B675C]">
                Run deterministic contract snapshots locally or in CI/CD, inspect local <code className="font-mono text-xs bg-[#F3F1EA] px-1 rounded">stdio</code> servers safely, push schemas to {siteConfig.name} Cloud with scoped API keys, and fail builds when breaking schema drift or tool poisoning appears.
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
                    <td className="p-3 text-[#6B675C]">Inspect remote HTTP/SSE tools (or pair with <code className="text-[#0D0D0C]">--stdio</code>), detect poisoning risks, and snapshot contracts</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-bold text-[#0D0D0C]">snapshot &lt;url&gt;</td>
                    <td className="p-3 text-[#6B675C]">Export normalized tool definitions cleanly to <code className="text-[#0D0D0C]">--out</code> (defaults to <code className="text-[#0D0D0C]">unbrekt-snapshot.json</code>)</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-bold text-[#0D0D0C]">diff &lt;file1&gt; &lt;file2&gt;</td>
                    <td className="p-3 text-[#6B675C]">Run recursive schema diff + poisoning detection between two snapshots</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-bold text-[#0D0D0C]">--stdio &quot;&lt;cmd&gt;&quot;</td>
                    <td className="p-3 text-[#6B675C]">Launch and inspect a local MCP <code className="text-[#0D0D0C]">stdio</code> server directly on your machine</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-bold text-[#0D0D0C]">--push</td>
                    <td className="text-[#6B675C] p-3">Sync tool contracts to {siteConfig.name} Cloud to track history &amp; trigger alerts</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-bold text-[#0D0D0C]">--api-key &lt;ubk_...&gt;</td>
                    <td className="p-3 text-[#6B675C]">Scoped {siteConfig.name} CLI API key generated in Workspace Settings (or pass <code className="text-[#0D0D0C]">UNBREKT_API_KEY</code> env var)</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-bold text-[#0D0D0C]">--project / --dep</td>
                    <td className="p-3 text-[#6B675C]">Specify target {siteConfig.name} project name or ID and dependency name when pushing snapshots</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-bold text-[#0D0D0C]">--api-url &lt;url&gt;</td>
                    <td className="p-3 text-[#6B675C]">Override {siteConfig.name} Cloud API URL for self-hosted deployments (or set <code className="text-[#0D0D0C]">UNBREKT_API_URL</code>)</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-bold text-[#0D0D0C]">--type &lt;mcp|openai|api&gt;</td>
                    <td className="p-3 text-[#6B675C]">Select target protocol parser (defaults to <code className="text-[#0D0D0C]">mcp</code>)</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-bold text-[#0D0D0C]">--token &lt;token&gt;</td>
                    <td className="p-3 text-[#6B675C]">Send <code className="text-[#0D0D0C]">Authorization: Bearer</code> header to protected HTTP endpoints</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-bold text-[#0D0D0C]">--out &lt;file&gt;</td>
                    <td className="p-3 text-[#6B675C]">Write discovered tool array JSON snapshot to disk</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-bold text-[#0D0D0C]">--fail-on-breaking</td>
                    <td className="p-3 text-[#6B675C]">Exit with code <code className="text-[#D8341B] font-bold">1</code> when <code className="text-[#0D0D0C]">scan</code> or <code className="text-[#0D0D0C]">diff</code> detects <code className="text-[#0D0D0C]">CRITICAL</code> or <code className="text-[#0D0D0C]">HIGH</code> drift or security poisoning</td>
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
                Consistent snapshots &amp; severity classification
              </h2>
              <p className="text-sm text-[#6B675C]">
                Each scan sorts tools alphabetically and compares their normalized contract baseline against your latest snapshot. If nothing changed, status stays <code className="font-mono text-xs bg-[#F3F1EA] px-1.5 py-0.5 rounded border border-[#DCD8CB] text-[#0D0D0C]">unchanged</code>. When it differs, the diff engine classifies every change:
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

          {/* 05. Schedules, GitHub PRs, Canaries & Alerts */}
          <section id="alerts" className="scroll-mt-24 rounded-xl border border-[#DCD8CB] bg-white p-6 sm:p-8 shadow-2xs space-y-5">
            <div className="space-y-1">
              <div className="font-mono text-xs font-bold uppercase tracking-wider text-[#1F5A3A] flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5" />
                <span>05 · Schedules, GitHub PRs, Canaries &amp; Alerts</span>
              </div>
              <h2 className="text-2xl font-extrabold tracking-tight text-[#0D0D0C] font-sans">
                Automated monitoring, multi-file PRs &amp; read-only canaries
              </h2>
              <p className="text-sm text-[#6B675C]">
                Automatic monitoring checks your connected HTTP/SSE servers on your plan&apos;s schedule (while local CLI <code className="font-mono text-xs bg-[#F3F1EA] px-1 rounded">stdio</code> tools sync directly from your machine or CI/CD).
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
              <li><strong className="text-[#0D0D0C]">Opt-In GitHub Agent Discovery &amp; Multi-File PRs:</strong> Click <em>Discover GitHub</em> in the Agents tab to scan repo <code className="text-[#0D0D0C]">mcp.json</code> configs and agent source files using a public repo or encrypted project token. On drift or poisoning, PRs commit multi-file fix bundles (<code className="text-[#0D0D0C]">.unbrekt/contracts/*.mcp.json</code>, <code className="text-[#0D0D0C]">*.d.ts</code>, <code className="text-[#0D0D0C]">security-quarantine.json</code>, <code className="text-[#0D0D0C]">@unbrekt-sync</code> regions, and <code className="text-[#0D0D0C]">.patch</code>).</li>
              <li><strong className="text-[#0D0D0C]">Opt-In Read-Only Canary Probes:</strong> Off by default and available only for remote HTTP/SSE MCP endpoints. Automatically skips destructive tools, validates output schemas, and runs security checks <em>before</em> making any live <code className="text-[#0D0D0C]">tools/call</code> test—blocking immediately if poisoning is flagged.</li>
              <li><strong className="text-[#0D0D0C]">Minimum Risk Filtering &amp; Security Alerts:</strong> Filter schema drift alerts by <code className="text-[#0D0D0C]">low</code>/<code className="text-[#0D0D0C]">medium</code>/<code className="text-[#0D0D0C]">high</code>/<code className="text-[#0D0D0C]">critical</code> while keeping immediate Day-1 alerts enabled for any security risk.</li>
              <li><strong className="text-[#0D0D0C]">Slack &amp; Email Delivery:</strong> Sends structured alerts showing category (<code className="text-[#0D0D0C]">SECURITY</code> / <code className="text-[#0D0D0C]">SCHEMA</code> / <code className="text-[#0D0D0C]">MIXED</code>), confidence, affected agents, and changed fields via Slack webhooks and email notifications.</li>
            </ul>
          </section>

          {/* 06. Security & Billing Boundaries */}
          <section id="security-scope" className="scroll-mt-24 rounded-xl border border-[#DCD8CB] bg-white p-6 sm:p-8 shadow-2xs space-y-4">
            <div className="space-y-1">
              <div className="font-mono text-xs font-bold uppercase tracking-wider text-[#1F5A3A] flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                <span>06 · Security, API Key &amp; Billing Boundaries</span>
              </div>
              <h2 className="text-2xl font-extrabold tracking-tight text-[#0D0D0C] font-sans">
                What {siteConfig.name} stores, protects &amp; restricts
              </h2>
            </div>
            <ul className="list-disc pl-5 space-y-2 text-xs font-mono text-[#3A3832] leading-relaxed">
              <li><strong className="text-[#0D0D0C]">Read-Only Defaults &amp; Opt-In Scope:</strong> Standard scans store tool names, descriptions, annotations, schemas, and canary results (when enabled). GitHub discovery and live read-only canary checks run only when explicitly enabled by the project owner.</li>
              <li><strong className="text-[#0D0D0C]">Scoped CLI API Keys (<code className="text-[#0D0D0C]">ubk_...</code>):</strong> Shown once when created and limited strictly to pushing scan results—keys can never access billing, passwords, or account settings.</li>
              <li><strong className="text-[#0D0D0C]">Encrypted Credentials &amp; Minimal OAuth:</strong> Upstream auth tokens, Slack webhooks, and optional Project GitHub tokens stay encrypted at rest. GitHub Sign-In OAuth stays strictly read-only (<code className="text-[#0D0D0C]">read:user, user:email</code>).</li>
              <li><strong className="text-[#0D0D0C]">Public Endpoint Safeguards:</strong> Outbound scans allow public HTTPS servers only and block private internal networks, localhost, and unsafe redirects.</li>
              <li><strong className="text-[#0D0D0C]">Flexible Billing &amp; Instant Cancel:</strong> Supports both One-Time Period Passes and Opt-In Recurring Subscriptions (Stripe &amp; Razorpay) with self-serve cancellation anytime in Settings.</li>
            </ul>
          </section>
        </main>
      </div>

      {/* Shared Footer */}
      <Footer />
    </div>
  );
}
