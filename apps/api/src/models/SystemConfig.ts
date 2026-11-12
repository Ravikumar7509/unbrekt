import mongoose, { Schema, Document } from 'mongoose';
import { config } from '../config.js';

export interface IDynamicPlanTier {
  id: 'free' | 'developer' | 'team' | 'pro' | 'enterprise';
  name: string;
  maxProjects: number;
  maxDependencies: number;
  maxMembers?: number;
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

    const defaultMembersByTier: Record<string, number> = {
      free: 1,
      developer: 1,
      team: 5,
      pro: 15,
      enterprise: 1000
    };

    return {
      id,
      name: typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim() : String(id),
      maxProjects: toPositiveInt(raw?.maxProjects, 1),
      maxDependencies: toPositiveInt(raw?.maxDependencies, 1),
      maxMembers: toPositiveInt(raw?.maxMembers, defaultMembersByTier[id] ?? 1),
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

export type EmailProviderMode = 'auto' | 'resend_only' | 'smtp_only' | 'disabled';

export type PaymentProviderType = 'upi_qr' | 'razorpay' | 'stripe' | 'manual';

export interface ISystemConfig extends Document {
  key: string;
  paymentsEnabled?: boolean | null;
  paymentProvider?: PaymentProviderType | null;
  trialEnabled?: boolean | null;
  trialDays?: number;
  trialEligiblePlans?: Array<'developer' | 'team' | 'pro'>;
  upiVpa: string;
  upiPayeeName: string;
  razorpayKeyId?: string;
  encryptedRazorpayKeySecret?: string;
  encryptedRazorpayWebhookSecret?: string;
  stripePublishableKey?: string;
  encryptedStripeSecretKey?: string;
  encryptedStripeWebhookSecret?: string;
  turnstileEnabled?: boolean | null;
  turnstileSiteKey?: string;
  encryptedTurnstileSecretKey?: string;
  encryptedTurnstileSecondarySecretKey?: string;
  emailProvider?: EmailProviderMode | null;
  encryptedResendApiKey?: string;
  emailFrom?: string;
  emailNoreplyFrom?: string;
  emailSupportFrom?: string;
  emailReplyTo?: string;
  smtpUser?: string;
  encryptedSmtpPass?: string;
  enablePublicSignup?: boolean | null;
  enableGoogleAuth?: boolean | null;
  enableGithubAuth?: boolean | null;
  googleClientId?: string;
  encryptedGoogleClientSecret?: string;
  githubClientId?: string;
  encryptedGithubClientSecret?: string;
  supportEmail?: string;
  appTagline?: string;
  jwtExpiresIn?: string;
  adminJwtExpiresIn?: string;
  scanEnabled: boolean;
  scanTimeoutMs: number;
  maxConcurrentScans: number;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  schedulerLockUntil?: Date | null;
  razorpayPlanIds?: Record<string, string>;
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
    maxMembers: 1,
    scanIntervalMinutes: 1440,
    limitsText: '1 project · 3 dependencies · Daily scan',
    features: [
      'CLI stdio & HTTP schema scanning',
      'Email drift & poisoning alerts',
      'MCP tool-poisoning guard'
    ],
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
    maxMembers: 1,
    scanIntervalMinutes: 60,
    limitsText: '5 projects · 20 dependencies · Hourly scan',
    features: [
      'CLI --push & scoped API keys',
      'Deep nested & union diff engine',
      'Rug-pull & prompt-injection detection'
    ],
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
    maxMembers: 5,
    scanIntervalMinutes: 15,
    limitsText: '20 projects · 100 dependencies · Every 15 min scan',
    features: [
      'GitHub repo discovery & multi-file PRs',
      'Slack webhook & security alerts',
      'Opt-in read-only canary probes'
    ],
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
    maxMembers: 15,
    scanIntervalMinutes: 5,
    limitsText: '100 projects · 500 dependencies · Every 5 min scan',
    features: [
      'Priority security & CI/CD support',
      'Interactive dependency graph',
      'Automated Stripe & Razorpay billing'
    ],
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
    maxMembers: 1000,
    scanIntervalMinutes: 5,
    limitsText: 'Custom projects & dependencies · Every 5 min scan',
    features: [
      'Custom onboarding & SLA',
      'SSO & dedicated support (on request)',
      'Self-hosted deployment option (on request)'
    ],
    isPick: false,
    monthlyDiscountPercent: 0,
    annualDiscountPercent: 0,
    pricing: {
      inr: { monthly: 24999, annual: 24999 },
      usd: { monthly: 299, annual: 299 }
    }
  }
];

const PlanTierSchema = new Schema<IDynamicPlanTier>(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    maxProjects: { type: Number, required: true },
    maxDependencies: { type: Number, required: true },
    maxMembers: { type: Number },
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
    paymentsEnabled: { type: Boolean, default: null },
    paymentProvider: {
      type: String,
      enum: ['upi_qr', 'razorpay', 'stripe', 'manual'],
      default: null
    },
    trialEnabled: { type: Boolean, default: null },
    trialDays: { type: Number, min: 1, max: 30, default: 7 },
    trialEligiblePlans: {
      type: [String],
      default: ['developer', 'team', 'pro']
    },
    upiVpa: { type: String, default: '' },
    upiPayeeName: { type: String, default: '' },
    razorpayKeyId: { type: String, default: '' },
    encryptedRazorpayKeySecret: { type: String, default: '' },
    encryptedRazorpayWebhookSecret: { type: String, default: '' },
    stripePublishableKey: { type: String, default: '' },
    encryptedStripeSecretKey: { type: String, default: '' },
    encryptedStripeWebhookSecret: { type: String, default: '' },
    turnstileEnabled: { type: Boolean, default: null },
    turnstileSiteKey: { type: String, default: '' },
    encryptedTurnstileSecretKey: { type: String, default: '' },
    encryptedTurnstileSecondarySecretKey: { type: String, default: '' },
    emailProvider: {
      type: String,
      enum: ['auto', 'resend_only', 'smtp_only', 'disabled'],
      default: null
    },
    encryptedResendApiKey: { type: String, default: '' },
    emailFrom: { type: String, default: '' },
    emailNoreplyFrom: { type: String, default: '' },
    emailSupportFrom: { type: String, default: '' },
    emailReplyTo: { type: String, default: '' },
    smtpUser: { type: String, default: '' },
    encryptedSmtpPass: { type: String, default: '' },
    enablePublicSignup: { type: Boolean, default: null },
    enableGoogleAuth: { type: Boolean, default: null },
    enableGithubAuth: { type: Boolean, default: null },
    googleClientId: { type: String, default: '' },
    encryptedGoogleClientSecret: { type: String, default: '' },
    githubClientId: { type: String, default: '' },
    encryptedGithubClientSecret: { type: String, default: '' },
    supportEmail: { type: String, default: '' },
    appTagline: { type: String, default: '' },
    jwtExpiresIn: { type: String, default: '' },
    adminJwtExpiresIn: { type: String, default: '' },
    scanEnabled: { type: Boolean, default: config.SCAN_ENABLED },
    scanTimeoutMs: { type: Number, default: config.SCAN_TIMEOUT_MS },
    maxConcurrentScans: { type: Number, default: config.MAX_CONCURRENT_SCANS },
    maintenanceMode: { type: Boolean, default: false },
    maintenanceMessage: {
      type: String,
      default: 'Unbrekt is undergoing scheduled governance upgrades. Back online shortly.'
    },
    schedulerLockUntil: { type: Date, default: null },
    razorpayPlanIds: { type: Schema.Types.Mixed, default: {} },
    plans: { type: [PlanTierSchema], default: DEFAULT_PLAN_TIERS },
    updatedBy: { type: String }
  },
  { timestamps: true }
);

