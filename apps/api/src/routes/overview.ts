import { Router, type Request, type Response } from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  buildAccessibleProjectFilter,
  safeErrorMessage,
  verifyProjectOwnership
} from '../lib/security.js';
import { Project } from '../models/Project.js';
import { Dependency } from '../models/Dependency.js';
import { ChangeEvent } from '../models/ChangeEvent.js';

const overviewRouter = Router();

overviewRouter.use(requireAuth);

/** Returns dashboard overview metrics: KPI counters, recent unresolved changes, and at-risk agents */
overviewRouter.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const { projectId } = req.query;

    let cleanProjectId: string | undefined;
    if (projectId !== undefined) {
      if (typeof projectId !== 'string') {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const trimmed = projectId.trim();
      if (trimmed && trimmed !== 'all') {
        const access = await verifyProjectOwnership(trimmed, userId, 'viewer');
        if (!access.ok) {
          res.status(access.status).json({ error: access.error });
          return;
        }
        cleanProjectId = access.project._id.toString();
      }
    }

    // Fetch user-owned + team-shared projects
    const allUserProjects = await Project.find(buildAccessibleProjectFilter(userId))
      .select('_id name agents')
      .lean();
    const allProjectIds = allUserProjects.map((p) => p._id);

    // If specific validated project requested, filter, else all user's projects
    const targetProjectIds = cleanProjectId
      ? allProjectIds.filter((id) => id.toString() === cleanProjectId)
      : allProjectIds;

    const [dependencies, openChangesCount, criticalCount, securityRisksCount, needsAttention] = await Promise.all([
      Dependency.find({ projectId: { $in: targetProjectIds } }).select('_id name url lastScanStatus lastScannedAt').lean(),
      ChangeEvent.countDocuments({
        projectId: { $in: targetProjectIds },
        status: { $in: ['open', 'acknowledged'] }
      }),
      ChangeEvent.countDocuments({
        projectId: { $in: targetProjectIds },
        status: { $in: ['open', 'acknowledged'] },
        risk: 'critical'
      }),
      ChangeEvent.countDocuments({
        projectId: { $in: targetProjectIds },
        status: { $in: ['open', 'acknowledged'] },
        category: { $in: ['security', 'mixed'] }
      }),
      ChangeEvent.find({
        projectId: { $in: targetProjectIds },
        status: { $in: ['open', 'acknowledged'] }
      })
        .sort({ createdAt: -1 })
        .limit(5)
        .populate('projectId', 'name')
        .populate('dependencyId', 'name url')
        .lean()
    ]);

    // Compute last scanned timestamp across monitored dependencies
    const validScanDates = dependencies
      .map((d) => d.lastScannedAt)
      .filter((d): d is Date => Boolean(d))
      .map((d) => new Date(d).getTime());

    const lastScanAt = validScanDates.length > 0 ? new Date(Math.max(...validScanDates)) : null;

    // Calculate server health breakdown
    const healthyServers = dependencies.filter((d) => d.lastScanStatus !== 'error').length;
    const failingServers = dependencies.filter((d) => d.lastScanStatus === 'error').length;

    // Calculate at-risk agents from open changes
    const agentMap: Record<
      string,
      {
        name: string;
        projectName: string;
        changesCount: number;
        criticalCount: number;
        tools: string[];
      }
    > = {};

    // Initialize all agents from projects
    for (const proj of allUserProjects) {
      if (cleanProjectId && proj._id.toString() !== cleanProjectId) continue;
      for (const agent of proj.agents || []) {
        agentMap[agent.name] = {
          name: agent.name,
          projectName: proj.name,
          changesCount: 0,
          criticalCount: 0,
          tools: agent.tools
        };
      }
    }

    // Accumulate affected changes for agents
    const openChangesForAgents = await ChangeEvent.find({
      projectId: { $in: targetProjectIds },
      status: { $in: ['open', 'acknowledged'] }
    })
      .select('affectedAgents risk')
      .lean();

    for (const change of openChangesForAgents) {
      for (const agentName of change.affectedAgents || []) {
        if (!agentMap[agentName]) {
          agentMap[agentName] = {
            name: agentName,
            projectName: 'System',
            changesCount: 0,
            criticalCount: 0,
            tools: []
          };
        }
        agentMap[agentName].changesCount += 1;
        if (change.risk === 'critical') {
          agentMap[agentName].criticalCount += 1;
        }
      }
    }

    const atRiskAgents = Object.values(agentMap)
      .sort((a, b) => b.criticalCount - a.criticalCount || b.changesCount - a.changesCount)
      .slice(0, 6);

    res.status(200).json({
      openRisks: openChangesCount,
      critical: criticalCount,
      securityRisks: securityRisksCount,
      serversMonitored: dependencies.length,
      healthyServers,
      failingServers,
      lastScanAt,
      projectsCount: allUserProjects.length,
      needsAttention,
      atRiskAgents
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch overview metrics') });
  }
});

export default overviewRouter;
