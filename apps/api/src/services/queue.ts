import crypto from 'node:crypto';
import os from 'node:os';
import type { Types } from 'mongoose';
import { SECURITY_RULE_VERSION } from '@unbrekt/core';
import { config } from '../config.js';
import { getDynamicPlanLimits, type PlanConfig } from '../lib/plans.js';
import { logger, redactLogValue, runWithLogContext } from '../lib/logger.js';
import { recordQueueMetric } from '../lib/metrics.js';
import { classifyScanError } from '../lib/mongoTx.js';
import { AlertLog } from '../models/AlertLog.js';
import { AlertOutbox } from '../models/AlertOutbox.js';
import { ChangeEvent } from '../models/ChangeEvent.js';
import { Dependency } from '../models/Dependency.js';
import { Project } from '../models/Project.js';
import { ScanJob, type IScanJob, type ScanJobTrigger } from '../models/ScanJob.js';
import { Snapshot } from '../models/Snapshot.js';
import { getSystemConfig } from '../models/SystemConfig.js';
import { User } from '../models/User.js';
import { WorkerHeartbeat } from '../models/WorkerHeartbeat.js';
import { deliverAlertOutboxItem, runDependencyScan } from './scan.js';

export const TRIGGER_PRIORITY: Record<ScanJobTrigger, number> = {
  manual: 10,
  oauth_callback: 8,
  rule_upgrade: 4,
  scheduled: 1
};

/** Computes exponential backoff with jitter for transient scan job retries. */
export function computeRetryDelayMs(
  attempt: number,
  baseMs = 5_000,
  capMs = 5 * 60 * 1000
): number {
  const safeAttempt = Math.max(1, Math.floor(attempt));
  const exp = Math.min(capMs, baseMs * Math.pow(2, safeAttempt - 1));
  const jitter = Math.floor(Math.random() * Math.max(500, exp * 0.5));
  return Math.floor(exp * 0.5) + jitter;
}

/** Enqueues a durable scan job while enforcing per-dependency lock and queue backpressure limits. */
export async function enqueueScanJob(params: {
  dependencyId: string | Types.ObjectId;
  projectId: string | Types.ObjectId;
  tenantUserId: string | Types.ObjectId;
  trigger?: ScanJobTrigger;
  priority?: number;
  delayMs?: number;
  maxAttempts?: number;
  bypassTenantBackpressure?: boolean;
}): Promise<{ queued: boolean; jobId?: string; reason?: string }> {
  const trigger: ScanJobTrigger = params.trigger || 'scheduled';
  const priority = params.priority ?? TRIGGER_PRIORITY[trigger] ?? 1;

  const globalActive = await ScanJob.countDocuments({
    status: { $in: ['queued', 'running'] }
  });
  if (globalActive >= config.MAX_GLOBAL_QUEUED_JOBS) {
    return { queued: false, reason: 'global_backpressure' };
  }

  if (!params.bypassTenantBackpressure) {
    const tenantLimit =
      trigger === 'manual' || trigger === 'oauth_callback'
        ? config.MAX_TENANT_QUEUED_JOBS + 5
        : config.MAX_TENANT_QUEUED_JOBS;
    const tenantActive = await ScanJob.countDocuments({
      tenantUserId: params.tenantUserId,
      status: { $in: ['queued', 'running'] }
    });
    if (tenantActive >= tenantLimit) {
      return { queued: false, reason: 'tenant_backpressure' };
    }
  }

  try {
    const nextRunAt = params.delayMs ? new Date(Date.now() + params.delayMs) : new Date();
    const job = await ScanJob.create({
      dependencyId: params.dependencyId,
      projectId: params.projectId,
      tenantUserId: params.tenantUserId,
      trigger,
      priority,
      status: 'queued',
      attempts: 0,
      maxAttempts: params.maxAttempts ?? config.WORKER_MAX_ATTEMPTS,
      nextRunAt
    });
    recordQueueMetric('enqueued');
    return { queued: true, jobId: String(job._id) };
  } catch (err: any) {
    if (err?.code === 11000) {
      return { queued: false, reason: 'already_pending' };
    }
    throw err;
  }
}

