import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, Cookie, Sliders, X, Check } from 'lucide-react';
import { siteConfig } from '../../config/site';

const CONSENT_STORAGE_KEY = 'unbrekt_cookie_consent_v1';

export interface CookiePreferences {
  essential: boolean;
  functional: boolean;
  telemetry: boolean;
  updatedAt: string;
}

export function openCookieSettingsModal(): void {
  window.dispatchEvent(new CustomEvent('unbrekt:open-cookie-settings'));
}

/** Interactive Cookie & LocalStorage Governance Banner + Preferences Modal. */
export function CookieConsentBanner() {
  const [visible, setVisible] = useState(false);
  const [showCustomize, setShowCustomize] = useState(false);
  const [functional, setFunctional] = useState(true);
  const [telemetry, setTelemetry] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(CONSENT_STORAGE_KEY);
      if (!saved) {
        setVisible(true);
      } else {
        const parsed = JSON.parse(saved) as CookiePreferences;
        setFunctional(parsed.functional ?? true);
        setTelemetry(parsed.telemetry ?? false);
      }
    } catch {
      setVisible(true);
    }

    const handleOpenSettings = () => {
      setVisible(true);
      setShowCustomize(true);
    };

    window.addEventListener('unbrekt:open-cookie-settings', handleOpenSettings);
    return () => window.removeEventListener('unbrekt:open-cookie-settings', handleOpenSettings);
  }, []);

  const savePreferences = (prefs: { functional: boolean; telemetry: boolean }) => {
    const payload: CookiePreferences = {
      essential: true,
      functional: prefs.functional,
      telemetry: prefs.telemetry,
      updatedAt: new Date().toISOString()
    };
    try {
      localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
    setFunctional(prefs.functional);
    setTelemetry(prefs.telemetry);
    setShowCustomize(false);
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div className="fixed bottom-4 inset-x-4 sm:left-auto sm:right-6 sm:max-w-xl z-50">
      <div className="rounded-2xl border-2 border-[#0D0D0C] bg-white shadow-[6px_6px_0px_#0D0D0C] overflow-hidden text-[#0D0D0C]">
        {/* Header Bar */}
        <div className="bg-[#0D0D0C] text-[#F3F1EA] px-4 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-wider text-[#C8F031]">
            <Cookie className="w-3.5 h-3.5" />
            <span>Cookie & Storage Governance</span>
          </div>
          {showCustomize && (
            <button
              type="button"
              onClick={() => setShowCustomize(false)}
              className="text-[#A8A59A] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4">
          {!showCustomize ? (
            <>
              <p className="text-xs sm:text-sm text-[#3A3832] leading-relaxed">
                <strong>{siteConfig.name}</strong> uses strictly necessary browser storage (
                <code className="bg-[#F3F1EA] px-1 py-0.5 rounded font-mono text-[11px]">
                  unbrekt_token
                </code>
                ) for session authentication, CSRF protection, and currency preferences. We never sell data or run third-party advertising trackers. Read our{' '}
                <Link
                  to="/cookie-policy"
                  className="font-semibold text-[#0D0D0C] underline underline-offset-2 hover:text-[#1F5A3A]"
                >
                  Cookie Policy
                </Link>{' '}
                and{' '}
                <Link
                  to="/privacy"
                  className="font-semibold text-[#0D0D0C] underline underline-offset-2 hover:text-[#1F5A3A]"
                >
                  Privacy Policy
                </Link>
                .
              </p>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCustomize(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA] hover:bg-[#E6E2D6] text-[#0D0D0C] font-mono text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer"
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Customize</span>
                </button>
                <button
                  type="button"
                  onClick={() => savePreferences({ functional: false, telemetry: false })}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#0D0D0C] bg-white hover:bg-[#F3F1EA] text-[#0D0D0C] font-mono text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer"
                >
                  <span>Essential Only</span>
                </button>
                <button
                  type="button"
                  onClick={() => savePreferences({ functional: true, telemetry: true })}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#0D0D0C] bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-mono text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Accept All</span>
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="p-3 rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-bold font-mono uppercase text-[#0D0D0C] flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#1F5A3A]" />
                    <span>1. Strictly Necessary (Authentication & Security)</span>
                  </div>
                  <p className="text-[11px] text-[#6B675C] mt-0.5">
                    Required for JWT session tokens, OAuth CSRF state verification, and rate-limit headers.
                  </p>
                </div>
                <span className="text-[10px] font-mono font-bold uppercase bg-[#0D0D0C] text-[#C8F031] px-2 py-0.5 rounded shrink-0">
                  Always Active
                </span>
              </div>

              <label className="p-3 rounded-lg bg-white border border-[#DCD8CB] flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-bold font-mono uppercase text-[#0D0D0C]">
                    2. Functional Preferences (Currency & UI State)
                  </div>
                  <p className="text-[11px] text-[#6B675C] mt-0.5">
                    Remembers your preferred billing currency (INR / USD) and dashboard filter state.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={functional}
                  onChange={(e) => setFunctional(e.target.checked)}
                  className="mt-1 w-4 h-4 accent-[#0D0D0C] cursor-pointer"
                />
              </label>

              <label className="p-3 rounded-lg bg-white border border-[#DCD8CB] flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-bold font-mono uppercase text-[#0D0D0C]">
                    3. Diagnostic Performance Telemetry
                  </div>
                  <p className="text-[11px] text-[#6B675C] mt-0.5">
                    Anonymous client fault metrics to improve MCP schema diff rendering speeds.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={telemetry}
                  onChange={(e) => setTelemetry(e.target.checked)}
                  className="mt-1 w-4 h-4 accent-[#0D0D0C] cursor-pointer"
                />
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => savePreferences({ functional: false, telemetry: false })}
                  className="px-3 py-1.5 rounded-lg border border-[#DCD8CB] text-xs font-mono font-bold uppercase hover:bg-[#F3F1EA] cursor-pointer"
                >
                  Reject Optional
                </button>
                <button
                  type="button"
                  onClick={() => savePreferences({ functional, telemetry })}
                  className="px-4 py-1.5 rounded-lg border border-[#0D0D0C] bg-[#C8F031] hover:bg-[#B8DD22] text-xs font-mono font-bold uppercase text-[#0D0D0C] cursor-pointer"
                >
                  Save Preferences
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
