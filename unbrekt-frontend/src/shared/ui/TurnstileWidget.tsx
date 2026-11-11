import { useEffect, useRef, useState } from 'react';
import { usePublicConfig } from '../hooks/usePublicConfig';
import { siteConfig } from '../../config/site';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement | string,
        options: {
          sitekey: string;
          theme?: 'light' | 'dark' | 'auto';
          size?: 'normal' | 'compact' | 'flexible';
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: (errorCode?: string) => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

let turnstileScriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.getElementById('cf-turnstile-script') as HTMLScriptElement | null;
    if (existing) {
      if (window.turnstile) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Turnstile script failed to load')), {
        once: true
      });
      return;
    }

    const script = document.createElement('script');
    script.id = 'cf-turnstile-script';
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      turnstileScriptPromise = null;
      reject(new Error('Failed to load Cloudflare Turnstile script'));
    };
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

interface TurnstileWidgetProps {
  onTokenChange: (token: string | null) => void;
  resetKey?: number;
  className?: string;
}

/**
 * Managed Cloudflare Turnstile widget.
 * Renders automatically only when Turnstile protection is enabled on the backend and a Site Key exists.
 */
export function TurnstileWidget({
  onTokenChange,
  resetKey = 0,
  className = ''
}: TurnstileWidgetProps) {
  const { publicConfig } = usePublicConfig();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenRef = useRef(onTokenChange);

  useEffect(() => {
    onTokenRef.current = onTokenChange;
  }, [onTokenChange]);

  const [widgetError, setWidgetError] = useState<string | null>(null);

  const effectiveSiteKey = (publicConfig.turnstileSiteKey || siteConfig.auth.turnstileSiteKey || '').trim();
  const isActive = publicConfig.turnstileEnabled && Boolean(effectiveSiteKey);

  useEffect(() => {
    if (!isActive) {
      onTokenRef.current(null);
      return;
    }

    let cancelled = false;
    onTokenRef.current(null);

    loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        setWidgetError(null);

        // Clean any leftover instance before rendering
        if (widgetIdRef.current) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {
            // ignore cleanup errors
          }
          widgetIdRef.current = null;
        }

        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: effectiveSiteKey,
          theme: 'light',
          size: 'flexible',
          callback: (token: string) => {
            setWidgetError(null);
            onTokenRef.current(token);
          },
          'expired-callback': () => {
            onTokenRef.current(null);
          },
          'error-callback': () => {
            onTokenRef.current(null);
            setWidgetError(
              'Security widget failed to load for this hostname. Verify Turnstile allowed hostnames & Site Key.'
            );
          }
        });
      })
      .catch(() => {
        if (!cancelled) {
          onTokenRef.current(null);
          setWidgetError('Could not load Cloudflare security verification. Check network or blocker.');
        }
      });

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore unmount cleanup errors
        }
        widgetIdRef.current = null;
      }
    };
  }, [isActive, effectiveSiteKey]);

  // Reset single-use token whenever parent increments resetKey (e.g. failed login / form submit)
  useEffect(() => {
    if (resetKey <= 0 || !isActive || !widgetIdRef.current || !window.turnstile) return;
    onTokenRef.current(null);
    try {
      window.turnstile.reset(widgetIdRef.current);
    } catch {
      // ignore reset errors
    }
  }, [resetKey, isActive]);

  if (!isActive) {
    return null;
  }

  return (
    <div className={`space-y-1.5 ${className}`}>
      <div
        ref={containerRef}
        className="min-h-[65px] rounded-md border border-[#DCD8CB] bg-[#F3F1EA]/50 px-2 py-1.5 flex items-center justify-center overflow-hidden"
      />
      {widgetError && (
        <p className="text-[11px] font-mono text-[#D8341B] leading-snug">{widgetError}</p>
      )}
    </div>
  );
}