async function processDependencyBatch(
  batch: any[],
  limitsCache: Map<string, PlanConfig>,
  nowMs: number
): Promise<{ enqueued: number; skippedPending: number; stoppedByBackpressure: boolean }> {
  let enqueued = 0;
  let skippedPending = 0;

  const projectIds = Array.from(new Set(batch.map((d) => String(d.projectId))));
  const projects = await Project.find({ _id: { $in: projectIds } })
    .select('_id userId')
    .lean();
  const projectUserMap = new Map<string, string>();
  for (const p of projects) {
    projectUserMap.set(String(p._id), String(p.userId));
  }

  const userIds = Array.from(new Set(projects.map((p) => String(p.userId))));
  const users = await User.find({ _id: { $in: userIds } })
    .select('_id plan status')
    .lean();
  const userMap = new Map<string, { plan: string; status: string }>();
  for (const u of users) {
    userMap.set(String(u._id), { plan: u.plan || 'free', status: u.status });
  }

  for (const dep of batch) {
    if (dep.transport === 'stdio' || dep.url?.startsWith('stdio://')) continue;
    const ownerUserId = projectUserMap.get(String(dep.projectId));
    if (!ownerUserId) continue;
    const owner = userMap.get(ownerUserId);
    if (!owner || owner.status === 'suspended') continue;

    const plan = owner.plan || 'free';
    let limits = limitsCache.get(plan);
    if (!limits) {
      limits = await getDynamicPlanLimits(plan);
      limitsCache.set(plan, limits);
    }

    const lastScanned = dep.lastScannedAt ? new Date(dep.lastScannedAt).getTime() : 0;
    const intervalMs = limits.scanIntervalMinutes * 60 * 1000;
    const ruleChanged =
      Boolean(dep.lastAnalyzedRuleVersion) && dep.lastAnalyzedRuleVersion !== SECURITY_RULE_VERSION;

    if (nowMs - lastScanned < intervalMs && !ruleChanged) {
      continue;
    }

    const trigger: ScanJobTrigger = ruleChanged ? 'rule_upgrade' : 'scheduled';
    const res = await enqueueScanJob({
      dependencyId: dep._id,
      projectId: dep.projectId,
      tenantUserId: ownerUserId,
      trigger
    });

    if (res.queued) {
      enqueued += 1;
    } else if (res.reason === 'already_pending') {
      skippedPending += 1;
    } else if (res.reason === 'global_backpressure') {
      return { enqueued, skippedPending, stoppedByBackpressure: true };
    }
  }

  return { enqueued, skippedPending, stoppedByBackpressure: false };
}

/**
 * Streams dependencies via MongoDB cursor in bounded batches and enqueues due scans
 * without loading entire dependency fleets into memory.
 */
export async function enqueueDueScheduledScans(options?: {
  limit?: number;
}): Promise<{ scanned: number; enqueued: number; skippedPending: number; stoppedByBackpressure: boolean }> {
  const maxBatchToInspect = options?.limit || config.MAX_GLOBAL_QUEUED_JOBS;
  const cursor = Dependency.find()
    .select('_id projectId lastScannedAt transport url lastAnalyzedRuleVersion')
    .sort({ lastScannedAt: 1 })
    .limit(maxBatchToInspect)
    .cursor({ batchSize: 200 });

  const limitsCache = new Map<string, PlanConfig>();
  const nowMs = Date.now();
  let scanned = 0;
  let enqueued = 0;
  let skippedPending = 0;
  let stoppedByBackpressure = false;
  let batch: any[] = [];

  for await (const doc of cursor) {
    batch.push(doc);
    scanned += 1;
    if (batch.length >= 200) {
      const stats = await processDependencyBatch(batch, limitsCache, nowMs);
      enqueued += stats.enqueued;
      skippedPending += stats.skippedPending;
      batch = [];
      if (stats.stoppedByBackpressure) {
        stoppedByBackpressure = true;
        break;
      }
    }
  }

  if (batch.length > 0 && !stoppedByBackpressure) {
    const stats = await processDependencyBatch(batch, limitsCache, nowMs);
    enqueued += stats.enqueued;
    skippedPending += stats.skippedPending;
    stoppedByBackpressure = stats.stoppedByBackpressure;
  }

  return { scanned, enqueued, skippedPending, stoppedByBackpressure };
}

