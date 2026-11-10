import cron from 'node-cron';
import { config } from './config.js';
import { Dependency } from './models/Dependency.js';
import { Project } from './models/Project.js';
import { User } from './models/User.js';
import { getSystemConfig } from './models/SystemConfig.js';
import { getDynamicPlanLimits } from './lib/plans.js';
import { runDependencyScan } from './services/scan.js';

/** Initiates periodic cron scanner running according to dynamic SystemConfig and environment configuration. */
export function startScheduler(): void {
  const cronPattern = config.SCAN_CRON || '*/5 * * * *';

  cron.schedule(cronPattern, async () => {
    try {
      const sys = await getSystemConfig();
      if (!sys.scanEnabled) {
        return;
      }

      console.log('[SCHEDULER] Running scheduled dependency scan check...');

      // Sort by oldest scanned first so no dependency is ever starved in large fleets
      const dependencies = await Dependency.find().sort({ lastScannedAt: 1 });
      const maxConcurrent = sys.maxConcurrentScans || config.MAX_CONCURRENT_SCANS || 5;
      let launchedInBatch = 0;

      for (const dep of dependencies) {
        if (launchedInBatch >= maxConcurrent) {
          console.log(
            `[SCHEDULER] Batch concurrency cap (${maxConcurrent}) reached; remaining items queued for next cycle.`
          );
          break;
        }

        try {
          const project = await Project.findById(dep.projectId);
          if (!project) continue;

          const user = await User.findById(project.userId);
          // Skip suspended or deleted users
          if (!user || user.status === 'suspended') continue;

          const plan = user.plan || 'free';
          const limits = await getDynamicPlanLimits(plan);

          const now = Date.now();
          const lastScanned = dep.lastScannedAt ? dep.lastScannedAt.getTime() : 0;
          const intervalMs = limits.scanIntervalMinutes * 60 * 1000;

          if (now - lastScanned >= intervalMs) {
            launchedInBatch++;
            console.log(`[SCHEDULER] Scanning dependency "${dep.name}" (${dep._id})...`);
            runDependencyScan(dep._id.toString()).catch((err) =>
              console.error(`[SCHEDULER] Error scanning ${dep._id}:`, err.message)
            );
          }
        } catch (scanErr: any) {
          console.error(`[SCHEDULER] Error checking ${dep._id}:`, scanErr.message);
        }
      }
    } catch (err: any) {
      console.error('[SCHEDULER] Error in scheduler loop:', err.message);
    }
  });

  console.log(
    `Scheduler started (Schedule: ${cronPattern}, Max Concurrent: ${config.MAX_CONCURRENT_SCANS})`
  );
}
