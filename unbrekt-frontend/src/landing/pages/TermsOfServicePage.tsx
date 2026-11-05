import { Link } from 'react-router-dom';
import { ArrowLeft, FileText, CheckCircle2, AlertTriangle, ShieldCheck, Mail } from 'lucide-react';
import { siteConfig } from '../../config/site';

/** Terms of Service page detailing acceptable use, subscriptions, and SLA. */
export default function TermsOfServicePage() {
  const lastUpdated = 'November 5, 2026';

  return (
    <div className="min-h-screen bg-[#FDFCF7] text-[#0D0D0C] selection:bg-[#C8F031] selection:text-[#0D0D0C]">
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 bg-[#FDFCF7]/90 backdrop-blur-md border-b border-[#DCD8CB]">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link to="/" className="inline-flex items-center gap-2 group">
            <span className="w-3.5 h-3.5 bg-[#C8F031] group-hover:rotate-45 transition-transform inline-block rounded-xs" />
            <span className="font-extrabold text-base tracking-tight uppercase font-sans text-[#0D0D0C]">
              {siteConfig.name}
            </span>
          </Link>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-mono font-medium text-[#6B675C] hover:text-[#0D0D0C] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Return to App</span>
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-6 py-12 lg:py-16">
        <div className="mb-10 pb-8 border-b border-[#DCD8CB]">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-[#F3F1EA] border border-[#DCD8CB] text-[11px] font-mono font-bold uppercase tracking-wider text-[#1F5A3A] mb-4">
            <FileText className="w-3.5 h-3.5" />
            <span>Legal Agreement</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight font-sans text-[#0D0D0C] mb-3">
            Terms of Service
          </h1>
          <p className="text-xs font-mono text-[#6B675C]">
            Effective Date: {lastUpdated} · Version 2.0
          </p>
        </div>

        <article className="prose prose-sm max-w-none space-y-8 font-sans text-[#3A3832] leading-relaxed">
          <section className="space-y-3">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#1F5A3A]" />
              <span>1. Acceptance of Terms</span>
            </h2>
            <p className="text-sm">
              By accessing or using {siteConfig.name} (including the web application, API endpoints, CLI integrations, and notification webhooks), you agree to be bound by these Terms of Service. If you are entering into this agreement on behalf of a company, organization, or legal entity, you represent that you possess the authority to bind such entity.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#1F5A3A]" />
              <span>2. Description of Service</span>
            </h2>
            <p className="text-sm">
              {siteConfig.name} provides autonomous dependency drift detection, Model Context Protocol (MCP) tool schema monitoring, OpenAI function call verification, and pull request automated remediation for engineering teams.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#D8341B]" />
              <span>3. Acceptable Use Policy</span>
            </h2>
            <p className="text-sm">
              Users agree not to misuse {siteConfig.name} services. Specifically, you agree not to:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-xs font-mono">
              <li>Configure {siteConfig.name} to scan endpoints or internal addresses that you do not own or possess explicit permission to audit.</li>
              <li>Attempt Server-Side Request Forgery (SSRF) against internal cloud metadata services (e.g. 169.254.169.254).</li>
              <li>Execute automated denial-of-service, brute-force password spraying, or unauthorized reverse-engineering against the {siteConfig.name} API.</li>
              <li>Circumvent account tier limits or automated rate limiting algorithms.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
              4. Subscription Tiers & Billing
            </h2>
            <p className="text-sm">
              {siteConfig.name} offers Free, Developer, Team, Pro, and Enterprise subscription tiers. Features, project capacities, and scan intervals are allocated based on active subscription status. Subscriptions are billed on a recurring monthly or annual basis unless cancelled prior to the renewal date. All payments and tier upgrades are managed securely via authenticated gateways or authorized super-administrator grants.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
              5. Service Level & Disclaimer of Warranties
            </h2>
            <p className="text-sm">
              {siteConfig.name} is provided on an "as is" and "as available" basis. While we strive for 99.9% uptime, we make no guarantees that the service will be entirely uninterrupted, error-free, or compatible with non-standard MCP implementations. {siteConfig.name} is not liable for downstream failures caused by upstream third-party API outages.
            </p>
          </section>

          <section className="space-y-3 pb-8 border-b border-[#DCD8CB]">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#1F5A3A]" />
              <span>6. Inquiries & Legal Notices</span>
            </h2>
            <p className="text-sm">
              All formal notices, copyright infringement notices, or contractual questions should be directed to the administrator:
            </p>
            <div className="p-4 rounded-xl bg-[#F3F1EA] border border-[#DCD8CB] font-mono text-xs space-y-1">
              <p><strong>Super Administrator:</strong> {siteConfig.adminEmail}</p>
              <p><strong>Support Channel:</strong> {siteConfig.supportEmail}</p>
            </div>
          </section>
        </article>
      </main>
    </div>
  );
}