/** Recovers scan jobs & outbox items whose worker lease expired after a crash or network partition. */
export async function recoverStaleJobs(): Promise<{
  recoveredScanJobs: number;
  deadLetteredScanJobs: number;
  recoveredOutbox: number;
  deadLetteredOutbox: number;
}> {
  const now = new Date();
  let recoveredScanJobs = 0;
  let deadLetteredScanJobs = 0;
  let recoveredOutbox = 0;
  let deadLetteredOutbox = 0;

  const staleJobs = await ScanJob.find({
    status: 'running',
    lockedUntil: { $lt: now }
  }).limit(50);

  for (const job of staleJobs) {
    const exhausted = (job.attempts || 0) >= (job.maxAttempts || config.WORKER_MAX_ATTEMPTS);
    if (exhausted) {
      await ScanJob.updateOne(
        { _id: job._id, status: 'running' },
        {
          $set: {
            status: 'dead_letter',
            finishedAt: now,
            lockedUntil: undefined,
            lastErrorCode: 'WORKER_LEASE_EXPIRED',
            lastError: 'Worker lease expired after maximum retry attempts.'
          }
        }
      );
      deadLetteredScanJobs += 1;
      recordQueueMetric('deadLettered');
      recordQueueMetric('staleRecovered');
    } else {
      await ScanJob.updateOne(
        { _id: job._id, status: 'running' },
        {
          $set: {
            status: 'queued',
            workerId: undefined,
            lockedUntil: undefined,
            nextRunAt: new Date(Date.now() + computeRetryDelayMs(job.attempts || 1)),
            lastErrorCode: 'WORKER_LEASE_EXPIRED',
            lastError: 'Recovered from stale worker lease.'
          }
        }
      );
      recoveredScanJobs += 1;
      recordQueueMetric('staleRecovered');
      recordQueueMetric('retried');
    }
  }

  const staleOutbox = await AlertOutbox.find({
    status: 'processing',
    lockedUntil: { $lt: now }
  }).limit(50);

  for (const item of staleOutbox) {
    const exhausted = (item.attempts || 0) >= (item.maxAttempts || 5);
    await AlertOutbox.updateOne(
      { _id: item._id, status: 'processing' },
      {
        $set: {
          status: exhausted ? 'dead_letter' : 'pending',
          lockedUntil: undefined,
          nextAttemptAt: new Date(Date.now() + computeRetryDelayMs((item.attempts || 0) + 1, 10_000)),
          lastError: 'Recovered from stale delivery lease.'
        }
      }
    );
    if (exhausted) deadLetteredOutbox += 1;
    else recoveredOutbox += 1;
  }

  return { recoveredScanJobs, deadLetteredScanJobs, recoveredOutbox, deadLetteredOutbox };
}

/** Atomically claims the next highest-priority due scan job while enforcing per-tenant fairness caps. */
export async function claimNextScanJob(
  workerId: string,
  leaseMs = config.WORKER_LEASE_MS
): Promise<IScanJob | null> {
  const now = new Date();
  let excludedTenants: any[] = [];

  try {
    const busyTenants = await ScanJob.aggregate([
      { $match: { status: 'running' } },
      { $group: { _id: '$tenantUserId', count: { $sum: 1 } } },
      { $match: { count: { $gte: config.MAX_TENANT_CONCURRENT_SCANS } } }
    ]);
    excludedTenants = busyTenants.map((t: any) => t._id).filter(Boolean);
  } catch {
    excludedTenants = [];
  }

  const claimed = await ScanJob.findOneAndUpdate(
    {
      status: 'queued',
      nextRunAt: { $lte: now },
      ...(excludedTenants.length > 0 ? { tenantUserId: { $nin: excludedTenants } } : {})
    },
    {
      $set: {
        status: 'running',
        workerId,
        lockedUntil: new Date(Date.now() + leaseMs),
        startedAt: now
      },
      $inc: { attempts: 1 }
    },
    {
      sort: { priority: -1, nextRunAt: 1, createdAt: 1 },
      new: true
    }
  );

  if (claimed) {
    const waitMs = Math.max(0, now.getTime() - new Date(claimed.nextRunAt || claimed.createdAt || now).getTime());
    recordQueueMetric('claimed', waitMs);
  }
  return claimed;
}

