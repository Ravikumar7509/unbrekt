import cron, { type ScheduledTask } from 'node-cron';
import { config } from './config.js';
import { logger } from './lib/logger.js';
import { SystemConfig } from './models/SystemConfig.js';
import { sweepExpiredSubscriptions, reconcilePendingTransactions } from './services/billingService.js';
import { getEffectiveRuntimeConfig } from './services/runtimeConfig.js';
import {
  enqueueDueScheduledScans,
  pruneExpiredOperationalData,
  recoverStaleJobs,
  startWorkerRuntime
} from './services/queue.js';

let isTickRunning = false;
let lastBillingSweepAt = 0;
let lastRetentionSweepAt = 0;
let cronTask: ScheduledTask | null = null;
let embeddedWorkerHandle: { stop: () => Promise<void>; workerId: string } | null = null;

/**
 * Runs asynchronous items through a fixed-size worker pool while stopping cleanly
 * if a safety deadline is exceeded. Preserved for utilities and load/concurrency harnesses.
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

/** Runs one coordinator producer tick: acquires lease, sweeps billing/retention, and enqueues due scans. */
export async function runSchedulerProducerTick(): Promise<void> {
  if (isTickRunning) return;
  isTickRunning = true;
  let acquiredDistributedLock = false;

  try {
    const runtime = await getEffectiveRuntimeConfig();
    if (!runtime.scanEnabled) {
      return;
    }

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

    await recoverStaleJobs().catch(() => {});

    // Throttled every 30 minutes: reconcile expired trials & pending checkout transactions
    if (Date.now() - lastBillingSweepAt >= 30 * 60 * 1000) {
      lastBillingSweepAt = Date.now();
      await sweepExpiredSubscriptions().catch((err) =>
        logger.error('scheduler.billing_sweep_error', { error: err?.message })
      );
      await reconcilePendingTransactions().catch((err) =>
        logger.error('scheduler.reconcile_tx_error', { error: err?.message })
      );
    }

    // Throttled every 12 hours: enforce data retention safely
    if (Date.now() - lastRetentionSweepAt >= 12 * 60 * 60 * 1000) {
      lastRetentionSweepAt = Date.now();
      await pruneExpiredOperationalData().catch((err) =>
        logger.error('scheduler.retention_error', { error: err?.message })
      );
    }

    const summary = await enqueueDueScheduledScans();
    logger.info('scheduler.tick_completed', summary);
  } catch (err: any) {
    logger.error('scheduler.tick_error', { error: err?.message });
  } finally {
    if (acquiredDistributedLock) {
      await SystemConfig.updateOne({ key: 'global' }, { $set: { schedulerLockUntil: null } }).catch(
        () => {}
      );
    }
    isTickRunning = false;
  }
}

/** Starts the scheduled producer cron and, unless disabled, the embedded queue worker runtime. */
export function startScheduler(): void {
  const cronPattern = config.SCAN_CRON || '*/5 * * * *';
  cronTask = cron.schedule(cronPattern, () => {
    void runSchedulerProducerTick();
  });

  if (config.ENABLE_EMBEDDED_WORKER) {
    embeddedWorkerHandle = startWorkerRuntime({
      concurrency: config.WORKER_CONCURRENCY || config.MAX_CONCURRENT_SCANS
    });
  }

  logger.info('scheduler.started', {
    cronPattern,
    embeddedWorker: config.ENABLE_EMBEDDED_WORKER,
    workerConcurrency: config.WORKER_CONCURRENCY
  });
}

/** Gracefully stops cron producer and drains any in-flight embedded worker jobs. */
export async function stopScheduler(): Promise<void> {
  if (cronTask) {
    cronTask.stop();
    cronTask = null;
  }
  if (embeddedWorkerHandle) {
    await embeddedWorkerHandle.stop();
    embeddedWorkerHandle = null;
  }
}
