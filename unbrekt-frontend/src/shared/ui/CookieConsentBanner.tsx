import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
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

/**
 * Interactive Cookie & LocalStorage Governance Banner + Preferences Modal.
 * Appears smoothly from right-to-left only after the page finishes loading.
 */
export function CookieConsentBanner() {
  const [visible, setVisible] = useState(false);
  const [showCustomize, setShowCustomize] = useState(false);
  const [functional, setFunctional] = useState(true);
  const [telemetry, setTelemetry] = useState(false);

  useEffect(() => {
    let timerId: number | undefined;
    let hasConsent = false;

    try {
      const saved = localStorage.getItem(CONSENT_STORAGE_KEY);
      if (saved) {
        hasConsent = true;
        const parsed = JSON.parse(saved) as CookiePreferences;
        setFunctional(parsed.functional ?? true);
        setTelemetry(parsed.telemetry ?? false);
      }
    } catch {
      hasConsent = false;
    }

    const scheduleReveal = () => {
      timerId = window.setTimeout(() => {
        setVisible(true);
      }, 900);
    };

    const handleLoad = () => {
      scheduleReveal();
    };

    if (!hasConsent) {
      if (document.readyState === 'complete') {
        scheduleReveal();
      } else {
        window.addEventListener('load', handleLoad, { once: true });
      }
    }

    const handleOpenSettings = () => {
      if (timerId) window.clearTimeout(timerId);
      setVisible(true);
      setShowCustomize(true);
    };

    window.addEventListener('unbrekt:open-cookie-settings', handleOpenSettings);
    return () => {
      if (timerId) window.clearTimeout(timerId);
      window.removeEventListener('load', handleLoad);
      window.removeEventListener('unbrekt:open-cookie-settings', handleOpenSettings);
    };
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

  return (
    <AnimatePresence>
      {visible && (
        <motion.aside
          aria-label="Cookie and storage preferences"
          initial={{ opacity: 0, x: 140 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 140 }}
          transition={{ type: 'spring', stiffness: 260, damping: 26, mass: 0.9 }}
          className="fixed bottom-3 right-3 left-3 sm:left-auto sm:bottom-6 sm:right-6 sm:w-full sm:max-w-lg z-50"
        >
          <div className="rounded-xl border border-[#DCD8CB] bg-white shadow-2xl overflow-hidden text-[#0D0D0C]">
            {/* Header Bar matching Unbrekt Editorial Surfaces */}
            <div className="bg-[#F3F1EA] border-b border-[#DCD8CB] px-3 sm:px-4 py-2 sm:py-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0 flex items-center gap-1.5 sm:gap-2 font-mono text-[10px] sm:text-[11px] font-bold uppercase tracking-tight sm:tracking-wider text-[#1F5A3A]">
                <Cookie className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate whitespace-nowrap">Cookie &amp; Storage Governance</span>
              </div>
              {showCustomize ? (
                <button
                  type="button"
                  onClick={() => setShowCustomize(false)}
                  aria-label="Back to summary"
                  className="p-1 shrink-0 rounded hover:bg-[#ECE9DF] text-[#6B675C] hover:text-[#0D0D0C] transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <span className="shrink-0 whitespace-nowrap font-mono text-[9px] sm:text-[10px] uppercase tracking-tight sm:tracking-wider text-[#6B675C]">
                  Zero Ad Trackers
                </span>
              )}
            </div>

            {/* Body */}
            <div className="p-3.5 sm:p-5 space-y-3.5 sm:space-y-4 max-h-[82vh] overflow-y-auto">
              {!showCustomize ? (
                <>
                  <p className="text-xs sm:text-[13px] text-[#6B675C] leading-relaxed font-sans">
                    <strong className="text-[#0D0D0C]">{siteConfig.name}</strong> uses strictly necessary browser storage (
                    <code className="bg-[#F3F1EA] border border-[#DCD8CB] text-[#0D0D0C] px-1.5 py-0.5 rounded font-mono text-[11px]">
                      unbrekt_token
                    </code>
                    ) for session authentication, CSRF protection, and currency preferences. We never sell data or run third-party advertising trackers. Read our{' '}
                    <Link
                      to="/cookie-policy"
                      className="font-semibold text-[#1F5A3A] underline underline-offset-2 hover:text-[#0D0D0C] transition-colors"
                    >
                      Cookie Policy
                    </Link>{' '}
                    and{' '}
                    <Link
                      to="/privacy"
                      className="font-semibold text-[#1F5A3A] underline underline-offset-2 hover:text-[#0D0D0C] transition-colors"
                    >
                      Privacy Policy
                    </Link>
                    .
                  </p>

                  <div className="flex flex-nowrap items-center justify-between sm:justify-end gap-1.5 sm:gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowCustomize(true)}
                      className="inline-flex flex-auto sm:flex-initial items-center justify-center gap-1 sm:gap-1.5 px-2 min-[360px]:px-2.5 sm:px-3 py-2 rounded-md border border-[#DCD8CB] bg-[#F3F1EA] hover:bg-[#ECE9DF] text-[#0D0D0C] font-mono text-[9.5px] min-[360px]:text-[10px] sm:text-[11px] font-semibold uppercase tracking-tight sm:tracking-wider whitespace-nowrap transition-colors cursor-pointer"
                    >
                      <Sliders className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#6B675C] shrink-0" />
                      <span>Customize</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => savePreferences({ functional: false, telemetry: false })}
                      className="inline-flex flex-auto sm:flex-initial items-center justify-center gap-1 sm:gap-1.5 px-2 min-[360px]:px-2.5 sm:px-3.5 py-2 rounded-md border border-[#DCD8CB] bg-white hover:bg-[#ECE9DF] text-[#0D0D0C] font-mono text-[9.5px] min-[360px]:text-[10px] sm:text-[11px] font-semibold uppercase tracking-tight sm:tracking-wider whitespace-nowrap transition-colors cursor-pointer"
                    >
                      <span>Essential Only</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => savePreferences({ functional: true, telemetry: true })}
                      className="inline-flex flex-auto sm:flex-initial items-center justify-center gap-1 sm:gap-1.5 px-2.5 min-[360px]:px-3 sm:px-4 py-2 rounded-md bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-mono text-[9.5px] min-[360px]:text-[10px] sm:text-[11px] font-bold uppercase tracking-tight sm:tracking-wider whitespace-nowrap transition-colors cursor-pointer"
                    >
                      <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                      <span>Accept All</span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="space-y-2.5">
                  <div className="p-3 rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-bold font-mono uppercase text-[#0D0D0C] flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#1F5A3A] shrink-0" />
                        <span>1. Strictly Necessary</span>
                      </div>
                      <p className="text-[11px] text-[#6B675C] mt-0.5 leading-relaxed">
                        Required for JWT session tokens, OAuth CSRF verification, and rate limiting.
                      </p>
                    </div>
                    <span className="text-[10px] font-mono font-bold uppercase bg-[#E3EFE7] text-[#1F5A3A] border border-[#1F5A3A]/20 px-2 py-0.5 rounded whitespace-nowrap shrink-0">
                      Always Active
                    </span>
                  </div>

                  <label className="p-3 rounded-lg bg-white border border-[#DCD8CB] hover:border-[#B9B8AE] flex items-start justify-between gap-3 cursor-pointer transition-colors">
                    <div className="min-w-0">
                      <div className="text-xs font-bold font-mono uppercase text-[#0D0D0C]">
                        2. Functional Preferences
                      </div>
                      <p className="text-[11px] text-[#6B675C] mt-0.5 leading-relaxed">
                        Remembers your billing currency (INR / USD) and sidebar state.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={functional}
                      onChange={(e) => setFunctional(e.target.checked)}
                      className="mt-1 w-4 h-4 accent-[#1F5A3A] cursor-pointer shrink-0"
                    />
                  </label>

                  <label className="p-3 rounded-lg bg-white border border-[#DCD8CB] hover:border-[#B9B8AE] flex items-start justify-between gap-3 cursor-pointer transition-colors">
                    <div className="min-w-0">
                      <div className="text-xs font-bold font-mono uppercase text-[#0D0D0C]">
                        3. Diagnostic Telemetry
                      </div>
                      <p className="text-[11px] text-[#6B675C] mt-0.5 leading-relaxed">
                        Anonymous client fault metrics to improve MCP schema diff speeds.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={telemetry}
                      onChange={(e) => setTelemetry(e.target.checked)}
                      className="mt-1 w-4 h-4 accent-[#1F5A3A] cursor-pointer shrink-0"
                    />
                  </label>

                  <div className="flex flex-nowrap items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => savePreferences({ functional: false, telemetry: false })}
                      className="inline-flex flex-1 sm:flex-initial items-center justify-center px-3 sm:px-3.5 py-2 rounded-md border border-[#DCD8CB] bg-white hover:bg-[#ECE9DF] text-[10.5px] sm:text-xs font-mono font-semibold uppercase whitespace-nowrap text-[#0D0D0C] transition-colors cursor-pointer"
                    >
                      Reject Optional
                    </button>
                    <button
                      type="button"
                      onClick={() => savePreferences({ functional, telemetry })}
                      className="inline-flex flex-1 sm:flex-initial items-center justify-center px-3.5 sm:px-4 py-2 rounded-md bg-[#C8F031] hover:bg-[#B8DD22] text-[10.5px] sm:text-xs font-mono font-bold uppercase whitespace-nowrap text-[#0D0D0C] transition-colors cursor-pointer"
                    >
                      Save Preferences
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
