import { useState, useEffect } from 'react';
import { type CurrencyCode, CURRENCIES } from './plans';

const EUROPEAN_COUNTRIES = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR',
  'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK',
  'SI', 'ES', 'SE'
]);

export function useCurrencyDetection() {
  const [currency, setCurrency] = useState<CurrencyCode>(() => {
    // 1. Check cached manual selection
    try {
      const cached = localStorage.getItem('depsense_currency') as CurrencyCode | null;
      if (cached && CURRENCIES[cached]) {
        return cached;
      }
    } catch {
      // storage disabled
    }

    // 2. Initial instant zero-latency heuristic: Timezone detection
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz.includes('Calcutta') || tz.includes('Kolkata') || tz.includes('India')) {
        return 'INR';
      }
      if (tz.includes('London')) {
        return 'GBP';
      }
      if (
        tz.includes('Europe') ||
        tz.includes('Paris') ||
        tz.includes('Berlin') ||
        tz.includes('Rome') ||
        tz.includes('Amsterdam')
      ) {
        return 'EUR';
      }
    } catch {
      // fallback
    }

    return 'USD';
  });

  const [detectedCountry, setDetectedCountry] = useState<string | null>(null);

  useEffect(() => {
    // If user already manually selected a currency in past sessions, don't overwrite
    try {
      const cached = localStorage.getItem('depsense_currency');
      if (cached) return;
    } catch {
      // ignore
    }

    // Fast IP lookup to auto-detect accurate country
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);

    fetch('https://ipapi.co/json/', { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error('ipapi non-ok');
        return res.json();
      })
      .then((data) => {
        const country = data?.country_code?.toUpperCase();
        if (!country) return;

        setDetectedCountry(country);

        if (country === 'IN') {
          setCurrency('INR');
        } else if (country === 'GB') {
          setCurrency('GBP');
        } else if (EUROPEAN_COUNTRIES.has(country)) {
          setCurrency('EUR');
        } else {
          setCurrency('USD');
        }
      })
      .catch(() => {
        // Fallback to secondary geo service if primary is rate limited or blocked
        fetch('https://api.country.is')
          .then((r) => r.json())
          .then((cData) => {
            const country = cData?.country?.toUpperCase();
            if (!country) return;
            setDetectedCountry(country);
            if (country === 'IN') setCurrency('INR');
            else if (country === 'GB') setCurrency('GBP');
            else if (EUROPEAN_COUNTRIES.has(country)) setCurrency('EUR');
          })
          .catch(() => {
            // Silently maintain timezone heuristic
          });
      })
      .finally(() => {
        clearTimeout(timeoutId);
      });
  }, []);

  const selectCurrency = (code: CurrencyCode) => {
    setCurrency(code);
    try {
      localStorage.setItem('depsense_currency', code);
    } catch {
      // ignore
    }
  };

  return {
    currency,
    setCurrency: selectCurrency,
    detectedCountry
  };
}
