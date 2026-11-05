export type CurrencyCode = 'USD' | 'INR' | 'EUR' | 'GBP';

export interface CurrencyInfo {
  code: CurrencyCode;
  symbol: string;
  flag: string;
  label: string;
}

export const CURRENCIES: Record<CurrencyCode, CurrencyInfo> = {
  USD: { code: 'USD', symbol: '$', flag: '🇺🇸', label: 'USD ($)' },
  INR: { code: 'INR', symbol: '₹', flag: '🇮🇳', label: 'INR (₹)' },
  EUR: { code: 'EUR', symbol: '€', flag: '🇪🇺', label: 'EUR (€)' },
  GBP: { code: 'GBP', symbol: '£', flag: '🇬🇧', label: 'GBP (£)' }
};

export interface PlanPricing {
  monthly: number | 'Custom';
  annual: number | 'Custom';
}

export interface PlanFeature {
  text: string;
}

export interface PlanItem {
  name: string;
  pricing: Record<CurrencyCode, PlanPricing>;
  limits: string;
  features: PlanFeature[];
  isPick?: boolean;
  cta: string;
  href: string;
}

export const plans: PlanItem[] = [
  {
    name: 'Free',
    pricing: {
      USD: { monthly: 0, annual: 0 },
      INR: { monthly: 0, annual: 0 },
      EUR: { monthly: 0, annual: 0 },
      GBP: { monthly: 0, annual: 0 }
    },
    limits: '1 project · 3 dependencies · Daily scan',
    features: [
      { text: '7-day snapshot history' },
      { text: 'Email drift alerts' },
      { text: 'Community support' }
    ],
    cta: 'Start Free',
    href: '/signup'
  },
  {
    name: 'Developer',
    pricing: {
      USD: { monthly: 19, annual: 15 },
      INR: { monthly: 1499, annual: 1199 },
      EUR: { monthly: 18, annual: 14 },
      GBP: { monthly: 15, annual: 12 }
    },
    limits: '5 projects · 20 dependencies · Hourly scan',
    features: [
      { text: '30-day snapshot history' },
      { text: 'Email drift alerts' },
      { text: 'JSON schema diff engine' }
    ],
    cta: 'Start Developer',
    href: '/signup'
  },
  {
    name: 'Team',
    pricing: {
      USD: { monthly: 79, annual: 63 },
      INR: { monthly: 5999, annual: 4799 },
      EUR: { monthly: 74, annual: 59 },
      GBP: { monthly: 63, annual: 49 }
    },
    limits: '20 projects · 100 dependencies · Every 15 min scan',
    features: [
      { text: 'Impact mapping' },
      { text: 'Slack integration' },
      { text: 'GitHub integration' }
    ],
    isPick: true,
    cta: 'Start Team',
    href: '/signup'
  },
  {
    name: 'Pro',
    pricing: {
      USD: { monthly: 199, annual: 159 },
      INR: { monthly: 15999, annual: 12799 },
      EUR: { monthly: 189, annual: 149 },
      GBP: { monthly: 159, annual: 129 }
    },
    limits: '100 projects · 500 dependencies · Every 5 min scan',
    features: [
      { text: 'Priority support' },
      { text: 'Advanced dependency graph' },
      { text: 'Suggested fix recipes' }
    ],
    cta: 'Start Pro',
    href: '/signup'
  },
  {
    name: 'Enterprise',
    pricing: {
      USD: { monthly: 'Custom', annual: 'Custom' },
      INR: { monthly: 'Custom', annual: 'Custom' },
      EUR: { monthly: 'Custom', annual: 'Custom' },
      GBP: { monthly: 'Custom', annual: 'Custom' }
    },
    limits: 'Custom projects & dependencies · 5-min scan',
    features: [
      { text: 'SSO & SAML authentication' },
      { text: 'Audit logging & compliance' },
      { text: 'Self-hosted deployment' }
    ],
    cta: 'Contact Us',
    href: '#contact'
  }
];
