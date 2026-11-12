import { useState, useEffect } from 'react';
import { api } from '../../../shared/lib/api';

export type AutoCurrencyCode = 'INR' | 'USD';

function detectInitialIpZoneCurrency(): AutoCurrencyCode {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (tz.includes('Calcutta') || tz.includes('Kolkata') || tz.includes('India')) {
      return 'INR';
    }
  } catch {
    // ignore timezone access failures
  }
  return 'USD';
}

/** Automatically resolves billing currency purely from visitor region: India -> INR, outside India -> USD. */
export function useCurrencyDetection() {
  const [currency, setCurrency] = useState<AutoCurrencyCode>(() => detectInitialIpZoneCurrency());
  const [detectedCountry, setDetectedCountry] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.removeItem('unbrekt_currency');
    } catch {
      // ignore storage errors
    }

    let cancelled = false;
    api<{ detectedCountry?: string | null; recommendedCurrency?: 'INR' | 'USD' | null }>('/billing/config')
      .then((data) => {
        if (cancelled) return;
        const country = data?.detectedCountry?.toUpperCase() || null;
        if (country) {
          setDetectedCountry(country);
          setCurrency(country === 'IN' ? 'INR' : 'USD');
          return;
        }
        if (data?.recommendedCurrency === 'INR' || data?.recommendedCurrency === 'USD') {
          setCurrency(data.recommendedCurrency);
        }
      })
      .catch(() => {
        // Silently maintain timezone heuristic when offline
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return { currency, detectedCountry };
}
