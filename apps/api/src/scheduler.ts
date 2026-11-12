import cron from 'node-cron';
import { config } from './config.js';
import { Dependency } from './models/Dependency.js';
import { Project } from './models/Project.js';
import { User } from './models/User.js';
import { SystemConfig, getSystemConfig } from './models/SystemConfig.js';
import { getEffectiveRuntimeConfig } from './services/runtimeConfig.js';
import { getDynamicPlanLimits, type PlanConfig } from './lib/plans.js';
import { sweepExpiredSubscriptions } from './services/billingService.js';
import { runDependencyScan } from './services/scan.js';

let isTickRunning = false;
let lastBillingSweepAt = 0;

/**
 * Runs asynchronous items through a fixed-size worker pool while stopping cleanly
 * if a safety deadline is exceeded (preventing lock overrun across cron ticks).
 */
export async function runBoundedPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
  deadlineMs?: number
): Promise<{ processed: number; deferred: number }> {
  const workerCount = Math.max(1, Math.min(Math.floor(concurrency) || 1, items.length));
  let cursor = 0;
  let processed = 0;

  async function runWorker() {
    while (true) {
      if (deadlineMs && Date.now() >= deadlineMs) {
        break;
      }
      const idx = cursor++;
      if (idx >= items.length) {
        break;
      }
      await worker(items[idx]);
      processed += 1;
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return { processed, deferred: Math.max(0, items.length - processed) };
}

/** Initiates periodic cron scanner running according to dynamic SystemConfig and environment configuration. */
export function startScheduler(): void {
  const cronPattern = config.SCAN_CRON || '*/5 * * * *';

  cron.schedule(cronPattern, async () => {
    if (isTickRunning) {
      return;
    }
    isTickRunning = true;
    let acquiredDistributedLock = false;

    try {
      const [sys, runtime] = await Promise.all([getSystemConfig(), getEffectiveRuntimeConfig()]);
      if (!runtime.scanEnabled) {
        return;
      }

      // Acquire short distributed lease so multiple API containers do not duplicate scheduled scans
      const nowDate = new Date();
      const lockUntil = new Date(nowDate.getTime() + 4 * 60 * 1000);
      const claimed = await SystemConfig.findOneAndUpdate(
        {
          key: 'global',
          $or: [
            { schedulerLockUntil: { $exists: false } },
            { schedulerLockUntil: null },
            { schedulerLockUntil: { $lt: nowDate } }
          ]
        },
        { $set: { schedulerLockUntil: lockUntil } },
        { new: true }
      );
      if (!claimed) {
        return;
      }
      acquiredDistributedLock = true;

      console.log('[SCHEDULER] Running scheduled dependency scan check...');

      // Throttled every 30 minutes: reconcile expired trials & missed cancellation webhooks
      if (Date.now() - lastBillingSweepAt >= 30 * 60 * 1000) {
        lastBillingSweepAt = Date.now();
        await sweepExpiredSubscriptions().catch((err) =>
          console.error('[SCHEDULER] Billing expiry sweep error:', err?.message)
        );
      }

      // Sort by oldest scanned first; use lean() + batch preloads to eliminate N+1 DB queries
      const dependencies = await Dependency.find()
        .select('_id name projectId lastScannedAt transport url')
        .sort({ lastScannedAt: 1 })
        .lean();

      if (dependencies.length === 0) return;

      const projectIds = Array.from(new Set(dependencies.map((d) => d.projectId.toString())));
      const projects = await Project.find({ _id: { $in: projectIds } })
        .select('_id userId')
        .lean();
      const projectUserMap = new Map<string, string>();
      for (const p of projects) {
        projectUserMap.set(p._id.toString(), p.userId.toString());
      }

      const userIds = Array.from(new Set(projects.map((p) => p.userId.toString())));
      const users = await User.find({ _id: { $in: userIds } })
        .select('_id plan status')
        .lean();
      const userMap = new Map<string, { plan: string; status: string }>();
      for (const u of users) {
        userMap.set(u._id.toString(), { plan: u.plan || 'free', status: u.status });
      }

      const limitsCache = new Map<string, PlanConfig>();
      const maxConcurrent = Math.max(1, sys.maxConcurrentScans || config.MAX_CONCURRENT_SCANS || 5);
      const nowMs = Date.now();
      const dueDependencies: Array<{ id: string; name: string }> = [];

      for (const dep of dependencies) {
        if (dep.transport === 'stdio' || dep.url?.startsWith('stdio://')) {
          continue;
        }

        const ownerUserId = projectUserMap.get(dep.projectId.toString());
        if (!ownerUserId) continue;

        const user = userMap.get(ownerUserId);
        if (!user || user.status === 'suspended') continue;

        const plan = user.plan || 'free';
        let limits = limitsCache.get(plan);
        if (!limits) {
          limits = await getDynamicPlanLimits(plan);
          limitsCache.set(plan, limits);
        }

        const lastScanned = dep.lastScannedAt ? new Date(dep.lastScannedAt).getTime() : 0;
        const intervalMs = limits.scanIntervalMinutes * 60 * 1000;

        if (nowMs - lastScanned >= intervalMs) {
          dueDependencies.push({ id: dep._id.toString(), name: dep.name });
        }
      }

      if (dueDependencies.length > 0) {
        // Leave 30s buffer before the 4-minute distributed lease expires
        const tickDeadlineMs = Date.now() + 3.5 * 60 * 1000;
        const summary = await runBoundedPool(
          dueDependencies,
          maxConcurrent,
          async (item) => {
            console.log(`[SCHEDULER] Scanning dependency "${item.name}" (${item.id})...`);
            await runDependencyScan(item.id).catch((err) =>
              console.error(`[SCHEDULER] Error scanning ${item.id}:`, err.message)
            );
          },
          tickDeadlineMs
        );
        if (summary.deferred > 0) {
          console.log(
            `[SCHEDULER] Processed ${summary.processed} due dependencies within tick window; ${summary.deferred} deferred to next cycle.`
          );
        }
      }
    } catch (err: any) {
      console.error('[SCHEDULER] Error in scheduler loop:', err.message);
    } finally {
      if (acquiredDistributedLock) {
        await SystemConfig.updateOne({ key: 'global' }, { $set: { schedulerLockUntil: null } }).catch(
          () => {}
        );
      }
      isTickRunning = false;
    }
  });

  console.log(
    `Scheduler started (Schedule: ${cronPattern}, Max Concurrent: ${config.MAX_CONCURRENT_SCANS})`
  );
}
