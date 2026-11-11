import { Link } from 'react-router-dom';
import { ArrowLeft, FileText, CheckCircle2, AlertTriangle, ShieldCheck, Mail } from 'lucide-react';
import { siteConfig } from '../../config/site';
import { BrandLogo } from '../../shared/ui/BrandLogo';

/** Terms of Service page detailing acceptable use, subscriptions, and SLA. */
export default function TermsOfServicePage() {
  const lastUpdated = 'November 11, 2026';

  return (
    <div className="min-h-screen bg-[#F3F1EA] text-[#0D0D0C] selection:bg-[#C8F031] selection:text-[#0D0D0C] flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 bg-[#F3F1EA]/85 backdrop-blur-md border-b border-[#DCD8CB]">
        <div className="max-w-7xl mx-auto px-6 h-[62px] flex items-center justify-between">
          <Link to="/" className="inline-flex group">
            <BrandLogo size="md" />
          </Link>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-[#6B675C] hover:text-[#0D0D0C] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-10 lg:py-14">
        <div className="rounded-xl border border-[#DCD8CB] bg-white shadow-sm p-6 sm:p-10">
          <div className="mb-8 pb-6 border-b border-[#DCD8CB]">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#E3EFE7] border border-[#1F5A3A]/20 text-[11px] font-mono font-bold uppercase tracking-wider text-[#1F5A3A] mb-4">
              <FileText className="w-3.5 h-3.5" />
              <span>Legal Agreement</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight font-sans text-[#0D0D0C] mb-2">
              Terms of Service
            </h1>
            <p className="text-xs font-mono text-[#6B675C]">
              Effective Date: {lastUpdated} · Version 2.1 · {siteConfig.url.replace(/^https?:\/\//, '')}
            </p>
          </div>

          <article className="space-y-8 font-sans text-[#3A3832] leading-relaxed">
            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#1F5A3A]" />
                <span>1. Acceptance of Terms</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                By accessing or using {siteConfig.name} (including the web application, API endpoints, CLI scanner, and alert channels), you agree to be bound by these Terms of Service. If you are entering into this agreement on behalf of a company, organization, or legal entity, you represent that you possess the authority to bind such entity.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#1F5A3A]" />
                <span>2. Description of Service</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                {siteConfig.name} provides automated Model Context Protocol (MCP Streamable HTTP / SSE, legacy <code className="font-mono text-xs text-[#0D0D0C]">/sse</code>, and local CLI <code className="font-mono text-xs text-[#0D0D0C]">--stdio --push</code>) and OpenAPI 3.0 JSON contract drift detection, deterministic tool-poisoning inspection, OpenAI tool schema monitoring, opt-in GitHub repository agent discovery, multi-file remediation PR generation (<code className="font-mono text-xs text-[#0D0D0C]">.mcp.json</code>, <code className="font-mono text-xs text-[#0D0D0C]">.d.ts</code>, quarantine manifests, and synced code blocks), and opt-in read-only <code className="font-mono text-xs text-[#0D0D0C]">tools/call</code> canary probes for engineering teams.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#D8341B]" />
                <span>3. Acceptable Use Policy</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                Users agree not to misuse {siteConfig.name} services. Specifically, you agree not to:
              </p>
              <ul className="list-disc pl-5 space-y-1.5 text-xs font-mono text-[#3A3832]">
                <li>Configure {siteConfig.name} to scan endpoints or internal addresses that you do not own or possess explicit permission to audit.</li>
                <li>Enable opt-in Read-Only Canary probes against non-idempotent, state-mutating, or billing-sensitive upstream tools, or connect GitHub repositories/PATs without authorization.</li>
                <li>Attempt Server-Side Request Forgery (SSRF) against internal cloud metadata services (e.g. 169.254.169.254).</li>
                <li>Execute automated denial-of-service, brute-force password spraying, scoped API key abuse, or unauthorized reverse-engineering against the {siteConfig.name} API.</li>
                <li>Circumvent account tier limits or automated rate limiting algorithms.</li>
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
                4. Subscription Tiers, Auto-Renewal &amp; Billing
              </h2>
              <p className="text-sm text-[#6B675C]">
                {siteConfig.name} offers Free, Developer, Team, Pro, and Enterprise tiers. Features, quotas, and scan intervals reflect your active plan. Paid upgrades support either <strong className="text-[#0D0D0C]">One-Time Period Passes</strong> (via Stripe, Razorpay, or verified UPI UTR references with no automatic renewal) or <strong className="text-[#0D0D0C]">Opt-In Auto-Renewing Subscriptions</strong> (via Stripe or Razorpay when explicitly selected at checkout). You can cancel auto-renewal anytime inside Account Settings while keeping access through the end of the current paid period.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
                5. Service Level &amp; Security Advisory Disclaimer
              </h2>
              <p className="text-sm text-[#6B675C]">
                {siteConfig.name} is provided on an "as is" and "as available" basis. While we strive for high availability, we make no uptime SLA guarantees that the service will be entirely uninterrupted, error-free, or compatible with non-standard MCP implementations. Tool-poisoning heuristics and opt-in read-only canary checks act as advisory safeguards — they do not guarantee detection of every novel attack, and customers remain solely responsible for choosing safe endpoints and arguments when opting in to <code className="font-mono text-xs text-[#0D0D0C]">tools/call</code> canary probes. {siteConfig.name} is not liable for downstream failures caused by upstream third-party API outages or malicious servers.
              </p>
            </section>

            <section className="space-y-3 pt-2">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#1F5A3A]" />
                <span>6. Inquiries &amp; Legal Notices</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                All formal notices, copyright infringement notices, or contractual questions should be directed to the administrator:
              </p>
              <div className="p-4 rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] font-mono text-xs space-y-1 text-[#0D0D0C]">
                <p><strong>Administrative &amp; Legal Contact:</strong> {siteConfig.supportEmail}</p>
              </div>
            </section>
          </article>
        </div>
      </main>
    </div>
  );
}
