import '../config.js';
import { connectDb, disconnectDb } from '../lib/db.js';
import { logger } from '../lib/logger.js';
import { AdminAuditLog } from '../models/AdminAuditLog.js';
import { AlertLog } from '../models/AlertLog.js';
import { AlertOutbox } from '../models/AlertOutbox.js';
import { AlertSetting } from '../models/AlertSetting.js';
import { ApiKey } from '../models/ApiKey.js';
import { ChangeEvent } from '../models/ChangeEvent.js';
import { Dependency } from '../models/Dependency.js';
import { Inquiry } from '../models/Inquiry.js';
import { McpOAuthState } from '../models/McpOAuthState.js';
import { OAuthCode } from '../models/OAuthCode.js';
import { Otp } from '../models/Otp.js';
import { PaymentTransaction } from '../models/PaymentTransaction.js';
import { Project } from '../models/Project.js';
import { ProjectInvite } from '../models/ProjectInvite.js';
import { ScanJob } from '../models/ScanJob.js';
import { Snapshot } from '../models/Snapshot.js';
import { SystemConfig } from '../models/SystemConfig.js';
import { User } from '../models/User.js';
import { WebhookEvent } from '../models/WebhookEvent.js';
import { WorkerHeartbeat } from '../models/WorkerHeartbeat.js';

/** Synchronizes all Mongoose schema indexes across collections for zero-downtime production rollouts. */
async function main(): Promise<void> {
  await connectDb();
  const models = [
    User,
    Project,
    Dependency,
    Snapshot,
    ChangeEvent,
    AlertLog,
    AlertSetting,
    AlertOutbox,
    ScanJob,
    WorkerHeartbeat,
    WebhookEvent,
    PaymentTransaction,
    AdminAuditLog,
    ApiKey,
    McpOAuthState,
    OAuthCode,
    Otp,
    ProjectInvite,
    SystemConfig,
    Inquiry
  ];

  for (const model of models) {
    await model.createIndexes();
    logger.info('Synchronized indexes', { model: model.modelName });
  }
  await disconnectDb();
}

main().catch(async (err) => {
  logger.error('Failed to synchronize database indexes', { error: err?.message || String(err) });
  await disconnectDb().catch(() => {});
  process.exit(1);
});
