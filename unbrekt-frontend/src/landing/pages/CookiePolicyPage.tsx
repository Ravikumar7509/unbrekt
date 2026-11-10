import { Link } from 'react-router-dom';
import { ArrowLeft, Cookie, ShieldCheck, Sliders, Lock, Database } from 'lucide-react';
import { siteConfig } from '../../config/site';
import { BrandLogo } from '../../shared/ui/BrandLogo';
import { openCookieSettingsModal } from '../../shared/ui/CookieConsentBanner';

/** Cookie & Browser Storage Governance Policy Page. */
export default function CookiePolicyPage() {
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
        <div className="mb-10 pb-8 border-b border-[#DCD8CB] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-[#F3F1EA] border border-[#DCD8CB] text-[11px] font-mono font-bold uppercase tracking-wider text-[#1F5A3A] mb-4">
              <Cookie className="w-3.5 h-3.5" />
              <span>Browser Storage & ePrivacy</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight font-sans text-[#0D0D0C] mb-3">
              Cookie & Storage Policy
            </h1>
            <p className="text-xs font-mono text-[#6B675C]">
              Effective Date: {lastUpdated} · GDPR & DPDP Compliant
            </p>
          </div>

          <button
            type="button"
            onClick={openCookieSettingsModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] border border-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider cursor-pointer self-start sm:self-end"
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Manage Cookie Preferences</span>
          </button>
        </div>

        <article className="prose prose-sm max-w-none space-y-8 font-sans text-[#3A3832] leading-relaxed">
          <section className="space-y-3">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#1F5A3A]" />
              <span>1. Zero Ad-Tracking Commitment</span>
            </h2>
            <p className="text-sm">
              {siteConfig.name} is an enterprise developer security tool. We do <strong>not</strong> use cross-site advertising cookies, behavioral retargeting pixels, or third-party data broker scripts. Browser storage is strictly limited to authentication, security integrity, and user-selected interface preferences.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
              <Database className="w-4 h-4 text-[#1F5A3A]" />
              <span>2. Storage Keys & Cookies Used</span>
            </h2>
            <div className="overflow-x-auto rounded-xl border border-[#DCD8CB] bg-white">
              <table className="w-full text-left border-collapse font-mono text-xs">
                <thead>
                  <tr className="bg-[#F3F1EA] border-b border-[#DCD8CB] text-[#0D0D0C]">
                    <th className="p-3 font-bold uppercase">Key / Identifier</th>
                    <th className="p-3 font-bold uppercase">Category</th>
                    <th className="p-3 font-bold uppercase">Expiry</th>
                    <th className="p-3 font-bold uppercase">Purpose</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCD8CB]">
                  <tr>
                    <td className="p-3 font-bold text-[#0D0D0C]">unbrekt_token</td>
                    <td className="p-3 text-[#1F5A3A] font-bold">Essential</td>
                    <td className="p-3">7 Days</td>
                    <td className="p-3">Signed JWT session token authenticating API requests.</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-bold text-[#0D0D0C]">unbrekt_cookie_consent_v1</td>
                    <td className="p-3 text-[#1F5A3A] font-bold">Essential</td>
                    <td className="p-3">1 Year</td>
                    <td className="p-3">Stores your cookie banner consent preferences.</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-bold text-[#0D0D0C]">oauth_state</td>
                    <td className="p-3 text-[#1F5A3A] font-bold">Security</td>
                    <td className="p-3">10 Minutes</td>
                    <td className="p-3">Cryptographic nonce preventing Login CSRF during Google/GitHub OAuth.</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-3 pb-8 border-b border-[#DCD8CB]">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#1F5A3A]" />
              <span>3. How to Revoke or Clear Storage</span>
            </h2>
            <p className="text-sm">
              Logging out of {siteConfig.name} immediately purges your <code className="bg-[#F3F1EA] px-1 py-0.5 rounded font-mono text-xs">unbrekt_token</code> session key. You can also modify your consent choices at any time by clicking the <strong>Manage Cookie Preferences</strong> button above or in the site footer.
            </p>
          </section>
        </article>
      </main>
    </div>
  );
}
