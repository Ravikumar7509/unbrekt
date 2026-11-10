import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, Lock, Eye, Trash2, Mail } from 'lucide-react';
import { siteConfig } from '../../config/site';
import { BrandLogo } from '../../shared/ui/BrandLogo';

/** Privacy Policy page compliant with Google & GitHub OAuth verification guidelines. */
export default function PrivacyPolicyPage() {
  const lastUpdated = 'November 5, 2026';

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
            <span>Return to App</span>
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
              Effective Date: {lastUpdated} · Version 2.0 · {siteConfig.url.replace(/^https?:\/\//, '')}
            </p>
          </div>

          <article className="space-y-8 font-sans text-[#3A3832] leading-relaxed">
            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <Eye className="w-4 h-4 text-[#1F5A3A]" />
                <span>1. Information We Collect</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                {siteConfig.name} collects the minimum necessary data to provide real-time MCP server monitoring, dependency drift tracking, and account security:
              </p>
              <ul className="list-disc pl-5 space-y-1.5 text-xs font-mono text-[#3A3832]">
                <li><strong className="text-[#0D0D0C]">Account Identifiers:</strong> Name, email address, password hash (argon2/bcrypt), and OAuth provider IDs when using Google or GitHub authentication.</li>
                <li><strong className="text-[#0D0D0C]">MCP &amp; Agent Configurations:</strong> Endpoint URLs, tool manifests, tool schemas, and encrypted bearer tokens provided for MCP server discovery.</li>
                <li><strong className="text-[#0D0D0C]">System Logs:</strong> IP address (truncated for rate limiting), user-agent header, and audit timestamps of dependency scans and alerts.</li>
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
                <li><strong className="text-[#0D0D0C]">Zero Plaintext Storage:</strong> API keys, bearer tokens, and webhook secrets are encrypted at rest using AES-256-GCM authenticated cipher.</li>
                <li><strong className="text-[#0D0D0C]">Transport Security:</strong> All client-to-server and server-to-MCP communications are enforced through TLS 1.3 encryption.</li>
                <li><strong className="text-[#0D0D0C]">Anti-Abuse Protections:</strong> Server-side brute-force locking, timing-safe cryptographic comparisons, and SSRF filtering to block cloud metadata addresses.</li>
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
                3. Google &amp; GitHub OAuth Integration
              </h2>
              <p className="text-sm text-[#6B675C]">
                When you choose to sign in with Google or GitHub, we request only basic profile permissions (<code className="bg-[#F3F1EA] border border-[#DCD8CB] px-1.5 py-0.5 rounded font-mono text-xs text-[#0D0D0C]">openid, email, profile</code>). We never request write access to your repositories or Google Drive. We do not sell or transfer your OAuth data to data brokers or third-party advertisers.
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
                <li><strong className="text-[#0D0D0C]">Database Hosting:</strong> MongoDB Atlas (SOC 2 Type II certified cloud storage).</li>
                <li><strong className="text-[#0D0D0C]">Email Delivery:</strong> Google SMTP &amp; Nodemailer for one-time verification passwords and critical drift alerts.</li>
                <li><strong className="text-[#0D0D0C]">Web Analytics:</strong> {siteConfig.name} does not use tracking cookies, Google Analytics, or third-party behavioral trackers.</li>
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-[#D8341B]" />
                <span>5. Data Retention &amp; Deletion Rights</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                You maintain full ownership of your data. You may delete your account and all associated MCP snapshots, change logs, and configurations at any time directly through the {siteConfig.name} Settings console or by calling <code className="bg-[#F3F1EA] border border-[#DCD8CB] px-1.5 py-0.5 rounded font-mono text-xs text-[#0D0D0C]">DELETE /api/auth/me</code>. Once confirmed, all user records are permanently purged within 24 hours.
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
                <p><strong>Primary Administrative Contact:</strong> {siteConfig.adminEmail}</p>
                <p><strong>Support Channel:</strong> {siteConfig.supportEmail}</p>
                <p><strong>Response SLA:</strong> Within 24 business hours</p>
              </div>
            </section>
          </article>
        </div>
      </main>
    </div>
  );
}
