import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Building2, ShieldCheck, Layers, Terminal, Lock, Mail } from 'lucide-react';
import { siteConfig } from '../../config/site';
import { usePublicConfig } from '../../shared/hooks/usePublicConfig';
import { BrandLogo } from '../../shared/ui/BrandLogo';
import Footer from '../components/Footer';

/** Standalone About Us page styled consistently with editorial legal and compliance pages. */
export default function AboutPage() {
  const { publicConfig } = usePublicConfig();
  const supportEmail = publicConfig.supportEmail || siteConfig.supportEmail;
  const domain = siteConfig.url.replace(/^https?:\/\//, '');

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
              <Building2 className="w-3.5 h-3.5" />
              <span>Company &amp; Platform Overview</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight font-sans text-[#0D0D0C] mb-2">
              About Us
            </h1>
            <p className="text-xs font-mono text-[#6B675C]">
              Contract intelligence and tool-poisoning defense for AI engineering teams · {domain}
            </p>
          </div>

          <article className="space-y-8 font-sans text-[#3A3832] leading-relaxed">
            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#1F5A3A]" />
                <span>1. Who We Are &amp; Our Mission</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                {siteConfig.name} (operated by <strong className="text-[#0D0D0C]">{siteConfig.company}</strong>) is a developer security and reliability SaaS platform built for teams running Model Context Protocol (MCP) servers, OpenAI tool schemas, and API-connected AI agents in production. Our mission is straightforward: make sure silent upstream tool changes and prompt-injection attacks are caught before your live AI agents break.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#1F5A3A]" />
                <span>2. The Problem We Solve</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                Modern AI agents depend heavily on external tools, REST specs, and remote MCP endpoints. When an upstream provider adds a required argument, tightens an enum, changes an <code className="font-mono text-xs text-[#0D0D0C]">outputSchema</code> type, or mutates a tool description with malicious instructions (tool poisoning / rug pulls), agent workflows fail silently or behave unpredictably. {siteConfig.name} continuously snapshots those tool contracts and maps the exact blast radius to your downstream agents.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <Terminal className="w-4 h-4 text-[#1F5A3A]" />
                <span>3. What Products &amp; Services We Offer</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                {siteConfig.name} delivers digital SaaS subscriptions alongside open developer tooling tailored for CI/CD and production operations:
              </p>
              <ul className="list-disc pl-5 space-y-1.5 text-xs font-mono text-[#3A3832]">
                <li><strong className="text-[#0D0D0C]">Remote &amp; Local Contract Monitoring:</strong> Automated cloud scanning for HTTP/SSE MCP endpoints and OpenAPI specs, plus local CLI (<code className="text-[#0D0D0C]">@unbrekt/cli --stdio --push</code>) integration for workstation and CI/CD pipelines.</li>
                <li><strong className="text-[#0D0D0C]">Recursive Diff &amp; Security Guard:</strong> Consistent contract snapshotting, nested schema breaking-change detection, and static MCP tool-poisoning analysis.</li>
                <li><strong className="text-[#0D0D0C]">Blast Radius &amp; Automated Remediation:</strong> Visual dependency graphs, Email/Slack alerts, opt-in read-only canary probes, and multi-file GitHub remediation PRs.</li>
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#1F5A3A]" />
                <span>4. Security, Privacy &amp; Trust Principles</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                {siteConfig.name} operates with a read-only contract-first architecture. Standard scans inspect tool definitions and schemas only—never customer chat prompts or private source code—and schemas are never forwarded to third-party LLM providers. Your access tokens, Slack webhooks, and optional GitHub keys stay encrypted at rest, and our platform runs without advertising trackers.
              </p>
            </section>

            <section className="space-y-3 pt-2">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#1F5A3A]" />
                <span>5. Business Information &amp; Helpful Links</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                For product demonstrations, custom enterprise onboarding, billing inquiries, or legal requests, review our company details below or reach out anytime:
              </p>
              <div className="p-4 rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] font-mono text-xs space-y-1.5 text-[#0D0D0C]">
                <p><strong>Operating Entity:</strong> {siteConfig.company}</p>
                <p><strong>Platform Website:</strong> {siteConfig.url}</p>
                <p>
                  <strong>Official Support &amp; Billing Email:</strong>{' '}
                  <a href={`mailto:${supportEmail}`} className="text-[#1F5A3A] underline">
                    {supportEmail}
                  </a>
                </p>
                {siteConfig.business.phone && (
                  <p>
                    <strong>Phone:</strong>{' '}
                    <a href={`tel:${siteConfig.business.phone}`} className="text-[#1F5A3A] underline">
                      {siteConfig.business.phone}
                    </a>
                  </p>
                )}
                <p>
                  <strong>Operations:</strong>{' '}
                  {siteConfig.business.address || `Cloud SaaS Platform · ${siteConfig.business.jurisdiction}`}
                </p>
              </div>

              <div className="pt-3 flex flex-wrap items-center gap-3">
                <Link
                  to="/pricing"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-md bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider transition-colors"
                >
                  <span>View Pricing &amp; Plans</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
                <Link
                  to="/contact"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-md bg-white hover:bg-[#F3F1EA] text-[#0D0D0C] border border-[#DCD8CB] font-mono text-xs font-bold uppercase tracking-wider transition-colors"
                >
                  <span>Contact Us</span>
                </Link>
              </div>
            </section>
          </article>
        </div>
      </main>

      <Footer />
    </div>
  );
}
