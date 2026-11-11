import mongoose, { Schema, Document } from 'mongoose';
import { config } from '../config.js';

export interface IDynamicPlanTier {
  id: 'free' | 'developer' | 'team' | 'pro' | 'enterprise';
  name: string;
  maxProjects: number;
  maxDependencies: number;
  scanIntervalMinutes: number;
  limitsText: string;
  features: string[];
  isPick: boolean;
  monthlyDiscountPercent: number;
  annualDiscountPercent: number;
  pricing: {
    inr: { monthly: number; annual: number };
    usd: { monthly: number; annual: number };
  };
}

/** Clamps a discount percentage cleanly to an integer between 0 and 90. */
export function clampDiscountPercent(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  if (num >= 90) return 90;
  return Math.round(num);
}

/** Computes net price after applying discount percent, rounded to nearest whole currency unit. */
export function applyDiscount(basePrice: number, discountPercent?: number): number {
  if (!Number.isFinite(basePrice) || basePrice <= 0) return 0;
  const pct = clampDiscountPercent(discountPercent);
  if (pct <= 0) return Math.round(basePrice);
  return Math.max(0, Math.round(basePrice * (1 - pct / 100)));
}

/** Canonical ascending plan tier order (Free < Developer < Team < Pro < Enterprise). */
export const PLAN_RANK: Record<string, number> = {
  free: 0,
  developer: 1,
  team: 2,
  pro: 3,
  enterprise: 4
};

/** Returns numeric tier rank (0..4) for comparing ascending upgrades. */
export function getPlanRank(planId?: string): number {
  const normalized = (planId || 'free').trim().toLowerCase();
  return PLAN_RANK[normalized] ?? 0;
}

/** Returns true only when targetPlan is strictly higher than currentPlan. */
export function isAscendingUpgrade(currentPlan?: string, targetPlan?: string): boolean {
  return getPlanRank(targetPlan) > getPlanRank(currentPlan);
}

/** Returns true when a tier supports dynamic monthly/annual discounts. */
export function isDiscountEligibleTier(tierId: string): boolean {
  return tierId !== 'free' && tierId !== 'enterprise';
}

export function sanitizePlanTiers(rawPlans: any[]): IDynamicPlanTier[] {
  return rawPlans.map((raw) => {
    const id = raw?.id as IDynamicPlanTier['id'];
    const eligible = isDiscountEligibleTier(id);

    const toNonNegativeInt = (val: unknown, fallback = 0): number => {
      const n = typeof val === 'number' ? val : Number(val);
      return Number.isFinite(n) && n >= 0 ? Math.round(n) : fallback;
    };
    const toPositiveInt = (val: unknown, fallback = 1): number => {
      const n = typeof val === 'number' ? val : Number(val);
      return Number.isFinite(n) && n >= 1 ? Math.round(n) : fallback;
    };

    return {
      id,
      name: typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim() : String(id),
      maxProjects: toPositiveInt(raw?.maxProjects, 1),
      maxDependencies: toPositiveInt(raw?.maxDependencies, 1),
      scanIntervalMinutes: toPositiveInt(raw?.scanIntervalMinutes, 5),
      limitsText: typeof raw?.limitsText === 'string' ? raw.limitsText : '',
      features: Array.isArray(raw?.features)
        ? raw.features.map((f: unknown) => String(f).trim()).filter(Boolean)
        : [],
      isPick: Boolean(raw?.isPick),
      monthlyDiscountPercent: eligible ? clampDiscountPercent(raw?.monthlyDiscountPercent) : 0,
      annualDiscountPercent: eligible ? clampDiscountPercent(raw?.annualDiscountPercent) : 0,
      pricing: {
        inr: {
          monthly: toNonNegativeInt(raw?.pricing?.inr?.monthly, 0),
          annual: toNonNegativeInt(raw?.pricing?.inr?.annual, 0)
        },
        usd: {
          monthly: toNonNegativeInt(raw?.pricing?.usd?.monthly, 0),
          annual: toNonNegativeInt(raw?.pricing?.usd?.annual, 0)
        }
      }
    };
  });
}

