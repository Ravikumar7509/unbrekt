import { getSystemConfig } from '../models/SystemConfig.js';

export type PlanType = 'free' | 'developer' | 'team' | 'pro' | 'enterprise';

export interface PlanConfig {
  maxProjects: number;
  maxDependencies: number;
  maxMembers: number;
  scanIntervalMinutes: number;
}

export const PLAN_LIMITS: Record<PlanType, PlanConfig> = {
  free: { maxProjects: 1, maxDependencies: 3, maxMembers: 1, scanIntervalMinutes: 1440 },
  developer: { maxProjects: 5, maxDependencies: 20, maxMembers: 1, scanIntervalMinutes: 60 },
  team: { maxProjects: 20, maxDependencies: 100, maxMembers: 5, scanIntervalMinutes: 15 },
  pro: { maxProjects: 100, maxDependencies: 500, maxMembers: 15, scanIntervalMinutes: 5 },
  enterprise: { maxProjects: 10000, maxDependencies: 10000, maxMembers: 1000, scanIntervalMinutes: 5 }
};

/** Returns allowed project limits, workspace seat quota, and max dependencies for a given subscription plan. */
export function getPlanLimits(plan: string = 'free'): PlanConfig {
  const normalized = (plan.toLowerCase() as PlanType) || 'free';
  return PLAN_LIMITS[normalized] || PLAN_LIMITS.free;
}

/** Async helper that reads live plan limits from SystemConfig (editable via Super-Admin panel). */
export async function getDynamicPlanLimits(plan: string = 'free'): Promise<PlanConfig> {
  const normalized = (plan.toLowerCase() as PlanType) || 'free';
  const fallback = getPlanLimits(normalized);
  try {
    const sys = await getSystemConfig();
    const matched = sys.plans.find((p) => p.id === normalized);
    if (matched) {
      return {
        maxProjects: matched.maxProjects,
        maxDependencies: matched.maxDependencies,
        maxMembers:
          typeof matched.maxMembers === 'number' && matched.maxMembers >= 1
            ? matched.maxMembers
            : fallback.maxMembers,
        scanIntervalMinutes: matched.scanIntervalMinutes
      };
    }
  } catch {
    // Fallback to static limits if DB unavailable
  }
  return fallback;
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