export const SystemConfig = mongoose.model<ISystemConfig>('SystemConfig', SystemConfigSchema);

// In-memory cache refreshed on admin updates
let cachedConfig: ISystemConfig | null = null;
let lastFetchAt = 0;

const LEGACY_TIER_FEATURES: Record<
  string,
  {
    legacyVariants: string[][];
    replacement: string[];
    limitsLegacy?: string;
    limitsReplacement?: string;
  }
> = {
  free: {
    legacyVariants: [
      ['7-day snapshot history', 'Email drift alerts', 'Community support'],
      ['Contract snapshot history', 'Email drift alerts', 'Community support'],
      ['Recursive schema snapshot history', 'Email drift & poisoning alerts', 'MCP tool-poisoning guard']
    ],
    replacement: [
      'CLI stdio & HTTP schema scanning',
      'Email drift & poisoning alerts',
      'MCP tool-poisoning guard'
    ]
  },
  developer: {
    legacyVariants: [
      ['30-day snapshot history', 'Email drift alerts', 'JSON schema diff engine'],
      ['Extended workspace quota', 'Email drift alerts', 'JSON schema diff engine'],
      ['Extended workspace quota', 'Deep nested & union diff engine', 'Rug-pull & prompt-injection detection']
    ],
    replacement: [
      'CLI --push & scoped API keys',
      'Deep nested & union diff engine',
      'Rug-pull & prompt-injection detection'
    ]
  },
  team: {
    legacyVariants: [
      ['Impact mapping', 'Slack integration', 'GitHub integration'],
      ['Impact mapping', 'Slack webhook alerts', 'Remediation diff generator'],
      ['Agent blast-radius mapping', 'Slack webhook & security alerts', 'Snapshot-backed GitHub PR patches']
    ],
    replacement: [
      'GitHub repo discovery & multi-file PRs',
      'Slack webhook & security alerts',
      'Opt-in read-only canary probes'
    ]
  },
  pro: {
    legacyVariants: [
      ['Priority support', 'Advanced dependency graph', 'Suggested fix recipes'],
      ['Priority email support', 'Interactive dependency graph', 'Patch diff previews'],
      ['Priority security & schema support', 'Interactive dependency graph', 'Streamable SSE & legacy MCP sync']
    ],
    replacement: [
      'Priority security & CI/CD support',
      'Interactive dependency graph',
      'Automated Stripe & Razorpay billing'
    ]
  },
  enterprise: {
    legacyVariants: [
      ['SSO & SAML authentication', 'Audit logging & compliance', 'Self-hosted deployment'],
      [
        'Custom onboarding & SLA',
        'SSO & dedicated support (on request)',
        'Self-hosted option (on request)'
      ]
    ],
    replacement: [
      'Custom onboarding & SLA',
      'SSO & dedicated support (on request)',
      'Self-hosted deployment option (on request)'
    ],
    limitsLegacy: 'Custom projects & dependencies · 5-min scan',
    limitsReplacement: 'Custom projects & dependencies · Every 5 min scan'
  }
};