export interface ISystemConfig extends Document {
  key: string;
  paymentsEnabled: boolean;
  paymentProvider: 'upi_qr' | 'razorpay' | 'stripe' | 'manual';
  upiVpa: string;
  upiPayeeName: string;
  scanEnabled: boolean;
  scanTimeoutMs: number;
  maxConcurrentScans: number;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  plans: IDynamicPlanTier[];
  updatedBy?: string;
  updatedAt: Date;
}

export const DEFAULT_PLAN_TIERS: IDynamicPlanTier[] = [
  {
    id: 'free',
    name: 'Free',
    maxProjects: 1,
    maxDependencies: 3,
    scanIntervalMinutes: 1440,
    limitsText: '1 project · 3 dependencies · Daily scan',
    features: ['7-day snapshot history', 'Email drift alerts', 'Community support'],
    isPick: false,
    monthlyDiscountPercent: 0,
    annualDiscountPercent: 0,
    pricing: {
      inr: { monthly: 0, annual: 0 },
      usd: { monthly: 0, annual: 0 }
    }
  },
  {
    id: 'developer',
    name: 'Developer',
    maxProjects: 5,
    maxDependencies: 20,
    scanIntervalMinutes: 60,
    limitsText: '5 projects · 20 dependencies · Hourly scan',
    features: ['30-day snapshot history', 'Email drift alerts', 'JSON schema diff engine'],
    isPick: false,
    monthlyDiscountPercent: 0,
    annualDiscountPercent: 20,
    pricing: {
      inr: { monthly: 1499, annual: 1499 },
      usd: { monthly: 19, annual: 19 }
    }
  },
  {
    id: 'team',
    name: 'Team',
    maxProjects: 20,
    maxDependencies: 100,
    scanIntervalMinutes: 15,
    limitsText: '20 projects · 100 dependencies · Every 15 min scan',
    features: ['Impact mapping', 'Slack integration', 'GitHub integration'],
    isPick: true,
    monthlyDiscountPercent: 0,
    annualDiscountPercent: 20,
    pricing: {
      inr: { monthly: 5999, annual: 5999 },
      usd: { monthly: 79, annual: 79 }
    }
  },
  {
    id: 'pro',
    name: 'Pro',
    maxProjects: 100,
    maxDependencies: 500,
    scanIntervalMinutes: 5,
    limitsText: '100 projects · 500 dependencies · Every 5 min scan',
    features: ['Priority support', 'Advanced dependency graph', 'Suggested fix recipes'],
    isPick: false,
    monthlyDiscountPercent: 0,
    annualDiscountPercent: 20,
    pricing: {
      inr: { monthly: 15999, annual: 15999 },
      usd: { monthly: 199, annual: 199 }
    }
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    maxProjects: 10000,
    maxDependencies: 10000,
    scanIntervalMinutes: 5,
    limitsText: 'Custom projects & dependencies · 5-min scan',
    features: ['SSO & SAML authentication', 'Audit logging & compliance', 'Self-hosted deployment'],
    isPick: false,
    monthlyDiscountPercent: 0,
    annualDiscountPercent: 0,
    pricing: {
      inr: { monthly: 24999, annual: 249990 },
      usd: { monthly: 299, annual: 2990 }
    }
  }
];

const PlanTierSchema = new Schema<IDynamicPlanTier>(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    maxProjects: { type: Number, required: true },
    maxDependencies: { type: Number, required: true },
    scanIntervalMinutes: { type: Number, required: true },
    limitsText: { type: String, required: true },
    features: { type: [String], default: [] },
    isPick: { type: Boolean, default: false },
    monthlyDiscountPercent: { type: Number, min: 0, max: 90 },
    annualDiscountPercent: { type: Number, min: 0, max: 90 },
    pricing: {
      inr: {
        monthly: { type: Number, required: true },
        annual: { type: Number, required: true }
      },
      usd: {
        monthly: { type: Number, required: true },
        annual: { type: Number, required: true }
      }
    }
  },
  { _id: false }
);

