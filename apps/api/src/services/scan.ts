import crypto from 'node:crypto';
import mongoose, { type ClientSession } from 'mongoose';
import {
  SECURITY_RULE_VERSION,
  analyzeToolsSecurity,
  calculateToolsHash,
  diffSnapshots,
  executeReadOnlyCanary,
  fetchApiTools,
  fetchMCPTools,
  fetchOpenAITools,
  securityFindingsToChangeItems,
  type CanaryExecutionResult,
  type MCPTool
} from '@unbrekt/core';
import { Dependency, type IDependency } from '../models/Dependency.js';
import { Project, type IAgentMapping } from '../models/Project.js';
import { Snapshot } from '../models/Snapshot.js';
import { ChangeEvent, type IChangeEvent } from '../models/ChangeEvent.js';
import { User } from '../models/User.js';
import { AlertSetting } from '../models/AlertSetting.js';
import { AlertLog } from '../models/AlertLog.js';
import { AlertOutbox, type IAlertOutbox } from '../models/AlertOutbox.js';
import { encryptToken } from '../lib/crypto.js';
import { decryptWebhookUrl, maskSlackWebhook } from '../lib/security.js';
import { withMongoTransaction, classifyScanError } from '../lib/mongoTx.js';
import { signBaselineRecord, verifyBaselineRecordSignature } from '../lib/baselineSigning.js';
import { logger, redactLogValue, updateLogContext } from '../lib/logger.js';
import { recordAlertMetric, recordScanMetric } from '../lib/metrics.js';
import { sendAlert, sendSlackAlert } from './notify.js';
import { config } from '../config.js';
import { getSystemConfig } from '../models/SystemConfig.js';
import { resolveDependencyAuthToken } from './mcpOAuth.js';

export interface ScanExecutionResult {
  status: 'first_snapshot' | 'unchanged' | 'changed' | 'error';
  scanExecutionId?: string;
  changeEventId?: string;
  changesCount?: number;
  risk?: string;
  category?: string;
  affectedAgents?: string[];
  skippedStdio?: boolean;
  ruleReevaluated?: boolean;
  baselineStatus?: string;
  errorCode?: string;
  canary?: CanaryExecutionResult;
  error?: string;
}

const RISK_RANKS: Record<string, number> = {
  none: 0,
  low: 1,
  medium: 2,
  high: 3,
  critical: 4
};

function canUseModelOp(
  Model: any,
  opName: 'create' | 'updateOne' | 'deleteOne' | 'findOneAndUpdate' | 'updateMany'
): boolean {
  if (typeof (Model?.[opName] as any)?.mock !== 'undefined') return true;
  return mongoose.connection.readyState === 1;
}

async function createWithOptionalSession<T>(
  Model: any,
  doc: Record<string, any>,
  session?: ClientSession
): Promise<T> {
  if (session) {
    const created = await Model.create([doc], { session });
    return created[0] as T;
  }
  return (await Model.create(doc)) as T;
}

async function saveDocWithOptionalSession(doc: any, session?: ClientSession): Promise<void> {
  if (!doc || typeof doc.save !== 'function') return;
  if (session) {
    await doc.save({ session });
  } else {
    await doc.save();
  }
}

/** Matches changed tools against project agent configurations to determine affected agents. */
export function findAffectedAgents(
  projectAgents: IAgentMapping[] = [],
  changedToolNames: Set<string>
): string[] {
  const affected: string[] = [];

  for (const agent of projectAgents) {
    const isAffected = agent.tools.some((t) => changedToolNames.has(t));
    if (isAffected) {
      affected.push(agent.name);
    }
  }

  return affected;
}

function isSecurityChangeEvent(changeEvent: Pick<IChangeEvent, 'category' | 'changes'>): boolean {
  return (
    changeEvent.category === 'security' ||
    changeEvent.category === 'mixed' ||
    changeEvent.changes?.some((c: any) => c.category === 'security' || c.kind === 'tool_poisoning_suspected') ||
    false
  );
}

