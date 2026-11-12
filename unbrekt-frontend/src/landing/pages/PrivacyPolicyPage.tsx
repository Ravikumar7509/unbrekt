import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, Lock, Eye, Trash2, Mail } from 'lucide-react';
import { siteConfig } from '../../config/site';
import { BrandLogo } from '../../shared/ui/BrandLogo';
import Footer from '../components/Footer';

/** Privacy Policy page compliant with Google & GitHub OAuth verification guidelines. */
export default function PrivacyPolicyPage() {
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
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Privacy &amp; Data Protection</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight font-sans text-[#0D0D0C] mb-2">
              Privacy Policy
            </h1>
            <p className="text-xs font-mono text-[#6B675C]">
              Effective Date: {lastUpdated} · Version 2.1 · {siteConfig.url.replace(/^https?:\/\//, '')}
            </p>
          </div>

          <article className="space-y-8 font-sans text-[#3A3832] leading-relaxed">
            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <Eye className="w-4 h-4 text-[#1F5A3A]" />
                <span>1. Information We Collect</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                {siteConfig.name} collects the minimum necessary data to provide automated MCP contract drift tracking, deterministic tool-poisoning inspection, CI/CD snapshot synchronization, and account security:
              </p>
              <ul className="list-disc pl-5 space-y-1.5 text-xs font-mono text-[#3A3832]">
                <li><strong className="text-[#0D0D0C]">Account &amp; Billing Details:</strong> Name, email address, encrypted password credentials, optional two-factor authentication settings, sign-in provider IDs (Google/GitHub), and Stripe/Razorpay customer &amp; subscription IDs when paid upgrades or auto-renew billing are selected.</li>
                <li><strong className="text-[#0D0D0C]">MCP Contracts, CLI Sync &amp; Opt-In Discovery:</strong> Endpoint URLs, read-only tool manifests/descriptions/schemas (including local snapshots synced via <code className="text-[#0D0D0C]">@unbrekt/cli</code>—local commands never execute on {siteConfig.name} cloud servers), encrypted access tokens, and optional GitHub repository metadata/agent mappings when you enable them in a project.</li>
                <li><strong className="text-[#0D0D0C]">Security, Canary &amp; Audit Metadata:</strong> Security rule matches (tool-poisoning findings &amp; evidence snippets), optional opt-in read-only canary status/latency results, IP addresses (for rate limiting), and activity timestamps. Your schemas are checked on our platform and never sent to third-party AI model providers.</li>
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#1F5A3A]" />
                <span>2. Encryption &amp; Security Standards</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                Security is central to {siteConfig.name}. Sensitive credentials and workspace data are protected using industry-standard safeguards:
              </p>
              <ul className="list-disc pl-5 space-y-1.5 text-xs font-mono text-[#3A3832]">
                <li><strong className="text-[#0D0D0C]">Encrypted Secrets:</strong> Upstream bearer tokens, Slack webhook URLs, optional per-project GitHub Personal Access Tokens (PATs), and billing credentials are encrypted at rest. Scoped CLI API keys (<code className="text-[#0D0D0C]">ubk_...</code>) are stored securely and only work for syncing scan results.</li>
                <li><strong className="text-[#0D0D0C]">Transport Security:</strong> All connections between your browser, CLI, and monitored endpoints are encrypted in transit over HTTPS/TLS.</li>
                <li><strong className="text-[#0D0D0C]">Account &amp; Network Protections:</strong> Built-in sign-in rate limiting, signed payment confirmations, and automated network checks that block private internal addresses.</li>
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
                3. Google &amp; GitHub OAuth vs. Optional Project GitHub PATs
              </h2>
              <p className="text-sm text-[#6B675C]">
                When you choose to sign in with Google or GitHub, we request only read-only identity and email permissions — Google (<code className="bg-[#F3F1EA] border border-[#DCD8CB] px-1.5 py-0.5 rounded font-mono text-xs text-[#0D0D0C]">openid, email, profile</code>) and GitHub (<code className="bg-[#F3F1EA] border border-[#DCD8CB] px-1.5 py-0.5 rounded font-mono text-xs text-[#0D0D0C]">read:user, user:email</code>). We never request repository write scopes during OAuth sign-in, and we never sell or transfer your OAuth data to third parties. If you opt in to private repository agent discovery or automated multi-file GitHub remediation PRs, you provide an explicit per-project Personal Access Token (PAT) inside Project Integrations, which stays encrypted at rest and can be removed anytime.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
                4. Third-Party Service Providers
              </h2>
              <p className="text-sm text-[#6B675C]">
                We work with verified infrastructure partners who process data on our behalf under strict confidentiality agreements:
              </p>
              <ul className="list-disc pl-5 space-y-1.5 text-xs font-mono text-[#3A3832]">
                <li><strong className="text-[#0D0D0C]">Cloud Hosting:</strong> Managed cloud hosting for workspace settings, scan history, API keys, and change logs.</li>
                <li><strong className="text-[#0D0D0C]">Payment Processors:</strong> Stripe and Razorpay handle checkout orders and subscription billing when paid plans are selected.</li>
                <li><strong className="text-[#0D0D0C]">Email Delivery:</strong> Transactional email delivery for verification codes and security alerts.</li>
                <li><strong className="text-[#0D0D0C]">Web Analytics:</strong> {siteConfig.name} does not use tracking cookies, Google Analytics, or third-party behavioral trackers.</li>
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-[#D8341B]" />
                <span>5. Data Retention &amp; Deletion Rights</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                You stay in full control of your data. You can delete your account along with all your projects, scan history, and change logs anytime directly from your {siteConfig.name} Account Settings. Once confirmed, all associated records are permanently removed.
              </p>
            </section>

            <section className="space-y-3 pt-2">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#1F5A3A]" />
                <span>6. Contact Our Security &amp; Privacy Team</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                For questions regarding privacy, GDPR/CCPA data export requests, or security vulnerability disclosures, please reach our administrative office directly:
              </p>
              <div className="p-4 rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] font-mono text-xs space-y-1 text-[#0D0D0C]">
                <p><strong>Security &amp; Privacy Contact:</strong> {siteConfig.supportEmail}</p>
                <p><strong>Response Target:</strong> Within 1–2 business days</p>
              </div>
            </section>
          </article>
        </div>
      </main>

      <Footer />
    </div>
  );
}
