import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ShieldCheck,
  KeyRound,
  Server,
  Bug,
  Mail
} from 'lucide-react';
import { siteConfig } from '../../config/site';
import { BrandLogo } from '../../shared/ui/BrandLogo';

/** Enterprise Security Architecture, Compliance & Responsible Vulnerability Disclosure Policy. */
export default function SecurityPolicyPage() {
  const lastUpdated = 'November 11, 2026';

  return (
    <div className="min-h-screen bg-[#FDFCF7] text-[#0D0D0C] selection:bg-[#C8F031] selection:text-[#0D0D0C]">
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 bg-[#FDFCF7]/90 backdrop-blur-md border-b border-[#DCD8CB]">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link to="/" className="inline-flex group">
            <BrandLogo size="sm" />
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
            <span>Trust & Responsible Disclosure</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight font-sans text-[#0D0D0C] mb-3">
            Security & Responsible Disclosure Policy
          </h1>
          <p className="text-xs font-mono text-[#6B675C]">
            Effective Date: {lastUpdated} · Domain Scope: unbrekt.com &amp; api.unbrekt.com
          </p>
        </div>

        <article className="prose prose-sm max-w-none space-y-8 font-sans text-[#3A3832] leading-relaxed">
          <section className="space-y-3">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#1F5A3A]" />
              <span>1. Cryptographic Architecture</span>
            </h2>
            <ul className="list-disc pl-5 space-y-1.5 text-xs font-mono">
              <li>
                <strong>At-Rest Credential Encryption:</strong> All MCP bearer tokens and upstream API secrets are encrypted using <strong>AES-256-GCM</strong> with per-record 96-bit initialization vectors (IV) and 128-bit authentication tags.
              </li>
              <li>
                <strong>Password &amp; OTP Hashing:</strong> User passwords are salted and hashed with Bcrypt (cost factor 10). Email verification OTPs and password reset tokens are hashed with SHA-256 and verified via constant-time <code className="bg-[#F3F1EA] px-1 py-0.5 rounded">crypto.timingSafeEqual</code> comparisons.
              </li>
              <li>
                <strong>Transport Security:</strong> All traffic across <code className="bg-[#F3F1EA] px-1 py-0.5 rounded">unbrekt.com</code> and <code className="bg-[#F3F1EA] px-1 py-0.5 rounded">api.unbrekt.com</code> enforces HTTPS / TLS 1.3 with strict Helmet HTTP security headers.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
              <Server className="w-4 h-4 text-[#1F5A3A]" />
              <span>2. Scanner Isolation &amp; Anti-SSRF Guardrails</span>
            </h2>
            <p className="text-sm">
              Our autonomous MCP and OpenAI schema scanner enforces strict outbound network protections:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-xs font-mono">
              <li>Blocks cloud metadata services (<code className="bg-[#F3F1EA] px-1 py-0.5 rounded">169.254.169.254</code>), RFC1918 private networks, IPv6 loopback addresses, and alternate IP encodings.</li>
              <li>Disables automatic HTTP 301/302 redirect following on untrusted endpoints (`redirect: &apos;error&apos;`).</li>
              <li>Enforces a 2MB response stream memory ceiling and 20-second execution timeout per scan.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
              <Bug className="w-4 h-4 text-[#1F5A3A]" />
              <span>3. Vulnerability Disclosure &amp; Safe Harbor Policy</span>
            </h2>
            <p className="text-sm">
              We welcome reports from independent security researchers. If you discover a security vulnerability in <code className="bg-[#F3F1EA] px-1 py-0.5 rounded">unbrekt.com</code> or <code className="bg-[#F3F1EA] px-1 py-0.5 rounded">api.unbrekt.com</code>, we pledge safe harbor when you:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-xs font-mono">
              <li>Report the finding privately with reproduction steps before any public disclosure.</li>
              <li>Avoid accessing, modifying, or deleting data belonging to other users (test only against your own accounts).</li>
              <li>Refrain from executing volumetric DDoS or automated brute-force attacks against production infrastructure.</li>
            </ul>
          </section>

          <section className="space-y-3 pb-8 border-b border-[#DCD8CB]">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#1F5A3A]" />
              <span>4. Reporting a Security Vulnerability</span>
            </h2>
            <div className="p-4 rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] font-mono text-xs space-y-1">
              <div>
                <strong>Security Contact:</strong>{' '}
                <a href={`mailto:${siteConfig.supportEmail}?subject=${encodeURIComponent('[Security Disclosure] Unbrekt Vulnerability Report')}`} className="text-[#1F5A3A] underline">
                  {siteConfig.supportEmail}
                </a>
              </div>
              <div><strong>Initial Triage SLA:</strong> Within 24 Hours</div>
              <div><strong>Remediation Target:</strong> Critical &le; 48 Hours · High &le; 7 Days</div>
            </div>
          </section>
        </article>
      </main>
    </div>
  );
}