/** Delivers a single AlertOutbox item with retry/dead-letter transitions and writes AlertLog. */
export async function deliverAlertOutboxItem(outboxItem: IAlertOutbox): Promise<boolean> {
  const startedAt = Date.now();
  const payload = outboxItem.payload || {};
  const channel = payload.channel === 'slack' ? 'slack' : 'email';
  const projectName = String(payload.projectName || 'Project');
  const dependencyName = String(payload.dependencyName || 'Dependency');
  const subject = String(payload.subject || `[Unbrekt Alert] ${dependencyName}`);
  const changeEventData = payload.changeEvent as IChangeEvent;

  try {
    if (channel === 'email') {
      await sendAlert(outboxItem.userEmail, projectName, dependencyName, changeEventData);
    } else {
      const slackUrl = decryptWebhookUrl(payload.slackWebhookEncrypted);
      if (!slackUrl) {
        throw new Error('Slack webhook URL missing or could not be decrypted.');
      }
      const ok = await sendSlackAlert(slackUrl, projectName, dependencyName, changeEventData);
      if (!ok) {
        throw new Error('Slack webhook delivery returned non-2xx status.');
      }
    }

    if (canUseModelOp(AlertLog, 'create')) {
      await AlertLog.create({
        userId: outboxItem.tenantUserId,
        projectId: outboxItem.projectId,
        projectName,
        dependencyName,
        channel,
        recipient: String(payload.recipient || outboxItem.userEmail),
        subject,
        risk: changeEventData?.risk || 'medium',
        status: 'sent'
      });
    }

    if (canUseModelOp(AlertOutbox, 'updateOne')) {
      await AlertOutbox.updateOne(
        { _id: outboxItem._id },
        {
          $set: {
            status: 'sent',
            sentAt: new Date(),
            lockedUntil: undefined,
            lastError: undefined
          }
        }
      );
    }

    recordAlertMetric(true, Date.now() - startedAt);
    return true;
  } catch (err: any) {
    const errMsg = String(redactLogValue(err?.message || 'Alert delivery failed'));
    const nextAttempts = (outboxItem.attempts || 0) + 1;
    const maxAttempts = outboxItem.maxAttempts || 5;
    const exhausted = nextAttempts >= maxAttempts;
    const baseDelayMs = Math.min(30 * 60 * 1000, 15_000 * Math.pow(2, nextAttempts - 1));
    const jitterMs = Math.floor(Math.random() * Math.max(1000, baseDelayMs * 0.25));

    if (canUseModelOp(AlertLog, 'create')) {
      await AlertLog.create({
        userId: outboxItem.tenantUserId,
        projectId: outboxItem.projectId,
        projectName,
        dependencyName,
        channel,
        recipient: String(payload.recipient || outboxItem.userEmail),
        subject,
        risk: changeEventData?.risk || 'medium',
        status: 'failed',
        error: errMsg
      }).catch(() => {});
    }

    if (canUseModelOp(AlertOutbox, 'updateOne')) {
      await AlertOutbox.updateOne(
        { _id: outboxItem._id },
        {
          $set: {
            status: exhausted ? 'dead_letter' : 'pending',
            attempts: nextAttempts,
            lockedUntil: undefined,
            nextAttemptAt: new Date(Date.now() + baseDelayMs + jitterMs),
            lastError: errMsg
          }
        }
      ).catch(() => {});
    }

    recordAlertMetric(false, Date.now() - startedAt);
    logger.warn('alert.delivery_failed', {
      outboxId: String(outboxItem._id),
      channel,
      attempts: nextAttempts,
      exhausted,
      error: errMsg
    });
    return false;
  }
}

