import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, Lock, Eye, Trash2, Mail } from 'lucide-react';
import { siteConfig } from '../../config/site';

/** Privacy Policy page compliant with Google & GitHub OAuth verification guidelines. */
export default function PrivacyPolicyPage() {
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
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Privacy & Data Protection</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight font-sans text-[#0D0D0C] mb-3">
            Privacy Policy
          </h1>
          <p className="text-xs font-mono text-[#6B675C]">
            Effective Date: {lastUpdated} · Version 2.0
          </p>
        </div>

        <article className="prose prose-sm max-w-none space-y-8 font-sans text-[#3A3832] leading-relaxed">
          <section className="space-y-3">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
              <Eye className="w-4 h-4 text-[#1F5A3A]" />
              <span>1. Information We Collect</span>
            </h2>
            <p className="text-sm">
              {siteConfig.name} collects the minimum necessary data to provide real-time MCP server monitoring, dependency drift tracking, and account security:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-xs font-mono">
              <li><strong>Account Identifiers:</strong> Name, email address, password hash (argon2/bcrypt), and OAuth provider IDs when using Google or GitHub authentication.</li>
              <li><strong>MCP & Agent Configurations:</strong> Endpoint URLs, tool manifests, tool schemas, and encrypted bearer tokens provided for MCP server discovery.</li>
              <li><strong>System Logs:</strong> IP address (truncated for rate limiting), user-agent header, and audit timestamps of dependency scans and alerts.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#1F5A3A]" />
              <span>2. Encryption & Security Standards</span>
            </h2>
            <p className="text-sm">
              Security is our core product premise. All sensitive data entrusted to {siteConfig.name} is secured using industry-standard protocols:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-xs font-mono">
              <li><strong>Zero Plaintext Storage:</strong> API keys, bearer tokens, and webhook secrets are encrypted at rest using AES-256-GCM authenticated cipher.</li>
              <li><strong>Transport Security:</strong> All client-to-server and server-to-MCP communications are enforced through TLS 1.3 encryption.</li>
              <li><strong>Anti-Abuse Protections:</strong> Server-side brute-force locking, timing-safe cryptographic comparisons, and SSRF filtering to block cloud metadata addresses.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
              3. Google & GitHub OAuth Integration
            </h2>
            <p className="text-sm">
              When you choose to sign in with Google or GitHub, we request only basic profile permissions (<code className="bg-[#F3F1EA] px-1 py-0.5 rounded font-mono text-xs">openid, email, profile</code>). We never request write access to your repositories or Google Drive. We do not sell or transfer your OAuth data to data brokers or third-party advertisers.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
              4. Third-Party Service Providers
            </h2>
            <p className="text-sm">
              We work with verified infrastructure partners who process data on our behalf under strict confidentiality agreements:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-xs font-mono">
              <li><strong>Database Hosting:</strong> MongoDB Atlas (SOC 2 Type II certified cloud storage).</li>
              <li><strong>Email Delivery:</strong> Google SMTP & Nodemailer for one-time verification passwords and critical drift alerts.</li>
              <li><strong>Web Analytics:</strong> {siteConfig.name} does not use tracking cookies, Google Analytics, or third-party behavioral trackers.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-[#D8341B]" />
              <span>5. Data Retention & Deletion Rights</span>
            </h2>
            <p className="text-sm">
              You maintain full ownership of your data. You may delete your account and all associated MCP snapshots, change logs, and configurations at any time directly through the {siteConfig.name} Settings console or by calling <code className="bg-[#F3F1EA] px-1 py-0.5 rounded font-mono text-xs">DELETE /api/auth/me</code>. Once confirmed, all user records are permanently purged within 24 hours.
            </p>
          </section>

          <section className="space-y-3 pb-8 border-b border-[#DCD8CB]">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#1F5A3A]" />
              <span>6. Contact Our Security & Privacy Team</span>
            </h2>
            <p className="text-sm">
              For questions regarding privacy, GDPR/CCPA data export requests, or security vulnerability disclosures, please reach our administrative office directly:
            </p>
            <div className="p-4 rounded-xl bg-[#F3F1EA] border border-[#DCD8CB] font-mono text-xs space-y-1">
              <p><strong>Primary Administrative Contact:</strong> {siteConfig.adminEmail}</p>
              <p><strong>Support Channel:</strong> {siteConfig.supportEmail}</p>
              <p><strong>Response SLA:</strong> Within 24 business hours</p>
            </div>
          </section>
        </article>
      </main>
    </div>
  );
}
