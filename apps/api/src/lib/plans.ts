import { getSystemConfig } from '../models/SystemConfig.js';

export type PlanType = 'free' | 'developer' | 'team' | 'pro' | 'enterprise';

export interface PlanConfig {
  maxProjects: number;
  maxDependencies: number;
  scanIntervalMinutes: number;
}

export const PLAN_LIMITS: Record<PlanType, PlanConfig> = {
  free: { maxProjects: 1, maxDependencies: 3, scanIntervalMinutes: 1440 },
  developer: { maxProjects: 5, maxDependencies: 20, scanIntervalMinutes: 60 },
  team: { maxProjects: 20, maxDependencies: 100, scanIntervalMinutes: 15 },
  pro: { maxProjects: 100, maxDependencies: 500, scanIntervalMinutes: 5 },
  enterprise: { maxProjects: 10000, maxDependencies: 10000, scanIntervalMinutes: 5 }
};

/** Returns allowed project limits and max dependencies for a given subscription plan. */
export function getPlanLimits(plan: string = 'free'): PlanConfig {
  const normalized = (plan.toLowerCase() as PlanType) || 'free';
  return PLAN_LIMITS[normalized] || PLAN_LIMITS.free;
}

/** Async helper that reads live plan limits from SystemConfig (editable via Super-Admin panel). */
export async function getDynamicPlanLimits(plan: string = 'free'): Promise<PlanConfig> {
  const normalized = (plan.toLowerCase() as PlanType) || 'free';
  try {
    const sys = await getSystemConfig();
    const matched = sys.plans.find((p) => p.id === normalized);
    if (matched) {
      return {
        maxProjects: matched.maxProjects,
        maxDependencies: matched.maxDependencies,
        scanIntervalMinutes: matched.scanIntervalMinutes
      };
    }
  } catch {
    // Fallback to static limits if DB unavailable
  }
  return getPlanLimits(normalized);
}

/** Validates if user has reached their maximum allowed project limit. */
export async function canCreateProject(plan: string, currentCount: number): Promise<boolean> {
  const limits = await getDynamicPlanLimits(plan);
  return currentCount < limits.maxProjects;
}

/** Validates if user has reached their maximum allowed dependencies limit. */
export async function canAddDependency(plan: string, currentCount: number): Promise<boolean> {
  const limits = await getDynamicPlanLimits(plan);
  return currentCount < limits.maxDependencies;
}