async function prepareOrDispatchAlerts(params: {
  project: any;
  dependency: any;
  userEmail: string;
  changeEvent: IChangeEvent;
  session?: ClientSession;
}): Promise<IAlertOutbox[]> {
  const { project, dependency, userEmail, changeEvent, session } = params;
  const alertSetting = await AlertSetting.findOne({ userId: project.userId });
  const minRank = alertSetting ? (RISK_RANKS[alertSetting.minRiskLevel] ?? 3) : 3;
  const currentRank = RISK_RANKS[changeEvent.risk] ?? 0;
  const isSecurityEvent = isSecurityChangeEvent(changeEvent);

  const alwaysAlertOnSecurity = alertSetting ? alertSetting.alwaysAlertOnSecurity !== false : true;
  if (currentRank < minRank && !(isSecurityEvent && alwaysAlertOnSecurity)) {
    return [];
  }

  const subjectTag = isSecurityEvent ? 'Security Alert' : 'Alert';
  const targetEmail = alertSetting?.emailRecipient || userEmail;
  const emailEnabled = alertSetting ? alertSetting.emailEnabled : true;
  const rawSlackStored = alertSetting?.slackWebhookUrl || project.slackWebhookUrl;
  const slackUrl = decryptWebhookUrl(rawSlackStored);
  const slackEnabled = Boolean((alertSetting ? alertSetting.slackEnabled : !!project.slackWebhookUrl) && slackUrl);

  const eventPayload = {
    _id: String((changeEvent as any)._id || ''),
    risk: changeEvent.risk,
    confidence: changeEvent.confidence,
    category: changeEvent.category,
    changes: changeEvent.changes,
    affectedAgents: changeEvent.affectedAgents
  };

  if (canUseModelOp(AlertOutbox, 'create')) {
    const queuedItems: IAlertOutbox[] = [];
    if (emailEnabled && targetEmail) {
      try {
        const doc = await createWithOptionalSession<IAlertOutbox>(
          AlertOutbox,
          {
            projectId: project._id,
            dependencyId: dependency._id,
            changeEventId: (changeEvent as any)._id,
            tenantUserId: project.userId,
            idempotencyKey: `${String((changeEvent as any)._id)}:email`,
            userEmail: targetEmail,
            status: 'pending',
            nextAttemptAt: new Date(),
            payload: {
              channel: 'email',
              projectName: project.name,
              dependencyName: dependency.name,
              recipient: targetEmail,
              subject: `[Unbrekt ${subjectTag} - ${changeEvent.risk.toUpperCase()}] ${dependency.name}`,
              changeEvent: eventPayload
            }
          },
          session
        );
        queuedItems.push(doc);
      } catch (err: any) {
        if (err?.code !== 11000) throw err;
      }
    }

    if (slackEnabled && slackUrl) {
      const maskedSlackRecipient = maskSlackWebhook(slackUrl) || 'slack-webhook';
      const encryptedSlack = encryptToken(slackUrl);
      try {
        const doc = await createWithOptionalSession<IAlertOutbox>(
          AlertOutbox,
          {
            projectId: project._id,
            dependencyId: dependency._id,
            changeEventId: (changeEvent as any)._id,
            tenantUserId: project.userId,
            idempotencyKey: `${String((changeEvent as any)._id)}:slack`,
            userEmail: targetEmail || userEmail,
            status: 'pending',
            nextAttemptAt: new Date(),
            payload: {
              channel: 'slack',
              projectName: project.name,
              dependencyName: dependency.name,
              recipient: maskedSlackRecipient,
              slackWebhookEncrypted: encryptedSlack,
              subject: `[Unbrekt ${subjectTag}] ${dependency.name}`,
              changeEvent: eventPayload
            }
          },
          session
        );
        queuedItems.push(doc);
      } catch (err: any) {
        if (err?.code !== 11000) throw err;
      }
    }

    return queuedItems;
  }

  // Fallback for disconnected unit-test environments without AlertOutbox mocks
  if (emailEnabled && targetEmail) {
    try {
      await sendAlert(targetEmail, project.name, dependency.name, changeEvent);
      if (canUseModelOp(AlertLog, 'create')) {
        await AlertLog.create({
          userId: project.userId,
          projectId: project._id,
          projectName: project.name,
          dependencyName: dependency.name,
          channel: 'email',
          recipient: targetEmail,
          subject: `[Unbrekt ${subjectTag} - ${changeEvent.risk.toUpperCase()}] ${dependency.name}`,
          risk: changeEvent.risk,
          status: 'sent'
        });
      }
    } catch (err: any) {
      if (canUseModelOp(AlertLog, 'create')) {
        await AlertLog.create({
          userId: project.userId,
          projectId: project._id,
          projectName: project.name,
          dependencyName: dependency.name,
          channel: 'email',
          recipient: targetEmail,
          subject: `[Unbrekt ${subjectTag} - ${changeEvent.risk.toUpperCase()}] ${dependency.name}`,
          risk: changeEvent.risk,
          status: 'failed',
          error: String(err?.message || 'Alert send failed')
        }).catch(() => {});
      }
    }
  }

  if (slackEnabled && slackUrl) {
    const maskedSlackRecipient = maskSlackWebhook(slackUrl) || 'slack-webhook';
    try {
      await sendSlackAlert(slackUrl, project.name, dependency.name, changeEvent);
      if (canUseModelOp(AlertLog, 'create')) {
        await AlertLog.create({
          userId: project.userId,
          projectId: project._id,
          projectName: project.name,
          dependencyName: dependency.name,
          channel: 'slack',
          recipient: maskedSlackRecipient,
          subject: `[Unbrekt ${subjectTag}] ${dependency.name}`,
          risk: changeEvent.risk,
          status: 'sent'
        });
      }
    } catch (err: any) {
      if (canUseModelOp(AlertLog, 'create')) {
        await AlertLog.create({
          userId: project.userId,
          projectId: project._id,
          projectName: project.name,
          dependencyName: dependency.name,
          channel: 'slack',
          recipient: maskedSlackRecipient,
          subject: `[Unbrekt ${subjectTag}] ${dependency.name}`,
          risk: changeEvent.risk,
          status: 'failed',
          error: String(err?.message || 'Slack send failed')
        }).catch(() => {});
      }
    }
  }

  return [];
}

