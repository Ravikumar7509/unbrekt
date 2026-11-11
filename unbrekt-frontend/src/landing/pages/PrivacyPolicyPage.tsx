import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, Lock, Eye, Trash2, Mail } from 'lucide-react';
import { siteConfig } from '../../config/site';
import { BrandLogo } from '../../shared/ui/BrandLogo';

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
                <li><strong className="text-[#0D0D0C]">Account &amp; Billing Identifiers:</strong> Name, email address, password hash (bcrypt), optional TOTP 2FA secret, OAuth provider IDs (Google/GitHub), and Stripe/Razorpay customer &amp; subscription IDs when paid upgrades or auto-renew billing are selected.</li>
                <li><strong className="text-[#0D0D0C]">MCP Contracts, CLI Pushes &amp; Opt-In Discovery:</strong> Endpoint URLs, read-only tool manifests/descriptions/schemas (including sanitized <code className="text-[#0D0D0C]">stdio://</code> descriptors pushed by <code className="text-[#0D0D0C]">@unbrekt/cli</code>—local <code className="text-[#0D0D0C]">stdio</code> commands are never executed on Unbrekt cloud infrastructure), encrypted bearer tokens, and optional opt-in GitHub repository metadata/matched agent mappings when initiated in a project.</li>
                <li><strong className="text-[#0D0D0C]">Security, Canary &amp; Audit Metadata:</strong> Deterministic security rule matches (tool-poisoning findings &amp; evidence snippets), optional opt-in read-only canary status/latency results, IP addresses (for rate limiting), and audit timestamps. Your schemas are inspected server-side and are never forwarded to third-party LLM providers.</li>
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#1F5A3A]" />
                <span>2. Encryption &amp; Security Standards</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                Security is our core product premise. All sensitive data entrusted to {siteConfig.name} is secured using industry-standard protocols:
              </p>
              <ul className="list-disc pl-5 space-y-1.5 text-xs font-mono text-[#3A3832]">
                <li><strong className="text-[#0D0D0C]">Zero Plaintext Secrets:</strong> Upstream bearer tokens, Slack webhook URLs, optional per-project GitHub Personal Access Tokens (PATs), and payment gateway keys are encrypted at rest with AES-256-GCM authenticated cipher. Scoped CLI API keys (<code className="text-[#0D0D0C]">ubk_...</code>) are stored strictly as one-way SHA-256 hashes and can only push schema snapshots.</li>
                <li><strong className="text-[#0D0D0C]">Transport Security:</strong> All client-to-server and server-to-MCP communications are protected in transit via HTTPS/TLS encryption.</li>
                <li><strong className="text-[#0D0D0C]">Anti-Abuse Protections:</strong> Server-side brute-force locking, timing-safe cryptographic comparisons, webhook signature verification, and DNS-pinning SSRF filtering to block private networks and cloud metadata addresses.</li>
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
                3. Google &amp; GitHub OAuth vs. Optional Project GitHub PATs
              </h2>
              <p className="text-sm text-[#6B675C]">
                When you choose to sign in with Google or GitHub, we request only read-only identity and email permissions — Google (<code className="bg-[#F3F1EA] border border-[#DCD8CB] px-1.5 py-0.5 rounded font-mono text-xs text-[#0D0D0C]">openid, email, profile</code>) and GitHub (<code className="bg-[#F3F1EA] border border-[#DCD8CB] px-1.5 py-0.5 rounded font-mono text-xs text-[#0D0D0C]">read:user, user:email</code>). We never request repository write scopes during OAuth sign-in, and we never sell or transfer your OAuth data to third parties. If you opt in to private repository agent discovery or automated multi-file GitHub remediation PRs, you provide an explicit per-project Personal Access Token (PAT) inside Project Integrations, which is AES-256-GCM encrypted and removable at any time.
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
                <li><strong className="text-[#0D0D0C]">Database Hosting:</strong> Managed MongoDB cloud storage for workspace metadata, schema snapshots, API key hashes, and change records.</li>
                <li><strong className="text-[#0D0D0C]">Payment Processors:</strong> Stripe and Razorpay process checkout orders and recurring subscription lifecycle webhooks when paid upgrades are selected.</li>
                <li><strong className="text-[#0D0D0C]">Email Delivery:</strong> SMTP / transactional email delivery providers for one-time verification codes and critical drift alerts.</li>
                <li><strong className="text-[#0D0D0C]">Web Analytics:</strong> {siteConfig.name} does not use tracking cookies, Google Analytics, or third-party behavioral trackers.</li>
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-[#D8341B]" />
                <span>5. Data Retention &amp; Deletion Rights</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                You maintain full ownership of your data. You may delete your account and all associated MCP snapshots, change logs, and configurations at any time directly through the {siteConfig.name} Settings console or by calling <code className="bg-[#F3F1EA] border border-[#DCD8CB] px-1.5 py-0.5 rounded font-mono text-xs text-[#0D0D0C]">DELETE /api/auth/me</code>. Upon confirmation, all associated user records are permanently deleted from active database collections.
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
    </div>
  );
}