/** Executes a claimed ScanJob under lease renewal and timeout guard, handling retries & DLQ cleanly. */
export async function executeClaimedScanJob(
  job: IScanJob,
  workerId: string,
  leaseMs = config.WORKER_LEASE_MS
): Promise<{ status: string; retryScheduled?: boolean; deadLettered?: boolean }> {
  const scanExecutionId = crypto.randomUUID();
  const startedAt = Date.now();
  const sys = await getSystemConfig().catch(() => null);
  const hardTimeoutMs = Math.max((sys?.scanTimeoutMs || config.SCAN_TIMEOUT_MS || 20000) + 15_000, 35_000);

  const renewEveryMs = Math.max(5_000, Math.floor(leaseMs / 3));
  const leaseTimer = setInterval(() => {
    void ScanJob.updateOne(
      { _id: job._id, status: 'running', workerId },
      { $set: { lockedUntil: new Date(Date.now() + leaseMs) } }
    ).catch(() => {});
  }, renewEveryMs);
  leaseTimer.unref?.();

  let timeoutHandle: NodeJS.Timeout | undefined;
  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        reject(new Error(`Scan job timed out after ${hardTimeoutMs}ms`));
      }, hardTimeoutMs);
      timeoutHandle.unref?.();
    });

    const result = await runWithLogContext(
      {
        service: 'worker',
        workerId,
        jobId: String(job._id),
        tenantId: String(job.tenantUserId),
        scanExecutionId
      },
      async () =>
        Promise.race([
          runDependencyScan(String(job.dependencyId), {
            scanExecutionId,
            deferAlerts: true
          }),
          timeoutPromise
        ])
    );

    const finishedAt = new Date();
    const durationMs = Date.now() - startedAt;

    if (result.status === 'error') {
      const classified = classifyScanError(result.error);
      if (classified.code === 'TENANT_SUSPENDED' || classified.code === 'DEPENDENCY_MISSING') {
        await ScanJob.updateOne(
          { _id: job._id },
          {
            $set: {
              status: 'completed',
              scanExecutionId,
              finishedAt,
              durationMs,
              lockedUntil: undefined,
              lastErrorCode: classified.code,
              lastError: String(redactLogValue(classified.message))
            }
          }
        );
        recordQueueMetric('completed');
        return { status: 'completed' };
      }

      const attempts = job.attempts || 1;
      const maxAttempts = job.maxAttempts || config.WORKER_MAX_ATTEMPTS;
      if (classified.retryable && attempts < maxAttempts) {
        const nextRunAt = new Date(Date.now() + computeRetryDelayMs(attempts));
        await ScanJob.updateOne(
          { _id: job._id },
          {
            $set: {
              status: 'queued',
              scanExecutionId,
              workerId: undefined,
              lockedUntil: undefined,
              nextRunAt,
              lastErrorCode: classified.code,
              lastError: String(redactLogValue(classified.message))
            }
          }
        );
        recordQueueMetric('retried');
        return { status: 'queued', retryScheduled: true };
      }

      await ScanJob.updateOne(
        { _id: job._id },
        {
          $set: {
            status: 'dead_letter',
            scanExecutionId,
            finishedAt,
            durationMs,
            lockedUntil: undefined,
            lastErrorCode: classified.code,
            lastError: String(redactLogValue(classified.message))
          }
        }
      );
      recordQueueMetric('deadLettered');
      return { status: 'dead_letter', deadLettered: true };
    }

    await ScanJob.updateOne(
      { _id: job._id },
      {
        $set: {
          status: 'completed',
          scanExecutionId,
          finishedAt,
          durationMs,
          lockedUntil: undefined,
          lastError: undefined,
          lastErrorCode: undefined
        }
      }
    );
    recordQueueMetric('completed');
    return { status: 'completed' };
  } catch (err: any) {
    const classified = classifyScanError(err);
    const finishedAt = new Date();
    const durationMs = Date.now() - startedAt;
    const attempts = job.attempts || 1;
    const maxAttempts = job.maxAttempts || config.WORKER_MAX_ATTEMPTS;

    if (classified.code === 'DEPENDENCY_MISSING' || classified.code === 'TENANT_SUSPENDED') {
      await ScanJob.updateOne(
        { _id: job._id },
        {
          $set: {
            status: 'completed',
            scanExecutionId,
            finishedAt,
            durationMs,
            lockedUntil: undefined,
            lastErrorCode: classified.code,
            lastError: String(redactLogValue(classified.message))
          }
        }
      ).catch(() => {});
      recordQueueMetric('completed');
      return { status: 'completed' };
    }

    if (classified.retryable && attempts < maxAttempts) {
      const nextRunAt = new Date(Date.now() + computeRetryDelayMs(attempts));
      await ScanJob.updateOne(
        { _id: job._id },
        {
          $set: {
            status: 'queued',
            scanExecutionId,
            workerId: undefined,
            lockedUntil: undefined,
            nextRunAt,
            lastErrorCode: classified.code,
            lastError: String(redactLogValue(classified.message))
          }
        }
      ).catch(() => {});
      recordQueueMetric('retried');
      return { status: 'queued', retryScheduled: true };
    }

    await ScanJob.updateOne(
      { _id: job._id },
      {
        $set: {
          status: 'dead_letter',
          scanExecutionId,
          finishedAt,
          durationMs,
          lockedUntil: undefined,
          lastErrorCode: classified.code,
          lastError: String(redactLogValue(classified.message))
        }
      }
    ).catch(() => {});
    recordQueueMetric('deadLettered');
    return { status: 'dead_letter', deadLettered: true };
  } finally {
    clearInterval(leaseTimer);
    if (timeoutHandle) clearTimeout(timeoutHandle);
  }
}