/** Approves a dependency snapshot as its explicit signed trust baseline. */
export async function approveDependencyBaseline(params: {
  dependency: IDependency;
  snapshotId?: string;
  actorEmail: string;
  note?: string;
}): Promise<{ snapshotId: string; hash: string; integrityHash: string }> {
  const { dependency, snapshotId, actorEmail, note } = params;
  const targetSnapshot = snapshotId
    ? await Snapshot.findOne({ _id: snapshotId, dependencyId: dependency._id })
    : await Snapshot.findOne({ dependencyId: dependency._id }).sort({ createdAt: -1 });

  if (!targetSnapshot) {
    const err: any = new Error('Target snapshot not found for baseline approval.');
    err.status = 404;
    err.isUserSafe = true;
    throw err;
  }

  const integrityHash = signBaselineRecord({
    dependencyId: String(dependency._id),
    snapshotId: String(targetSnapshot._id),
    hash: targetSnapshot.hash,
    ruleVersion: targetSnapshot.ruleVersion || SECURITY_RULE_VERSION
  });

  await withMongoTransaction(async (session) => {
    if (canUseModelOp(Snapshot, 'updateMany')) {
      await Snapshot.updateMany(
        { dependencyId: dependency._id, isApprovedBaseline: true },
        { $set: { isApprovedBaseline: false } },
        session ? { session } : undefined
      );
    }
    if (canUseModelOp(Snapshot, 'updateOne')) {
      await Snapshot.updateOne(
        { _id: targetSnapshot._id },
        { $set: { isApprovedBaseline: true, integrityHash, commitState: 'committed' } },
        session ? { session } : undefined
      );
    }

    const history = Array.isArray(dependency.baselineHistory) ? [...dependency.baselineHistory] : [];
    history.unshift({
      snapshotId: targetSnapshot._id as any,
      hash: targetSnapshot.hash,
      action: 'approved',
      actorEmail,
      ...(note ? { note } : {}),
      at: new Date()
    });

    dependency.baselineStatus = 'approved';
    dependency.approvedBaselineSnapshotId = targetSnapshot._id as any;
    dependency.baselineApprovedBy = actorEmail;
    dependency.baselineApprovedAt = new Date();
    dependency.baselineIntegrityHash = integrityHash;
    dependency.baselineHistory = history.slice(0, 50);
    await saveDocWithOptionalSession(dependency, session);

    if (canUseModelOp(ChangeEvent, 'updateMany')) {
      await ChangeEvent.updateMany(
        {
          dependencyId: dependency._id,
          toSnapshotId: targetSnapshot._id,
          approvedChange: { $ne: true }
        },
        { $set: { approvedChange: true } },
        session ? { session } : undefined
      );
    }
  });

  return {
    snapshotId: String(targetSnapshot._id),
    hash: targetSnapshot.hash,
    integrityHash
  };
}

/** Rolls a dependency trust baseline back to an earlier verified historical snapshot. */
export async function rollbackDependencyBaseline(params: {
  dependency: IDependency;
  snapshotId: string;
  actorEmail: string;
  note?: string;
}): Promise<{ snapshotId: string; hash: string; integrityHash: string }> {
  const { dependency, snapshotId, actorEmail, note } = params;
  const targetSnapshot = await Snapshot.findOne({ _id: snapshotId, dependencyId: dependency._id });
  if (!targetSnapshot) {
    const err: any = new Error('Target historical snapshot not found for rollback.');
    err.status = 404;
    err.isUserSafe = true;
    throw err;
  }

  if (targetSnapshot.integrityHash) {
    const valid = verifyBaselineRecordSignature({
      dependencyId: String(dependency._id),
      snapshotId: String(targetSnapshot._id),
      hash: targetSnapshot.hash,
      ruleVersion: targetSnapshot.ruleVersion,
      signature: targetSnapshot.integrityHash
    });
    if (!valid) {
      const err: any = new Error('Snapshot integrity verification failed; refusing baseline rollback.');
      err.status = 409;
      err.isUserSafe = true;
      throw err;
    }
  }

  const integrityHash = signBaselineRecord({
    dependencyId: String(dependency._id),
    snapshotId: String(targetSnapshot._id),
    hash: targetSnapshot.hash,
    ruleVersion: targetSnapshot.ruleVersion || SECURITY_RULE_VERSION
  });

  await withMongoTransaction(async (session) => {
    if (canUseModelOp(Snapshot, 'updateMany')) {
      await Snapshot.updateMany(
        { dependencyId: dependency._id, isApprovedBaseline: true },
        { $set: { isApprovedBaseline: false } },
        session ? { session } : undefined
      );
    }
    if (canUseModelOp(Snapshot, 'updateOne')) {
      await Snapshot.updateOne(
        { _id: targetSnapshot._id },
        { $set: { isApprovedBaseline: true, integrityHash, commitState: 'committed' } },
        session ? { session } : undefined
      );
    }

    const history = Array.isArray(dependency.baselineHistory) ? [...dependency.baselineHistory] : [];
    history.unshift({
      snapshotId: targetSnapshot._id as any,
      hash: targetSnapshot.hash,
      action: 'rollback',
      actorEmail,
      ...(note ? { note } : {}),
      at: new Date()
    });

    dependency.baselineStatus =
      dependency.latestSnapshotId && String(dependency.latestSnapshotId) !== String(targetSnapshot._id)
        ? 'drifted'
        : 'approved';
    dependency.approvedBaselineSnapshotId = targetSnapshot._id as any;
    dependency.baselineApprovedBy = actorEmail;
    dependency.baselineApprovedAt = new Date();
    dependency.baselineIntegrityHash = integrityHash;
    dependency.baselineHistory = history.slice(0, 50);
    await saveDocWithOptionalSession(dependency, session);
  });

  return {
    snapshotId: String(targetSnapshot._id),
    hash: targetSnapshot.hash,
    integrityHash
  };
}

