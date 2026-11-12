import { Link } from 'react-router-dom';
import { ArrowLeft, Cookie, ShieldCheck, Sliders, Lock, Database } from 'lucide-react';
import { siteConfig } from '../../config/site';
import { BrandLogo } from '../../shared/ui/BrandLogo';
import { openCookieSettingsModal } from '../../shared/ui/cookieConsentEvents';
import Footer from '../components/Footer';

/** Cookie & Browser Storage Governance Policy Page. */
export default function CookiePolicyPage() {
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
          <div className="mb-8 pb-6 border-b border-[#DCD8CB] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#E3EFE7] border border-[#1F5A3A]/20 text-[11px] font-mono font-bold uppercase tracking-wider text-[#1F5A3A] mb-4">
                <Cookie className="w-3.5 h-3.5" />
                <span>Browser Storage &amp; Privacy</span>
              </div>
              <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight font-sans text-[#0D0D0C] mb-2">
                Cookie &amp; Storage Policy
              </h1>
              <p className="text-xs font-mono text-[#6B675C]">
                Updated: {lastUpdated} · How we use essential cookies &amp; local settings
              </p>
            </div>

            <button
              type="button"
              onClick={openCookieSettingsModal}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Manage Preferences</span>
            </button>
          </div>

          <article className="space-y-8 font-sans text-[#3A3832] leading-relaxed">
            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <Database className="w-4 h-4 text-[#1F5A3A]" />
                <span>1. Zero Tracking &amp; Essential Storage</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                {siteConfig.name} doesn&apos;t use ad trackers, analytics scripts, or third-party marketing cookies. We only store what&apos;s needed to keep you signed in and remember your workspace preferences.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#1F5A3A]" />
                <span>2. What We Store &amp; Why</span>
              </h2>
              <div className="overflow-x-auto rounded-lg border border-[#DCD8CB]">
                <table className="w-full text-left border-collapse text-xs font-mono">
                  <thead className="bg-[#F3F1EA] text-[#0D0D0C] border-b border-[#DCD8CB]">
                    <tr>
                      <th className="p-3">Item</th>
                      <th className="p-3">Type</th>
                      <th className="p-3">Purpose</th>
                      <th className="p-3">Retention</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCD8CB] bg-white">
                    <tr>
                      <td className="p-3 font-bold text-[#0D0D0C]">Account Session</td>
                      <td className="p-3 text-[#1F5A3A]">Essential</td>
                      <td className="p-3 text-[#6B675C]">Keeps you securely signed in to your account.</td>
                      <td className="p-3 text-[#6B675C]">7 Days / Sign out</td>
                    </tr>
                    <tr>
                      <td className="p-3 font-bold text-[#0D0D0C]">Security Check</td>
                      <td className="p-3 text-[#1F5A3A]">Essential</td>
                      <td className="p-3 text-[#6B675C]">Protects your account actions from unauthorized requests.</td>
                      <td className="p-3 text-[#6B675C]">7 Days / Sign out</td>
                    </tr>
                    <tr>
                      <td className="p-3 font-bold text-[#0D0D0C]">Tab Sign-In Sync</td>
                      <td className="p-3 text-[#1F5A3A]">Essential</td>
                      <td className="p-3 text-[#6B675C]">Keeps your login status synced across browser tabs.</td>
                      <td className="p-3 text-[#6B675C]">7 Days / Sign out</td>
                    </tr>
                    <tr>
                      <td className="p-3 font-bold text-[#0D0D0C]">Cookie Preferences</td>
                      <td className="p-3 text-[#1F5A3A]">Essential</td>
                      <td className="p-3 text-[#6B675C]">Remembers the cookie settings you selected.</td>
                      <td className="p-3 text-[#6B675C]">12 Months</td>
                    </tr>
                    <tr>
                      <td className="p-3 font-bold text-[#0D0D0C]">Sidebar Layout</td>
                      <td className="p-3 text-[#6B675C]">Optional</td>
                      <td className="p-3 text-[#6B675C]">Remembers whether your dashboard sidebar is open or collapsed.</td>
                      <td className="p-3 text-[#6B675C]">Saved locally</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <section className="space-y-3 pt-2">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#1F5A3A]" />
                <span>3. Managing Your Preferences</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                You can update your preferences anytime using <button type="button" onClick={openCookieSettingsModal} className="underline font-semibold text-[#1F5A3A] hover:text-[#0D0D0C] cursor-pointer">Manage Preferences</button> above or by clearing site data in your browser settings.
              </p>
            </section>
          </article>
        </div>
      </main>

      <Footer />
    </div>
  );
}
