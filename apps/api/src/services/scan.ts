import {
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
import { Dependency } from '../models/Dependency.js';
import { Project, type IAgentMapping } from '../models/Project.js';
import { Snapshot } from '../models/Snapshot.js';
import { ChangeEvent, type IChangeEvent } from '../models/ChangeEvent.js';
import { User } from '../models/User.js';
import { AlertSetting } from '../models/AlertSetting.js';
import { AlertLog } from '../models/AlertLog.js';
import { decryptWebhookUrl, maskSlackWebhook } from '../lib/security.js';
import { sendAlert, sendSlackAlert } from './notify.js';
import { config } from '../config.js';
import { getSystemConfig } from '../models/SystemConfig.js';
import { resolveDependencyAuthToken } from './mcpOAuth.js';

export interface ScanExecutionResult {
  status: 'first_snapshot' | 'unchanged' | 'changed' | 'error';
  changeEventId?: string;
  changesCount?: number;
  risk?: string;
  category?: string;
  affectedAgents?: string[];
  skippedStdio?: boolean;
  canary?: CanaryExecutionResult;
  error?: string;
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

const RISK_RANKS: Record<string, number> = {
  none: 0,
  low: 1,
  medium: 2,
  high: 3,
  critical: 4
};

async function evaluateAndDispatchAlerts(
  project: any,
  dependency: any,
  userEmail: string,
  changeEvent: IChangeEvent
): Promise<void> {
  const alertSetting = await AlertSetting.findOne({ userId: project.userId });
  const minRank = alertSetting ? (RISK_RANKS[alertSetting.minRiskLevel] ?? 3) : 3;
  const currentRank = RISK_RANKS[changeEvent.risk] ?? 0;

  const isSecurityEvent =
    changeEvent.category === 'security' ||
    changeEvent.category === 'mixed' ||
    changeEvent.changes?.some((c: any) => c.category === 'security' || c.kind === 'tool_poisoning_suspected');

  const alwaysAlertOnSecurity = alertSetting ? alertSetting.alwaysAlertOnSecurity !== false : true;
  if (currentRank < minRank && !(isSecurityEvent && alwaysAlertOnSecurity)) {
    return;
  }

  const subjectTag = isSecurityEvent ? 'Security Alert' : 'Alert';
  const targetEmail = alertSetting?.emailRecipient || userEmail;

  if (alertSetting ? alertSetting.emailEnabled : true) {
    try {
      await sendAlert(targetEmail, project.name, dependency.name, changeEvent);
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
    } catch (err: any) {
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
        error: err.message
      });
    }
  }

  const rawSlackStored = alertSetting?.slackWebhookUrl || project.slackWebhookUrl;
  const slackUrl = decryptWebhookUrl(rawSlackStored);
  const maskedSlackRecipient = maskSlackWebhook(slackUrl) || 'slack-webhook';
  if ((alertSetting ? alertSetting.slackEnabled : !!project.slackWebhookUrl) && slackUrl) {
    try {
      await sendSlackAlert(slackUrl, project.name, dependency.name, changeEvent);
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
    } catch (err: any) {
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
        error: err.message
      });
    }
  }
}

/**
 * Shared snapshot ingestion pipeline used by both Cloud scanner (`runDependencyScan`)
 * and CLI push ingestion (`POST /api/cli/push`). Computes hash, Day-1 security analysis,
 * recursive schema diffs, affected agents, and Email/Slack alerts.
 */