/**
 * Shared transactional snapshot ingestion pipeline used by Cloud scanner workers (`runDependencyScan`)
 * and CLI push ingestion (`POST /api/cli/push`). Guarantees Snapshot + ChangeEvent + AlertOutbox consistency,
 * rule-version re-evaluation on unchanged hashes, and explicit baseline tracking.
 */
export async function ingestToolsSnapshot(params: {
  project: any;
  dependency: any;
  userEmail: string;
  newTools: MCPTool[];
  scanExecutionId?: string;
  deferAlerts?: boolean;
}): Promise<ScanExecutionResult> {
  const { project, dependency, userEmail, newTools, scanExecutionId, deferAlerts } = params;
  const newHash = calculateToolsHash(newTools);
  const now = new Date();

  const latestSnapshot = await Snapshot.findOne({ dependencyId: dependency._id }).sort({
    createdAt: -1
  });

  const txOutcome = await withMongoTransaction(async (session) => {
    // Case 1: First-ever snapshot
    if (!latestSnapshot) {
      const firstSnapshot = await createWithOptionalSession<any>(
        Snapshot,
        {
          projectId: project._id,
          dependencyId: dependency._id,
          hash: newHash,
          tools: newTools,
          ruleVersion: SECURITY_RULE_VERSION,
          commitState: session ? 'committed' : 'pending',
          isApprovedBaseline: false
        },
        session
      );

      let initialSecurityEvent: IChangeEvent | null = null;
      let queuedAlerts: IAlertOutbox[] = [];

      try {
        const initialFindings = analyzeToolsSecurity(newTools);
        if (initialFindings.length > 0) {
          const securityChanges = securityFindingsToChangeItems(initialFindings);
          const changedToolsSet = new Set<string>(securityChanges.map((c) => c.tool));
          const affectedAgents = findAffectedAgents(project.agents, changedToolsSet);
          const highestSecurityRisk = initialFindings.some((f) => f.severity === 'critical')
            ? 'critical'
            : 'high';

          initialSecurityEvent = await createWithOptionalSession<IChangeEvent>(
            ChangeEvent,
            {
              projectId: project._id,
              dependencyId: dependency._id,
              toSnapshotId: firstSnapshot._id,
              risk: highestSecurityRisk,
              confidence: 98,
              category: 'security',
              changes: securityChanges,
              affectedAgents,
              status: 'open',
              ruleVersion: SECURITY_RULE_VERSION,
              approvedChange: false
            },
            session
          );

          queuedAlerts = await prepareOrDispatchAlerts({
            project,
            dependency,
            userEmail,
            changeEvent: initialSecurityEvent,
            session
          });
        }

        const sig = signBaselineRecord({
          dependencyId: String(dependency._id),
          snapshotId: String(firstSnapshot._id),
          hash: newHash,
          ruleVersion: SECURITY_RULE_VERSION
        });

        dependency.lastScanStatus = 'first_snapshot';
        dependency.lastError = undefined;
        dependency.lastErrorCode = undefined;
        dependency.lastScannedAt = now;
        dependency.lastScanExecutionId = scanExecutionId;
        dependency.lastAnalyzedRuleVersion = SECURITY_RULE_VERSION;
        dependency.latestSnapshotId = firstSnapshot._id;
        dependency.baselineStatus = 'pending_approval';
        await saveDocWithOptionalSession(dependency, session);

        if (canUseModelOp(Snapshot, 'updateOne')) {
          await Snapshot.updateOne(
            { _id: firstSnapshot._id },
            { $set: { commitState: 'committed', integrityHash: sig } },
            session ? { session } : undefined
          );
        }

        return {
          queuedAlerts,
          result: {
            status: 'first_snapshot' as const,
            scanExecutionId,
            baselineStatus: 'pending_approval',
            risk: initialSecurityEvent ? initialSecurityEvent.risk : 'none',
            category: initialSecurityEvent ? 'security' : undefined,
            ...(initialSecurityEvent
              ? {
                  changeEventId: String((initialSecurityEvent as any)._id),
                  changesCount: initialSecurityEvent.changes.length,
                  affectedAgents: initialSecurityEvent.affectedAgents
                }
              : { affectedAgents: [] })
          }
        };
      } catch (err) {
        if (!session && firstSnapshot?._id && canUseModelOp(Snapshot, 'deleteOne')) {
          await Snapshot.deleteOne({ _id: firstSnapshot._id }).catch(() => {});
        }
        throw err;
      }
    }

    // Case 2: Hash unchanged — still check whether security rules changed since last analysis
    if (latestSnapshot.hash === newHash) {
      const prevRuleVersion =
        dependency.lastAnalyzedRuleVersion || (latestSnapshot as any).ruleVersion || '';
      const shouldReanalyzeRules = Boolean(prevRuleVersion && prevRuleVersion !== SECURITY_RULE_VERSION) || !prevRuleVersion;

      if (shouldReanalyzeRules) {
        const ruleFindings = analyzeToolsSecurity(newTools);
        if (ruleFindings.length > 0) {
          const securityChanges = securityFindingsToChangeItems(ruleFindings);
          const changedToolsSet = new Set<string>(securityChanges.map((c) => c.tool));
          const affectedAgents = findAffectedAgents(project.agents, changedToolsSet);
          const highestSecurityRisk = ruleFindings.some((f) => f.severity === 'critical')
            ? 'critical'
            : 'high';

          const ruleEvent = await createWithOptionalSession<IChangeEvent>(
            ChangeEvent,
            {
              projectId: project._id,
              dependencyId: dependency._id,
              fromSnapshotId: latestSnapshot._id,
              toSnapshotId: latestSnapshot._id,
              risk: highestSecurityRisk,
              confidence: 96,
              category: 'security',
              changes: securityChanges,
              affectedAgents,
              status: 'open',
              ruleVersion: SECURITY_RULE_VERSION,
              baselineSnapshotId: dependency.approvedBaselineSnapshotId || latestSnapshot._id,
              approvedChange: false
            },
            session
          );

          const queuedAlerts = await prepareOrDispatchAlerts({
            project,
            dependency,
            userEmail,
            changeEvent: ruleEvent,
            session
          });

          dependency.lastScanStatus = 'changed';
          dependency.lastError = undefined;
          dependency.lastErrorCode = undefined;
          dependency.lastScannedAt = now;
          dependency.lastScanExecutionId = scanExecutionId;
          dependency.lastAnalyzedRuleVersion = SECURITY_RULE_VERSION;
          dependency.latestSnapshotId = latestSnapshot._id;
          if (!dependency.baselineStatus) dependency.baselineStatus = 'pending_approval';
          await saveDocWithOptionalSession(dependency, session);

          return {
            queuedAlerts,
            result: {
              status: 'changed' as const,
              scanExecutionId,
              ruleReevaluated: true,
              baselineStatus: dependency.baselineStatus,
              changeEventId: String((ruleEvent as any)._id),
              changesCount: ruleEvent.changes.length,
              risk: ruleEvent.risk,
              category: 'security',
              affectedAgents
            }
          };
        }
      }

      dependency.lastScanStatus = 'unchanged';
      dependency.lastError = undefined;
      dependency.lastErrorCode = undefined;
      dependency.lastScannedAt = now;
      dependency.lastScanExecutionId = scanExecutionId;
      dependency.lastAnalyzedRuleVersion = SECURITY_RULE_VERSION;
      dependency.latestSnapshotId = latestSnapshot._id;
      await saveDocWithOptionalSession(dependency, session);

      return {
        queuedAlerts: [] as IAlertOutbox[],
        result: {
          status: 'unchanged' as const,
          scanExecutionId,
          baselineStatus: dependency.baselineStatus || 'pending_approval',
          risk: 'none',
          changesCount: 0,
          affectedAgents: []
        }
      };
    }

    // Case 3: Contract hash drifted — diff, sign snapshot, emit ChangeEvent, and persist outbox
    const diff = diffSnapshots(latestSnapshot.tools, newTools);

    const newSnapshot = await createWithOptionalSession<any>(
      Snapshot,
      {
        projectId: project._id,
        dependencyId: dependency._id,
        hash: newHash,
        tools: newTools,
        ruleVersion: SECURITY_RULE_VERSION,
        commitState: session ? 'committed' : 'pending',
        isApprovedBaseline: false
      },
      session
    );

    try {
      const changedToolsSet = new Set<string>(diff.changes.map((c: any) => c.tool));
      const affectedAgents = findAffectedAgents(project.agents, changedToolsSet);

      const changeEvent = await createWithOptionalSession<IChangeEvent>(
        ChangeEvent,
        {
          projectId: project._id,
          dependencyId: dependency._id,
          fromSnapshotId: latestSnapshot._id,
          toSnapshotId: newSnapshot._id,
          risk: diff.risk,
          confidence: diff.confidence,
          category: diff.category || 'schema',
          changes: diff.changes,
          affectedAgents,
          status: 'open',
          ruleVersion: SECURITY_RULE_VERSION,
          baselineSnapshotId: dependency.approvedBaselineSnapshotId || latestSnapshot._id,
          approvedChange: false
        },
        session
      );

      const queuedAlerts = await prepareOrDispatchAlerts({
        project,
        dependency,
        userEmail,
        changeEvent,
        session
      });

      const sig = signBaselineRecord({
        dependencyId: String(dependency._id),
        snapshotId: String(newSnapshot._id),
        hash: newHash,
        ruleVersion: SECURITY_RULE_VERSION
      });

      const nextBaselineStatus = dependency.approvedBaselineSnapshotId ? 'drifted' : 'pending_approval';
      dependency.lastScanStatus = 'changed';
      dependency.lastError = undefined;
      dependency.lastErrorCode = undefined;
      dependency.lastScannedAt = now;
      dependency.lastScanExecutionId = scanExecutionId;
      dependency.lastAnalyzedRuleVersion = SECURITY_RULE_VERSION;
      dependency.latestSnapshotId = newSnapshot._id;
      dependency.baselineStatus = nextBaselineStatus;
      await saveDocWithOptionalSession(dependency, session);

      if (canUseModelOp(Snapshot, 'updateOne')) {
        await Snapshot.updateOne(
          { _id: newSnapshot._id },
          { $set: { commitState: 'committed', integrityHash: sig } },
          session ? { session } : undefined
        );
      }

      return {
        queuedAlerts,
        result: {
          status: 'changed' as const,
          scanExecutionId,
          baselineStatus: nextBaselineStatus,
          changeEventId: String((changeEvent as any)._id),
          changesCount: diff.changes.length,
          risk: diff.risk,
          category: diff.category,
          affectedAgents
        }
      };
    } catch (err) {
      if (!session && newSnapshot?._id && canUseModelOp(Snapshot, 'deleteOne')) {
        await Snapshot.deleteOne({ _id: newSnapshot._id }).catch(() => {});
      }
      throw err;
    }
  });

  const { queuedAlerts, result } = txOutcome.result;
  if (!deferAlerts && queuedAlerts.length > 0) {
    for (const alertItem of queuedAlerts) {
      await deliverAlertOutboxItem(alertItem).catch(() => {});
    }
  }

  return result;
}

