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
  monthlyDiscountPercent?: number;
  annualDiscountPercent?: number;
  limits: string;
  features: PlanFeature[];
  isPick?: boolean;
  cta: string;
  href: string;
}

/** Canonical ascending subscription tier order (Free < Developer < Team < Pro < Enterprise). */
export const PLAN_RANK: Record<string, number> = {
  free: 0,
  developer: 1,
  team: 2,
  pro: 3,
  enterprise: 4
};

/** Returns numeric hierarchy rank (0..4) for a plan name or id. */
export function getPlanRank(planNameOrId?: string): number {
  const normalized = (planNameOrId || 'free').trim().toLowerCase();
  return PLAN_RANK[normalized] ?? 0;
}

/** Returns true only when targetPlan is strictly higher than currentPlan. */
export function isAscendingUpgrade(currentPlan?: string, targetPlan?: string): boolean {
  return getPlanRank(targetPlan) > getPlanRank(currentPlan);
}

/** Returns true when a tier supports dynamic monthly/annual discounts. */
export function isDiscountEligiblePlan(planNameOrId: string): boolean {
  const normalized = planNameOrId.trim().toLowerCase();
  return normalized !== 'free' && normalized !== 'enterprise';
}

/** Clamps a discount percentage cleanly to an integer between 0 and 90. */
export function clampDiscountPercent(value?: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
  if (value >= 90) return 90;
  return Math.round(value);
}

/** Applies a percentage discount to a base unit price, matching backend rounding. */
export function computeDiscountedPrice(
  basePrice: number | 'Custom',
  discountPercent?: number
): number | 'Custom' {
  if (typeof basePrice !== 'number') return basePrice;
  if (basePrice <= 0) return 0;
  const pct = clampDiscountPercent(discountPercent);
  if (pct <= 0) return Math.round(basePrice);
  return Math.max(0, Math.round(basePrice * (1 - pct / 100)));
}

/** Formats a numeric currency price or 'Custom' string for display. */
export function formatPlanCurrency(amount: number | 'Custom', currency: CurrencyCode): string {
  if (typeof amount !== 'number') return amount;
  const symbol = CURRENCIES[currency]?.symbol || '$';
  if (amount === 0) return `${symbol}0`;
  return currency === 'INR'
    ? `${symbol}${amount.toLocaleString('en-IN')}`
    : `${symbol}${amount.toLocaleString('en-US')}`;
}

/** Summarizes tier discounts for billing-cycle toggle badges (null when all are 0%). */
export function summarizeDiscountBadge(discounts: Array<number | undefined>): string | null {
  const active = discounts.map((d) => clampDiscountPercent(d)).filter((d) => d > 0);
  if (active.length === 0) return null;
  const min = Math.min(...active);
  const max = Math.max(...active);
  return min === max ? `-${max}%` : `Up to -${max}%`;
}

export const plans: PlanItem[] = [
  {
    name: 'Free',
    monthlyDiscountPercent: 0,
    annualDiscountPercent: 0,
    pricing: {
      USD: { monthly: 0, annual: 0 },
      INR: { monthly: 0, annual: 0 },
      EUR: { monthly: 0, annual: 0 },
      GBP: { monthly: 0, annual: 0 }
    },
    limits: '1 project · 3 dependencies · Daily scan',
    features: [
      { text: 'CLI stdio & HTTP schema scanning' },
      { text: 'Email drift & poisoning alerts' },
      { text: 'MCP tool-poisoning guard' }
    ],
    cta: 'Start Free',
    href: '/signup'
  },
  {
    name: 'Developer',
    monthlyDiscountPercent: 0,
    annualDiscountPercent: 20,
    pricing: {
      USD: { monthly: 19, annual: 19 },
      INR: { monthly: 1499, annual: 1499 },
      EUR: { monthly: 18, annual: 18 },
      GBP: { monthly: 15, annual: 15 }
    },
    limits: '5 projects · 20 dependencies · Hourly scan',
    features: [
      { text: 'CLI --push & scoped API keys' },
      { text: 'Deep nested & union diff engine' },
      { text: 'Rug-pull & prompt-injection detection' }
    ],
    cta: 'Start Developer',
    href: '/signup'
  },
  {
    name: 'Team',
    monthlyDiscountPercent: 0,
    annualDiscountPercent: 20,
    pricing: {
      USD: { monthly: 79, annual: 79 },
      INR: { monthly: 5999, annual: 5999 },
      EUR: { monthly: 74, annual: 74 },
      GBP: { monthly: 63, annual: 63 }
    },
    limits: '20 projects · 100 dependencies · Every 15 min scan',
    features: [
      { text: 'GitHub repo discovery & multi-file PRs' },
      { text: 'Slack webhook & security alerts' },
      { text: 'Opt-in read-only canary probes' }
    ],
    isPick: true,
    cta: 'Start Team',
    href: '/signup'
  },
  {
    name: 'Pro',
    monthlyDiscountPercent: 0,
    annualDiscountPercent: 20,
    pricing: {
      USD: { monthly: 199, annual: 199 },
      INR: { monthly: 15999, annual: 15999 },
      EUR: { monthly: 189, annual: 189 },
      GBP: { monthly: 159, annual: 159 }
    },
    limits: '100 projects · 500 dependencies · Every 5 min scan',
    features: [
      { text: 'Priority security & CI/CD support' },
      { text: 'Interactive dependency graph' },
      { text: 'Automated Stripe & Razorpay billing' }
    ],
    cta: 'Start Pro',
    href: '/signup'
  },
  {
    name: 'Enterprise',
    monthlyDiscountPercent: 0,
    annualDiscountPercent: 0,
    pricing: {
      USD: { monthly: 'Custom', annual: 'Custom' },
      INR: { monthly: 'Custom', annual: 'Custom' },
      EUR: { monthly: 'Custom', annual: 'Custom' },
      GBP: { monthly: 'Custom', annual: 'Custom' }
    },
    limits: 'Custom projects & dependencies · Every 5 min scan',
    features: [
      { text: 'Custom onboarding & SLA' },
      { text: 'SSO & dedicated support (on request)' },
      { text: 'Self-hosted deployment option (on request)' }
    ],
    cta: 'Contact Us',
    href: '#contact'
  }
];
