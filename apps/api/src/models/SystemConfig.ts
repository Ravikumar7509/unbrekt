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
  pricing: {
    inr: { monthly: number; annual: number };
    usd: { monthly: number; annual: number };
  };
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
    pricing: {
      inr: { monthly: 1499, annual: 1199 },
      usd: { monthly: 19, annual: 15 }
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
    pricing: {
      inr: { monthly: 5999, annual: 4799 },
      usd: { monthly: 79, annual: 63 }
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
    pricing: {
      inr: { monthly: 15999, annual: 12799 },
      usd: { monthly: 199, annual: 159 }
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
  }

  cachedConfig = doc;
  lastFetchAt = now;
  return doc;
}

export function invalidateSystemConfigCache(): void {
  cachedConfig = null;
  lastFetchAt = 0;
}