/** Fetches MCP/OpenAI/API contracts, runs deep schema diffing + tool-poisoning analysis, optional read-only canary, and fires alerts. */
export async function runDependencyScan(
  dependencyId: string,
  opts?: { scanExecutionId?: string; deferAlerts?: boolean }
): Promise<ScanExecutionResult> {
  const scanExecutionId = opts?.scanExecutionId || crypto.randomUUID();
  updateLogContext({ scanExecutionId });
  const startedAt = Date.now();

  const dependency = await Dependency.findById(dependencyId);
  if (!dependency) {
    throw new Error('Dependency not found');
  }

  // Never execute local CLI stdio commands on the multi-tenant SaaS server
  if (dependency.transport === 'stdio' || dependency.url.startsWith('stdio://')) {
    return {
      status: (dependency.lastScanStatus as ScanExecutionResult['status']) || 'unchanged',
      scanExecutionId,
      skippedStdio: true
    };
  }

  const project = await Project.findById(dependency.projectId);
  if (!project) {
    throw new Error('Associated project not found');
  }

  updateLogContext({ tenantId: String(project.userId) });
  const user = await User.findById(project.userId);
  if (user?.status === 'suspended') {
    return {
      status: 'error',
      scanExecutionId,
      errorCode: 'TENANT_SUSPENDED',
      error: 'Tenant account is suspended'
    };
  }
  const userEmail = user?.email || 'user@example.com';

  // 1. Resolve outbound Bearer or OAuth 2.1 access token (with automatic refresh when near expiry)
  let authToken: string | undefined;
  try {
    authToken = await resolveDependencyAuthToken(dependency);
  } catch (authErr: any) {
    const classified = classifyScanError(authErr);
    const safeMsg = String(redactLogValue(classified.message || 'Failed to resolve upstream auth credentials'));
    dependency.lastScanStatus = 'error';
    dependency.lastError = safeMsg;
    dependency.lastErrorCode = classified.code;
    dependency.lastScanExecutionId = scanExecutionId;
    dependency.lastScannedAt = new Date();
    await saveDocWithOptionalSession(dependency);
    recordScanMetric({ ok: false, durationMs: Date.now() - startedAt, errorCode: classified.code });
    return { status: 'error', scanExecutionId, errorCode: classified.code, error: safeMsg };
  }

  // 2. Fetch tools according to protocol type (MCP, OpenAI, or SaaS API)
  let newTools: MCPTool[];
  const sys = await getSystemConfig().catch(() => null);
  const timeoutMs = sys?.scanTimeoutMs || config.SCAN_TIMEOUT_MS || 20000;
  const targetOptions = {
    blockPrivate: true,
    allowInsecureHttp: Boolean(dependency.allowInsecureHttp)
  };

  try {
    if (dependency.type === 'openai') {
      newTools = await fetchOpenAITools(dependency.url, authToken, timeoutMs, targetOptions);
    } else if (dependency.type === 'api') {
      newTools = await fetchApiTools(dependency.url, authToken, timeoutMs, targetOptions);
    } else {
      newTools = await fetchMCPTools(dependency.url, authToken, timeoutMs, targetOptions);
    }
  } catch (err: any) {
    const classified = classifyScanError(err);
    const safeMsg = String(redactLogValue(classified.message || `${(dependency.type || 'MCP').toUpperCase()} fetch failed or timed out`));
    dependency.lastScanStatus = 'error';
    dependency.lastError = safeMsg;
    dependency.lastErrorCode = classified.code;
    dependency.lastScanExecutionId = scanExecutionId;
    dependency.lastScannedAt = new Date();
    await saveDocWithOptionalSession(dependency);
    recordScanMetric({ ok: false, durationMs: Date.now() - startedAt, errorCode: classified.code });
    logger.warn('scan.fetch_failed', {
      dependencyId: String(dependency._id),
      errorCode: classified.code,
      error: safeMsg
    });
    return { status: 'error', scanExecutionId, errorCode: classified.code, error: safeMsg };
  }

  // 3. Ingest snapshot, diff, security checks & alerts
  const result = await ingestToolsSnapshot({
    project,
    dependency,
    userEmail,
    newTools,
    scanExecutionId,
    deferAlerts: opts?.deferAlerts
  });

  // 4. Optional opt-in Read-Only Canary probe (never runs on stdio, inline, or non-MCP dependencies)
  if (
    dependency.canaryEnabled &&
    dependency.type === 'mcp' &&
    dependency.transport !== 'inline' &&
    /^https?:\/\//i.test(dependency.url)
  ) {
    const canaryResult = await executeReadOnlyCanary({
      url: dependency.url,
      tools: newTools,
      authToken,
      canaryTool: dependency.canaryTool,
      canaryArgsJson: dependency.canaryArgsJson,
      timeoutMs: Math.min(timeoutMs, 10000),
      blockPrivate: true,
      allowInsecureHttp: Boolean(dependency.allowInsecureHttp),
      ...(dependency.canaryTool ? { allowedTools: [dependency.canaryTool] } : {})
    });

    dependency.lastCanaryStatus = canaryResult.status;
    dependency.lastCanaryTool = canaryResult.tool;
    dependency.lastCanaryLatencyMs = canaryResult.latencyMs;
    dependency.lastCanaryError = canaryResult.error;
    dependency.lastCanaryCheckedAt = new Date(canaryResult.checkedAt);
    await saveDocWithOptionalSession(dependency);

    result.canary = canaryResult;
  }

  recordScanMetric({
    ok: result.status !== 'error',
    durationMs: Date.now() - startedAt,
    driftDetected: result.status === 'changed',
    securityDetected: result.category === 'security' || result.category === 'mixed'
  });

  return result;
}