/** Processes pending AlertOutbox messages in bounded batches with retry/DLQ support. */
export async function processAlertOutboxBatch(
  limit = 20
): Promise<{ claimed: number; sent: number; failed: number }> {
  let claimed = 0;
  let sent = 0;
  let failed = 0;

  for (let i = 0; i < limit; i++) {
    const now = new Date();
    const item = await AlertOutbox.findOneAndUpdate(
      { status: 'pending', nextAttemptAt: { $lte: now } },
      { $set: { status: 'processing', lockedUntil: new Date(Date.now() + 60_000) } },
      { sort: { nextAttemptAt: 1 }, new: true }
    );
    if (!item) break;
    claimed += 1;
    const ok = await deliverAlertOutboxItem(item);
    if (ok) sent += 1;
    else failed += 1;
  }

  return { claimed, sent, failed };
}

/**
 * Applies configured data retention policies safely while preserving approved baselines,
 * latest snapshots, and snapshots linked to unresolved ChangeEvents.
 */
export async function pruneExpiredOperationalData(): Promise<{
  deletedSnapshots: number;
  deletedAlertLogs: number;
}> {
  const snapshotCutoff = new Date(Date.now() - config.SNAPSHOT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const logCutoff = new Date(Date.now() - config.LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000);

  const [deps, openEvents] = await Promise.all([
    Dependency.find().select('approvedBaselineSnapshotId latestSnapshotId').lean(),
    ChangeEvent.find({ status: { $in: ['open', 'acknowledged'] } })
      .select('fromSnapshotId toSnapshotId baselineSnapshotId')
      .lean()
  ]);

  const protectedIds = new Set<string>();
  for (const d of deps) {
    if (d.approvedBaselineSnapshotId) protectedIds.add(String(d.approvedBaselineSnapshotId));
    if (d.latestSnapshotId) protectedIds.add(String(d.latestSnapshotId));
  }
  for (const ev of openEvents) {
    if (ev.fromSnapshotId) protectedIds.add(String(ev.fromSnapshotId));
    if (ev.toSnapshotId) protectedIds.add(String(ev.toSnapshotId));
    if (ev.baselineSnapshotId) protectedIds.add(String(ev.baselineSnapshotId));
  }

  const snapDeleteFilter: Record<string, any> = {
    createdAt: { $lt: snapshotCutoff },
    isApprovedBaseline: { $ne: true }
  };
  if (protectedIds.size > 0) {
    snapDeleteFilter._id = { $nin: Array.from(protectedIds) };
  }

  const [snapRes, logRes] = await Promise.all([
    Snapshot.deleteMany(snapDeleteFilter),
    AlertLog.deleteMany({ createdAt: { $lt: logCutoff } })
  ]);

  return {
    deletedSnapshots: snapRes.deletedCount || 0,
    deletedAlertLogs: logRes.deletedCount || 0
  };
}

/** Returns queue depth, DLQ counts, outbox state, and active worker heartbeats for observability/admin. */
export async function getQueueOverviewStats() {
  const activeCutoff = new Date(Date.now() - 2 * 60 * 1000);
  const [queued, running, deadLetter, completed, outboxPending, outboxDeadLetter, workers] =
    await Promise.all([
      ScanJob.countDocuments({ status: 'queued' }),
      ScanJob.countDocuments({ status: 'running' }),
      ScanJob.countDocuments({ status: 'dead_letter' }),
      ScanJob.countDocuments({ status: 'completed' }),
      AlertOutbox.countDocuments({ status: 'pending' }),
      AlertOutbox.countDocuments({ status: 'dead_letter' }),
      WorkerHeartbeat.find({ lastHeartbeatAt: { $gte: activeCutoff } })
        .sort({ lastHeartbeatAt: -1 })
        .limit(50)
        .lean()
    ]);

  return {
    queued,
    running,
    deadLetter,
    completed,
    outboxPending,
    outboxDeadLetter,
    workers
  };
}

/** Starts a multi-slot durable worker loop with lease recovery, alert outbox draining, and graceful shutdown. */
export function startWorkerRuntime(options?: {
  workerId?: string;
  concurrency?: number;
  pollIntervalMs?: number;
  leaseMs?: number;
}): { stop: () => Promise<void>; workerId: string } {
  const workerId = options?.workerId || `worker-${os.hostname()}-${process.pid}-${crypto.randomUUID().slice(0, 6)}`;
  const concurrency = options?.concurrency || config.WORKER_CONCURRENCY;
  const pollIntervalMs = options?.pollIntervalMs || config.WORKER_POLL_INTERVAL_MS;
  const leaseMs = options?.leaseMs || config.WORKER_LEASE_MS;

  let stopped = false;
  let draining = false;
  let processedCount = 0;
  let failedCount = 0;
  const startedAt = new Date();
  const inFlight = new Set<Promise<void>>();

  async function writeHeartbeat(status: 'online' | 'draining' | 'stopped') {
    await WorkerHeartbeat.updateOne(
      { workerId },
      {
        $set: {
          hostname: os.hostname(),
          pid: process.pid,
          concurrency,
          activeJobs: inFlight.size,
          processedCount,
          failedCount,
          status,
          startedAt,
          lastHeartbeatAt: new Date()
        }
      },
      { upsert: true }
    ).catch(() => {});
  }

  async function pumpOnce() {
    if (stopped || draining) return;

    await processAlertOutboxBatch(15).catch((err) => {
      logger.warn('worker.outbox_error', { workerId, error: err?.message });
    });

    while (!stopped && !draining && inFlight.size < concurrency) {
      const job = await claimNextScanJob(workerId, leaseMs).catch((err) => {
        logger.warn('worker.claim_error', { workerId, error: err?.message });
        return null;
      });
      if (!job) break;

      const jobPromise = (async () => {
        try {
          const res = await executeClaimedScanJob(job, workerId, leaseMs);
          if (res.status === 'dead_letter') failedCount += 1;
          else processedCount += 1;
        } catch (err: any) {
          failedCount += 1;
          logger.error('worker.job_unhandled', {
            workerId,
            jobId: String(job._id),
            error: err?.message
          });
        }
      })().finally(() => {
        inFlight.delete(jobPromise);
      });

      inFlight.add(jobPromise);
    }
  }

  void writeHeartbeat('online');
  void recoverStaleJobs().catch(() => {});

  const pollTimer = setInterval(() => {
    void pumpOnce();
  }, pollIntervalMs);
  pollTimer.unref?.();

  const maintenanceTimer = setInterval(() => {
    void writeHeartbeat(draining ? 'draining' : 'online');
    if (!draining) {
      void recoverStaleJobs().catch(() => {});
    }
  }, 15_000);
  maintenanceTimer.unref?.();

  logger.info('worker.started', { workerId, concurrency, pollIntervalMs, leaseMs });

  return {
    workerId,
    stop: async () => {
      if (stopped) return;
      draining = true;
      clearInterval(pollTimer);
      clearInterval(maintenanceTimer);
      await writeHeartbeat('draining');
      if (inFlight.size > 0) {
        logger.info('worker.draining', { workerId, activeJobs: inFlight.size });
        await Promise.allSettled(Array.from(inFlight));
      }
      stopped = true;
      await writeHeartbeat('stopped');
      logger.info('worker.stopped', { workerId, processedCount, failedCount });
    }
  };
}
