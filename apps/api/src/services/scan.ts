import { calculateToolsHash, diffSnapshots, fetchMCPTools, fetchOpenAITools, fetchApiTools } from '@unbrekt/core';
import { Dependency } from '../models/Dependency.js';
import { Project, type IAgentMapping } from '../models/Project.js';
import { Snapshot } from '../models/Snapshot.js';
import { ChangeEvent } from '../models/ChangeEvent.js';
import { User } from '../models/User.js';
import { AlertSetting } from '../models/AlertSetting.js';
import { AlertLog } from '../models/AlertLog.js';
import { decryptToken } from '../lib/crypto.js';
import { sendAlert, sendSlackAlert } from './notify.js';
import { config } from '../config.js';

export interface ScanExecutionResult {
  status: 'first_snapshot' | 'unchanged' | 'changed' | 'error';
  changeEventId?: string;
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

/** Fetches MCP tools, checks for schema drift against snapshots, and fires alerts on breaking changes. */
export async function runDependencyScan(dependencyId: string): Promise<ScanExecutionResult> {
  const dependency = await Dependency.findById(dependencyId);
  if (!dependency) {
    throw new Error('Dependency not found');
  }

  const project = await Project.findById(dependency.projectId);
  if (!project) {
    throw new Error('Associated project not found');
  }

  const user = await User.findById(project.userId);
  const userEmail = user?.email || 'user@example.com';

  // 1. Decrypt token if present
  let authToken: string | undefined;
  if (dependency.encryptedAuthToken) {
    try {
      authToken = decryptToken(dependency.encryptedAuthToken);
    } catch (err: any) {
      dependency.lastScanStatus = 'error';
      dependency.lastError = 'Failed to decrypt auth token';
      await dependency.save();
      return { status: 'error', error: dependency.lastError };
    }
  }

  // 2. Fetch tools according to protocol type (MCP, OpenAI, or SaaS API)
  let newTools;
  const timeoutMs = config.SCAN_TIMEOUT_MS || 20000;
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
    await dependency.save();
    return { status: 'error', error: dependency.lastError };
  }

  // 3. Calculate SHA-256 hash of tools
  const newHash = calculateToolsHash(newTools);

  // 4. Find most recent baseline snapshot
  const latestSnapshot = await Snapshot.findOne({ dependencyId: dependency._id }).sort({
    createdAt: -1
  });

  // First time scan (baseline)
  if (!latestSnapshot) {
    await Snapshot.create({
      dependencyId: dependency._id,
      hash: newHash,
      tools: newTools
    });

    dependency.lastScanStatus = 'first_snapshot';
    dependency.lastError = undefined;
    dependency.lastScannedAt = new Date();
    await dependency.save();

    return { status: 'first_snapshot' };
  }

  // Hash unchanged
  if (latestSnapshot.hash === newHash) {
    dependency.lastScanStatus = 'unchanged';
    dependency.lastError = undefined;
    dependency.lastScannedAt = new Date();
    await dependency.save();

    return { status: 'unchanged' };
  }

  // Hash changed: Compute diff
  const diff = diffSnapshots(latestSnapshot.tools, newTools);

  // Save new snapshot
  const newSnapshot = await Snapshot.create({
    dependencyId: dependency._id,
    hash: newHash,
    tools: newTools
  });

  const changedToolsSet = new Set<string>(diff.changes.map((c: any) => c.tool));
  const affectedAgents = findAffectedAgents(project.agents, changedToolsSet);

  // Save ChangeEvent with from/to snapshots for side-by-side diff
  const changeEvent = await ChangeEvent.create({
    projectId: project._id,
    dependencyId: dependency._id,
    fromSnapshotId: latestSnapshot._id,
    toSnapshotId: newSnapshot._id,
    risk: diff.risk,
    confidence: diff.confidence,
    changes: diff.changes,
    affectedAgents,
    status: 'open'
  });

  // Evaluate user alert preferences
  const alertSetting = await AlertSetting.findOne({ userId: project.userId });
  const riskRanks: Record<string, number> = { low: 1, medium: 2, high: 3, critical: 4, none: 0 };
  const minRank = alertSetting ? (riskRanks[alertSetting.minRiskLevel] ?? 3) : 3;
  const currentRank = riskRanks[diff.risk] ?? 0;

  if (currentRank >= minRank) {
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
          subject: `[Unbrekt Alert - ${changeEvent.risk.toUpperCase()}] ${dependency.name}`,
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
          subject: `[Unbrekt Alert - ${changeEvent.risk.toUpperCase()}] ${dependency.name}`,
          risk: changeEvent.risk,
          status: 'failed',
          error: err.message
        });
      }
    }

    const slackUrl = alertSetting?.slackWebhookUrl || project.slackWebhookUrl;
    if ((alertSetting ? alertSetting.slackEnabled : !!project.slackWebhookUrl) && slackUrl) {
      try {
        await sendSlackAlert(slackUrl, project.name, dependency.name, changeEvent);
        await AlertLog.create({
          userId: project.userId,
          projectId: project._id,
          projectName: project.name,
          dependencyName: dependency.name,
          channel: 'slack',
          recipient: slackUrl,
          subject: `[Unbrekt Alert] ${dependency.name}`,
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
          recipient: slackUrl,
          subject: `[Unbrekt Alert] ${dependency.name}`,
          risk: changeEvent.risk,
          status: 'failed',
          error: err.message
        });
      }
    }
  }

  dependency.lastScanStatus = 'changed';
  dependency.lastError = undefined;
  dependency.lastScannedAt = new Date();
  await dependency.save();

  return {
    status: 'changed',
    changeEventId: changeEvent._id.toString()
  };
}
