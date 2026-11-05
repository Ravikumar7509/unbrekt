import cron from 'node-cron';
import { config } from './config.js';
import { Dependency } from './models/Dependency.js';
import { Project } from './models/Project.js';
import { User } from './models/User.js';
import { getPlanLimits } from './lib/plans.js';
import { runDependencyScan } from './services/scan.js';

/** Initiates periodic cron scanner running according to environment configuration. */
export function startScheduler(): void {
  if (!config.SCAN_ENABLED) {
    console.log('[SCHEDULER] Periodic background scanning is disabled via SCAN_ENABLED=false.');
    return;
  }

  const cronPattern = config.SCAN_CRON || '*/5 * * * *';

  cron.schedule(cronPattern, async () => {
    console.log('[SCHEDULER] Running scheduled dependency scan check...');

    try {
      const dependencies = await Dependency.find();
      let activeScans = 0;

      for (const dep of dependencies) {
        if (activeScans >= config.MAX_CONCURRENT_SCANS) {
          console.log(`[SCHEDULER] Concurrency limit (${config.MAX_CONCURRENT_SCANS}) reached, throttling remaining scans.`);
          break;
        }

        try {
          const project = await Project.findById(dep.projectId);
          if (!project) continue;

          const user = await User.findById(project.userId);
          const plan = user?.plan || 'free';
          const limits = getPlanLimits(plan);

          const now = Date.now();
          const lastScanned = dep.lastScannedAt ? dep.lastScannedAt.getTime() : 0;
          const intervalMs = limits.scanIntervalMinutes * 60 * 1000;

          if (now - lastScanned >= intervalMs) {
            activeScans++;
            console.log(`[SCHEDULER] Scanning dependency "${dep.name}" (${dep._id})...`);
            runDependencyScan(dep._id.toString())
              .catch((err) => console.error(`[SCHEDULER] Error scanning ${dep._id}:`, err.message))
              .finally(() => {
                activeScans = Math.max(0, activeScans - 1);
              });
          }
        } catch (scanErr: any) {
          console.error(`[SCHEDULER] Error checking ${dep._id}:`, scanErr.message);
        }
      }
    } catch (err: any) {
      console.error('[SCHEDULER] Error in scheduler loop:', err.message);
    }
  });

  console.log(`Scheduler started (Schedule: ${cronPattern}, Max Concurrent: ${config.MAX_CONCURRENT_SCANS})`);
}