const SystemConfigSchema = new Schema<ISystemConfig>(
  {
    key: { type: String, required: true, unique: true, default: 'global' },
    paymentsEnabled: { type: Boolean, default: config.PAYMENTS_ENABLED },
    paymentProvider: {
      type: String,
      enum: ['upi_qr', 'razorpay', 'stripe', 'manual'],
      default: config.PAYMENT_PROVIDER
    },
    upiVpa: { type: String, default: config.UPI_VPA },
    upiPayeeName: { type: String, default: config.UPI_PAYEE_NAME },
    scanEnabled: { type: Boolean, default: config.SCAN_ENABLED },
    scanTimeoutMs: { type: Number, default: config.SCAN_TIMEOUT_MS },
    maxConcurrentScans: { type: Number, default: config.MAX_CONCURRENT_SCANS },
    maintenanceMode: { type: Boolean, default: false },
    maintenanceMessage: {
      type: String,
      default: 'Unbrekt is undergoing scheduled governance upgrades. Back online shortly.'
    },
    plans: { type: [PlanTierSchema], default: DEFAULT_PLAN_TIERS },
    updatedBy: { type: String }
  },
  { timestamps: true }
);

export const SystemConfig = mongoose.model<ISystemConfig>('SystemConfig', SystemConfigSchema);

// In-memory cache refreshed on admin updates
let cachedConfig: ISystemConfig | null = null;
let lastFetchAt = 0;

export async function getSystemConfig(forceRefresh = false): Promise<ISystemConfig> {
  const now = Date.now();
  if (!forceRefresh && cachedConfig && now - lastFetchAt < 15000) {
    return cachedConfig;
  }

  let doc = await SystemConfig.findOne({ key: 'global' });
  if (!doc) {
    doc = await SystemConfig.create({
      key: 'global',
      paymentsEnabled: config.PAYMENTS_ENABLED,
      paymentProvider: config.PAYMENT_PROVIDER,
      upiVpa: config.UPI_VPA,
      upiPayeeName: config.UPI_PAYEE_NAME,
      scanEnabled: config.SCAN_ENABLED,
      scanTimeoutMs: config.SCAN_TIMEOUT_MS,
      maxConcurrentScans: config.MAX_CONCURRENT_SCANS,
      maintenanceMode: false,
      plans: DEFAULT_PLAN_TIERS
    });
  } else {
    let migrated = false;
    for (const tier of doc.plans) {
      const eligible = isDiscountEligibleTier(tier.id);
      if (typeof tier.monthlyDiscountPercent !== 'number') {
        tier.monthlyDiscountPercent = 0;
        migrated = true;
      } else if (!eligible && tier.monthlyDiscountPercent !== 0) {
        tier.monthlyDiscountPercent = 0;
        migrated = true;
      }

      if (typeof tier.annualDiscountPercent !== 'number') {
        const matchesLegacy20Seed =
          eligible &&
          tier.pricing.inr.monthly > 0 &&
          tier.pricing.inr.annual === Math.round(tier.pricing.inr.monthly * 0.8) &&
          tier.pricing.usd.monthly > 0 &&
          tier.pricing.usd.annual === Math.round(tier.pricing.usd.monthly * 0.8);

        if (matchesLegacy20Seed) {
          tier.pricing.inr.annual = tier.pricing.inr.monthly;
          tier.pricing.usd.annual = tier.pricing.usd.monthly;
          tier.annualDiscountPercent = 20;
        } else {
          tier.annualDiscountPercent = 0;
        }
        migrated = true;
      } else if (!eligible && tier.annualDiscountPercent !== 0) {
        tier.annualDiscountPercent = 0;
        migrated = true;
      }
    }

    if (migrated) {
      doc.markModified('plans');
      await doc.save();
    }
  }

  cachedConfig = doc;
  lastFetchAt = now;
  return doc;
}

export function invalidateSystemConfigCache(): void {
  cachedConfig = null;
  lastFetchAt = 0;
}
