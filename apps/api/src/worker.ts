import 'dotenv/config';
import { config } from './config.js';
import { connectDb, disconnectDb } from './lib/db.js';
import { logger } from './lib/logger.js';
import { runSchedulerProducerTick } from './scheduler.js';
import { startWorkerRuntime, recoverStaleJobs } from './services/queue.js';

async function main() {
  logger.info('worker.process_starting', {
    env: config.NODE_ENV,
    concurrency: config.WORKER_CONCURRENCY
  });

  await connectDb();
  await recoverStaleJobs().catch(() => {});

  const handle = startWorkerRuntime({
    concurrency: config.WORKER_CONCURRENCY,
    pollIntervalMs: config.WORKER_POLL_INTERVAL_MS,
    leaseMs: config.WORKER_LEASE_MS
  });

  // Optional backup producer sweep with distributed lock every 5 minutes in case API cron is disabled
  const enqueueTimer = setInterval(() => {
    void runSchedulerProducerTick().catch((err) =>
      logger.warn('worker.enqueue_sweep_error', { error: err?.message })
    );
  }, 5 * 60 * 1000);
  enqueueTimer.unref?.();

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('worker.shutdown_signal', { signal });
    clearInterval(enqueueTimer);
    await handle.stop();
    await disconnectDb();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  logger.error('worker.fatal_startup_error', { error: err?.message });
  process.exit(1);
});