export async function getSystemConfig(forceRefresh = false): Promise<ISystemConfig> {
  const now = Date.now();
  if (!forceRefresh && cachedConfig && now - lastFetchAt < 15000) {
    return cachedConfig;
  }

  let doc = await SystemConfig.findOne({ key: 'global' });
  if (!doc) {
    doc = await SystemConfig.create({
      key: 'global',
      paymentsEnabled: null,
      paymentProvider: null,
      trialEnabled: null,
      trialDays: 7,
      trialEligiblePlans: ['developer', 'team', 'pro'],
      upiVpa: '',
      upiPayeeName: '',
      scanEnabled: config.SCAN_ENABLED,
      scanTimeoutMs: config.SCAN_TIMEOUT_MS,
      maxConcurrentScans: config.MAX_CONCURRENT_SCANS,
      maintenanceMode: false,
      plans: DEFAULT_PLAN_TIERS
    });
  } else if (
    typeof (doc as any).save === 'function' &&
    typeof (doc as any).markModified === 'function'
  ) {
    let migrated = false;
    // Untouched legacy seed documents clear accidental hard-coded overrides so .env acts as default
    if (!doc.updatedBy && (typeof doc.paymentsEnabled === 'boolean' || doc.paymentProvider)) {
      doc.paymentsEnabled = null;
      doc.paymentProvider = null;
      migrated = true;
    }
    if (doc.upiPayeeName === 'Unbrekt Technologies') {
      doc.upiPayeeName = 'Unbrekt';
      migrated = true;
    }
    if (doc.upiVpa === 'satyaravi612@gmail.com' && !config.UPI_VPA) {
      doc.upiVpa = '';
      migrated = true;
    }
    for (const tier of doc.plans) {
      if (
        tier.id === 'enterprise' &&
        tier.pricing?.inr?.annual === 249990 &&
        tier.pricing?.usd?.annual === 2990
      ) {
        tier.pricing.inr.annual = tier.pricing.inr.monthly || 24999;
        tier.pricing.usd.annual = tier.pricing.usd.monthly || 299;
        migrated = true;
      }
      const legacyCopy = LEGACY_TIER_FEATURES[tier.id];
      if (legacyCopy) {
        const matchesLegacyFeatures =
          Array.isArray(tier.features) &&
          legacyCopy.legacyVariants.some(
            (variant) =>
              tier.features.length === variant.length &&
              tier.features.every((f, idx) => f === variant[idx])
          );
        if (matchesLegacyFeatures) {
          tier.features = [...legacyCopy.replacement];
          migrated = true;
        }
        if (
          legacyCopy.limitsLegacy &&
          legacyCopy.limitsReplacement &&
          tier.limitsText === legacyCopy.limitsLegacy
        ) {
          tier.limitsText = legacyCopy.limitsReplacement;
          migrated = true;
        }
      }

      const eligible = isDiscountEligibleTier(tier.id);
      const defaultMembers: Record<string, number> = {
        free: 1,
        developer: 1,
        team: 5,
        pro: 15,
        enterprise: 1000
      };
      if (typeof tier.maxMembers !== 'number' || tier.maxMembers < 1) {
        tier.maxMembers = defaultMembers[tier.id] ?? 1;
        migrated = true;
      }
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
