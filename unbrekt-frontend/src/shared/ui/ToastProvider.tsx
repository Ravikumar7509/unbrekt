import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import {
  ToastContext,
  type ToastAction,
  type ToastContextValue,
  type ToastInput,
  type ToastVariant
} from './useToast';

interface ToastItem {
  id: string;
  message: string;
  title?: string;
  variant: ToastVariant;
  durationMs: number;
  action?: ToastAction;
}

const MAX_VISIBLE_TOASTS = 3;

const DEFAULT_DURATIONS: Record<ToastVariant, number> = {
  success: 4000,
  info: 4500,
  warning: 6000,
  error: 6500
};

const VARIANT_STYLES: Record<
  ToastVariant,
  {
    container: string;
    iconWrap: string;
    titleColor: string;
    accentBar: string;
    actionBtn: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  success: {
    container: 'bg-white border-[#1F5A3A]/35 text-[#0D0D0C]',
    iconWrap: 'bg-[#E3EFE7] text-[#1F5A3A]',
    titleColor: 'text-[#1F5A3A]',
    accentBar: 'bg-[#1F5A3A]',
    actionBtn: 'bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C]',
    Icon: CheckCircle2
  },
  error: {
    container: 'bg-white border-[#D8341B]/40 text-[#0D0D0C]',
    iconWrap: 'bg-[#FDE7E2] text-[#D8341B]',
    titleColor: 'text-[#D8341B]',
    accentBar: 'bg-[#D8341B]',
    actionBtn: 'bg-[#D8341B] hover:bg-[#B92A14] text-white',
    Icon: AlertCircle
  },
  warning: {
    container: 'bg-white border-[#8A6D00]/40 text-[#0D0D0C]',
    iconWrap: 'bg-[#F6EFCF] text-[#8A6D00]',
    titleColor: 'text-[#8A6D00]',
    accentBar: 'bg-[#8A6D00]',
    actionBtn: 'bg-[#0D0D0C] hover:bg-[#2A2B31] text-[#C8F031]',
    Icon: AlertTriangle
  },
  info: {
    container: 'bg-white border-[#DCD8CB] text-[#0D0D0C]',
    iconWrap: 'bg-[#F3F1EA] text-[#0D0D0C]',
    titleColor: 'text-[#0D0D0C]',
    accentBar: 'bg-[#0D0D0C]',
    actionBtn: 'bg-[#0D0D0C] hover:bg-[#2A2B31] text-[#C8F031]',
    Icon: Info
  }
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());
  const counterRef = useRef(0);

  const dismiss = useCallback((id: string) => {
    const existingTimer = timersRef.current.get(id);
    if (existingTimer) {
      window.clearTimeout(existingTimer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const scheduleDismiss = useCallback(
    (id: string, durationMs: number) => {
      const existingTimer = timersRef.current.get(id);
      if (existingTimer) {
        window.clearTimeout(existingTimer);
        timersRef.current.delete(id);
      }
      if (durationMs <= 0) return;
      const timerId = window.setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, durationMs);
      timersRef.current.set(id, timerId);
    },
    []
  );

  const pauseDismiss = useCallback((id: string) => {
    const existingTimer = timersRef.current.get(id);
    if (existingTimer) {
      window.clearTimeout(existingTimer);
      timersRef.current.delete(id);
    }
  }, []);

  const show = useCallback(
    (input: ToastInput): string => {
      const cleanMessage = String(input.message || '').trim();
      if (!cleanMessage) return '';

      const variant: ToastVariant = input.variant ?? 'info';
      const durationMs =
        typeof input.durationMs === 'number' ? input.durationMs : DEFAULT_DURATIONS[variant];

      let assignedId = '';

      setToasts((prev) => {
        const duplicate = prev.find(
          (item) => item.message === cleanMessage && item.variant === variant
        );
        if (duplicate) {
          assignedId = duplicate.id;
          return prev.map((item) =>
            item.id === duplicate.id
              ? {
                  ...item,
                  title: input.title ?? item.title,
                  action: input.action ?? item.action,
                  durationMs
                }
              : item
          );
        }

        counterRef.current += 1;
        assignedId = `toast-${Date.now()}-${counterRef.current}`;
        const nextItem: ToastItem = {
          id: assignedId,
          message: cleanMessage,
          title: input.title,
          variant,
          durationMs,
          action: input.action
        };

        const nextList = [...prev, nextItem];
        if (nextList.length > MAX_VISIBLE_TOASTS) {
          const evicted = nextList.slice(0, nextList.length - MAX_VISIBLE_TOASTS);
          for (const oldItem of evicted) {
            const oldTimer = timersRef.current.get(oldItem.id);
            if (oldTimer) {
              window.clearTimeout(oldTimer);
              timersRef.current.delete(oldItem.id);
            }
          }
          return nextList.slice(nextList.length - MAX_VISIBLE_TOASTS);
        }
        return nextList;
      });

      if (assignedId) {
        scheduleDismiss(assignedId, durationMs);
      }

      return assignedId;
    },
    [scheduleDismiss]
  );

  const clear = useCallback(() => {
    timersRef.current.forEach((timerId) => window.clearTimeout(timerId));
    timersRef.current.clear();
    setToasts([]);
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timerId) => window.clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  const value = useMemo<ToastContextValue>(
    () => ({
      show,
      success: (message, options) => show({ ...options, message, variant: 'success' }),
      error: (message, options) => show({ ...options, message, variant: 'error' }),
      warning: (message, options) => show({ ...options, message, variant: 'warning' }),
      info: (message, options) => show({ ...options, message, variant: 'info' }),
      dismiss,
      clear
    }),
    [show, dismiss, clear]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}

      {/* Fixed Top-Right Snackbar Viewport (never overlaps CookieConsentBanner at bottom-right and avoids CLS) */}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="fixed top-4 right-4 left-4 sm:left-auto z-[120] sm:w-[400px] sm:max-w-[calc(100vw-2rem)] pointer-events-none flex flex-col gap-2.5"
      >
        <AnimatePresence initial={false}>
          {toasts.map((item) => {
            const style = VARIANT_STYLES[item.variant];
            const Icon = style.Icon;

            return (
              <motion.div
                key={item.id}
                role={item.variant === 'error' ? 'alert' : 'status'}
                initial={{ opacity: 0, y: -14, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.96 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
                onMouseEnter={() => pauseDismiss(item.id)}
                onMouseLeave={() => scheduleDismiss(item.id, item.durationMs)}
                className={`pointer-events-auto relative rounded-xl border shadow-xl overflow-hidden ${style.container}`}
              >
                <div className={`h-0.5 w-full ${style.accentBar}`} />

                <div className="p-3.5 flex items-start gap-3">
                  <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${style.iconWrap}`}>
                    <Icon className="w-4 h-4" />
                  </div>

                  <div className="flex-1 min-w-0 space-y-1.5">
                    {item.title && (
                      <div className={`font-mono text-[11px] font-bold uppercase tracking-wider truncate ${style.titleColor}`}>
                        {item.title}
                      </div>
                    )}
                    <p className="text-xs font-mono leading-relaxed text-[#0D0D0C] break-words">
                      {item.message}
                    </p>
                    {item.action && (
                      <div className="pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            item.action?.onClick();
                            dismiss(item.id);
                          }}
                          className={`inline-flex items-center px-2.5 py-1 rounded-md font-mono text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap ${style.actionBtn}`}
                        >
                          {item.action.label}
                        </button>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => dismiss(item.id)}
                    aria-label="Dismiss notification"
                    className="p-1 rounded-md text-[#9A978B] hover:text-[#0D0D0C] hover:bg-[#F3F1EA] transition-colors shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
};