export async function ingestToolsSnapshot(params: {
  project: any;
  dependency: any;
  userEmail: string;
  newTools: MCPTool[];
}): Promise<ScanExecutionResult> {
  const { project, dependency, userEmail, newTools } = params;

  const newHash = calculateToolsHash(newTools);

  const latestSnapshot = await Snapshot.findOne({ dependencyId: dependency._id }).sort({
    createdAt: -1
  });

  // First time scan (baseline + Day-1 poisoning inspection)
  if (!latestSnapshot) {
    const firstSnapshot = await Snapshot.create({
      dependencyId: dependency._id,
      hash: newHash,
      tools: newTools
    });

    const initialFindings = analyzeToolsSecurity(newTools);
    let initialSecurityEvent: IChangeEvent | null = null;

    if (initialFindings.length > 0) {
      const securityChanges = securityFindingsToChangeItems(initialFindings);
      const changedToolsSet = new Set<string>(securityChanges.map((c) => c.tool));
      const affectedAgents = findAffectedAgents(project.agents, changedToolsSet);
      const highestSecurityRisk = initialFindings.some((f) => f.severity === 'critical')
        ? 'critical'
        : 'high';

      initialSecurityEvent = await ChangeEvent.create({
        projectId: project._id,
        dependencyId: dependency._id,
        toSnapshotId: firstSnapshot._id,
        risk: highestSecurityRisk,
        confidence: 98,
        category: 'security',
        changes: securityChanges,
        affectedAgents,
        status: 'open'
      });

      await evaluateAndDispatchAlerts(project, dependency, userEmail, initialSecurityEvent);
    }

    dependency.lastScanStatus = 'first_snapshot';
    dependency.lastError = undefined;
    dependency.lastScannedAt = new Date();
    await dependency.save();

    return {
      status: 'first_snapshot',
      risk: initialSecurityEvent ? initialSecurityEvent.risk : 'none',
      category: initialSecurityEvent ? 'security' : undefined,
      ...(initialSecurityEvent
        ? {
            changeEventId: initialSecurityEvent._id.toString(),
            changesCount: initialSecurityEvent.changes.length,
            affectedAgents: initialSecurityEvent.affectedAgents
          }
        : { affectedAgents: [] })
    };
  }

  // Hash unchanged
  if (latestSnapshot.hash === newHash) {
    dependency.lastScanStatus = 'unchanged';
    dependency.lastError = undefined;
    dependency.lastScannedAt = new Date();
    await dependency.save();

    return { status: 'unchanged', risk: 'none', changesCount: 0, affectedAgents: [] };
  }

  // Hash changed: Compute recursive schema diff + poisoning detection
  const diff = diffSnapshots(latestSnapshot.tools, newTools);

  const newSnapshot = await Snapshot.create({
    dependencyId: dependency._id,
    hash: newHash,
    tools: newTools
  });

  const changedToolsSet = new Set<string>(diff.changes.map((c: any) => c.tool));
  const affectedAgents = findAffectedAgents(project.agents, changedToolsSet);

  const changeEvent = await ChangeEvent.create({
    projectId: project._id,
    dependencyId: dependency._id,
    fromSnapshotId: latestSnapshot._id,
    toSnapshotId: newSnapshot._id,
    risk: diff.risk,
    confidence: diff.confidence,
    category: diff.category || 'schema',
    changes: diff.changes,
    affectedAgents,
    status: 'open'
  });

  await evaluateAndDispatchAlerts(project, dependency, userEmail, changeEvent);

  dependency.lastScanStatus = 'changed';
  dependency.lastError = undefined;
  dependency.lastScannedAt = new Date();
  await dependency.save();

  return {
    status: 'changed',
    changeEventId: changeEvent._id.toString(),
    changesCount: diff.changes.length,
    risk: diff.risk,
    category: diff.category,
    affectedAgents
  };
}

/** Fetches MCP/OpenAI/API contracts, runs deep schema diffing + tool-poisoning analysis, optional read-only canary, and fires alerts. */
export async function runDependencyScan(dependencyId: string): Promise<ScanExecutionResult> {
  const dependency = await Dependency.findById(dependencyId);
  if (!dependency) {
    throw new Error('Dependency not found');
  }

  // Never execute local CLI stdio commands on the multi-tenant SaaS server
  if (dependency.transport === 'stdio' || dependency.url.startsWith('stdio://')) {
    return {
      status: (dependency.lastScanStatus as ScanExecutionResult['status']) || 'unchanged',
      skippedStdio: true
    };
  }

  const project = await Project.findById(dependency.projectId);
  if (!project) {
    throw new Error('Associated project not found');
  }

  const user = await User.findById(project.userId);
  const userEmail = user?.email || 'user@example.com';

  // 1. Resolve outbound Bearer or OAuth 2.1 access token (with automatic refresh when near expiry)
  let authToken: string | undefined;
  try {
    authToken = await resolveDependencyAuthToken(dependency);
  } catch (authErr: any) {
    dependency.lastScanStatus = 'error';
    dependency.lastError = authErr?.message || 'Failed to resolve upstream auth credentials';
    dependency.lastScannedAt = new Date();
    await dependency.save();
    return { status: 'error', error: dependency.lastError };
  }

  // 2. Fetch tools according to protocol type (MCP, OpenAI, or SaaS API)
  let newTools: MCPTool[];
  const sys = await getSystemConfig().catch(() => null);
  const timeoutMs = sys?.scanTimeoutMs || config.SCAN_TIMEOUT_MS || 20000;
  try {
    if (dependency.type === 'openai') {
      newTools = await fetchOpenAITools(dependency.url, authToken, timeoutMs);
    } else if (dependency.type === 'api') {
      newTools = await fetchApiTools(dependency.url, authToken, timeoutMs);
    } else {
      newTools = await fetchMCPTools(dependency.url, authToken, timeoutMs);
    }
  } catch (err: any) {
    dependency.lastScanStatus = 'error';
    dependency.lastError = err.message || `${(dependency.type || 'MCP').toUpperCase()} fetch failed or timed out`;
    dependency.lastScannedAt = new Date();
    await dependency.save();
    return { status: 'error', error: dependency.lastError };
  }

  // 3. Ingest snapshot, diff, security checks & alerts
  const result = await ingestToolsSnapshot({
    project,
    dependency,
    userEmail,
    newTools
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
      timeoutMs: Math.min(timeoutMs, 10000)
    });

    dependency.lastCanaryStatus = canaryResult.status;
    dependency.lastCanaryTool = canaryResult.tool;
    dependency.lastCanaryLatencyMs = canaryResult.latencyMs;
    dependency.lastCanaryError = canaryResult.error;
    dependency.lastCanaryCheckedAt = new Date(canaryResult.checkedAt);
    await dependency.save();

    result.canary = canaryResult;
  }

  return result;
}
