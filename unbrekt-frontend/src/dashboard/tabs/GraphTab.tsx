import { useState, useMemo } from 'react';
import { motion } from 'motion/react';
import { useApi } from '../hooks/useApi';
import { Spinner } from '../components/Spinner';
import { ErrorBox } from '../components/ErrorBox';
import { 
  Server, 
  Cpu, 
  Bot, 
  Workflow, 
  AlertTriangle, 
  CheckCircle2, 
  Layers
} from 'lucide-react';

interface DependencyItem {
  _id: string;
  name: string;
  url: string;
  type?: 'mcp' | 'openai' | 'api';
  lastScanStatus?: string;
}

interface ChangeItem {
  _id: string;
  dependencyId: { _id: string; name: string } | string;
  risk: 'critical' | 'high' | 'medium' | 'low';
  affectedAgents: string[];
  changes: { tool: string; severity: string; detail: string }[];
}

interface ProjectInfo {
  _id: string;
  name: string;
  agents?: Array<{ name: string; tools: string[] }>;
}

interface GraphTabProps {
  projectId: string;
}

export default function GraphTab({ projectId }: GraphTabProps) {
  const { data: project, loading: loadingProj } = useApi<ProjectInfo>(
    `/projects/${projectId}`
  );
  const { data: dependencies, loading: loadingDeps, error: errorDeps } = useApi<DependencyItem[]>(
    `/projects/${projectId}/dependencies`
  );
  const { data: changes, loading: loadingChanges } = useApi<ChangeItem[]>(
    `/projects/${projectId}/changes`
  );

  const [selectedNode, setSelectedNode] = useState<{
    id: string;
    type: 'server' | 'tool' | 'agent' | 'workflow';
    title: string;
    detail: string;
    status: 'healthy' | 'drift';
  } | null>(null);

  const { servers, tools, agents, workflows, impactedAgentsCount } = useMemo(() => {
    const driftToolNames = new Set<string>();
    const toolServerMap = new Map<string, string>();

    changes?.forEach((c) => {
      const serverName =
        typeof c.dependencyId === 'object' ? c.dependencyId.name : 'Monitored Server';
      c.changes.forEach((ch) => {
        driftToolNames.add(ch.tool);
        toolServerMap.set(ch.tool, serverName);
      });
    });

    const serversList = dependencies || [];
    const defaultServerName = serversList[0]?.name || 'Registered MCP Server';

    // Collect real tools from mapped project agents and detected change events
    const allToolNames = new Set<string>();
    (project?.agents || []).forEach((ag) => {
      ag.tools.forEach((t) => allToolNames.add(t));
    });
    driftToolNames.forEach((t) => allToolNames.add(t));

    const toolsList = Array.from(allToolNames).map((toolName) => ({
      id: toolName,
      name: toolName,
      server: toolServerMap.get(toolName) || defaultServerName,
      hasDrift: driftToolNames.has(toolName)
    }));

    const agentsList = (project?.agents || []).map((ag) => {
      const impacted = ag.tools.some((t) => driftToolNames.has(t));
      return {
        id: ag.name,
        name: ag.name,
        tools: ag.tools,
        impacted
      };
    });

    const workflowsList = agentsList.map((ag) => ({
      id: `wf-${ag.id}`,
      name: `${ag.name} Pipeline`,
      agent: ag.name,
      risk: ag.impacted ? 'critical' : 'low'
    }));

    const impactedCount = agentsList.filter((a) => a.impacted).length;

    return {
      servers: serversList,
      tools: toolsList,
      agents: agentsList,
      workflows: workflowsList,
      driftToolNames,
      impactedAgentsCount: impactedCount
    };
  }, [project, dependencies, changes]);

  if (loadingProj || loadingDeps || loadingChanges) {
    return <Spinner label="Generating dependency topology..." />;
  }

  if (errorDeps) {
    return <ErrorBox message={errorDeps} />;
  }

  return (
    <div className="space-y-6">
      {/* Top Banner / Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-3.5 sm:p-4 rounded-xl border border-[#DCD8CB] bg-white shadow-xs">
          <div className="text-[10px] sm:text-xs font-mono text-[#6B675C] uppercase tracking-wider truncate">Upstream Services</div>
          <div className="text-xl sm:text-2xl font-bold font-mono text-[#0D0D0C] mt-1">{servers.length}</div>
        </div>
        <div className="p-3.5 sm:p-4 rounded-xl border border-[#DCD8CB] bg-white shadow-xs">
          <div className="text-[10px] sm:text-xs font-mono text-[#6B675C] uppercase tracking-wider truncate">Monitored Tools</div>
          <div className="text-xl sm:text-2xl font-bold font-mono text-[#0D0D0C] mt-1">{tools.length}</div>
        </div>
        <div className="p-3.5 sm:p-4 rounded-xl border border-[#DCD8CB] bg-white shadow-xs">
          <div className="text-[10px] sm:text-xs font-mono text-[#6B675C] uppercase tracking-wider truncate">Mapped Agents</div>
          <div className="text-xl sm:text-2xl font-bold font-mono text-[#0D0D0C] mt-1">{agents.length}</div>
        </div>
        <div className="p-3.5 sm:p-4 rounded-xl border border-[#DCD8CB] bg-[#FDE7E2]/40 shadow-xs">
          <div className="text-[10px] sm:text-xs font-mono text-[#D8341B] uppercase tracking-wider font-semibold truncate" title="Active Drift Impact">Active Drift</div>
          <div className="text-xl sm:text-2xl font-bold font-mono text-[#D8341B] mt-1 truncate">{impactedAgentsCount} Agents</div>
        </div>
      </div>

      {/* Main Interactive Graph Canvas */}
      <div className="p-4 sm:p-5 lg:p-5 xl:p-6 rounded-2xl border border-[#DCD8CB] bg-white shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#DCD8CB] mb-6 gap-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#1F5A3A]" />
            <h3 className="font-extrabold text-sm uppercase tracking-tight text-[#0D0D0C] font-sans">
              End-to-End Blast Radius Topology
            </h3>
          </div>
          <div className="flex items-center gap-4 text-xs font-mono text-[#6B675C]">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#2E7D4F]" /> Healthy Contract
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#D8341B] animate-pulse" /> Upstream Drift
            </span>
          </div>
        </div>

        {/* 4 Multi-Hop Columns Fluid Grid (Fits 100% on 1024px with zero horizontal scroll) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 xl:gap-5 w-full relative">
          {/* Column 1: Upstream Providers */}
          <div className="space-y-3">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#6B675C] font-semibold flex items-center gap-1.5">
              <Server className="w-3.5 h-3.5" />
              <span>1. Upstream Protocol</span>
            </div>
            {servers.map((s) => (
              <motion.div
                key={s._id}
                whileHover={{ scale: 1.02 }}
                onClick={() =>
                  setSelectedNode({
                    id: s._id,
                    type: 'server',
                    title: s.name,
                    detail: `Type: ${s.type?.toUpperCase() || 'MCP'} · Endpoint: ${s.url}`,
                    status: 'drift'
                  })
                }
                className="p-3 rounded-xl border border-[#DCD8CB] bg-[#FAF9F5] hover:border-[#0D0D0C] cursor-pointer transition-all shadow-2xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-[#0D0D0C] truncate" title={s.name}>{s.name}</span>
                  <span className="text-[9px] px-1.5 py-0.5 rounded font-mono font-bold bg-[#ECE9DF] text-[#6B675C] uppercase">
                    {s.type || 'mcp'}
                  </span>
                </div>
                <div className="text-[11px] text-[#6B675C] truncate font-mono mt-1" title={s.url}>{s.url}</div>
              </motion.div>
            ))}
          </div>

          {/* Column 2: Specific Tools */}
          <div className="space-y-3">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#6B675C] font-semibold flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5" />
              <span>2. Tool Schemas</span>
            </div>
            {tools.map((t) => (
              <motion.div
                key={t.id}
                whileHover={{ scale: 1.02 }}
                onClick={() =>
                  setSelectedNode({
                    id: t.id,
                    type: 'tool',
                    title: t.name,
                    detail: `Server: ${t.server} · Parameters: Updated upstream JSON schema`,
                    status: t.hasDrift ? 'drift' : 'healthy'
                  })
                }
                className={`p-3 rounded-xl border cursor-pointer transition-all shadow-2xs ${
                  t.hasDrift
                    ? 'border-[#D8341B]/40 bg-[#FDE7E2]/50 hover:border-[#D8341B]'
                    : 'border-[#DCD8CB] bg-white hover:border-[#0D0D0C]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-[#0D0D0C] truncate" title={t.name}>{t.name}</span>
                  {t.hasDrift ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-[#D8341B] shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#2E7D4F] shrink-0" />
                  )}
                </div>
                <div className="text-[11px] text-[#6B675C] font-mono mt-1 truncate">
                  {t.hasDrift ? 'Required param added' : 'Synced baseline'}
                </div>
              </motion.div>
            ))}
          </div>

          {/* Column 3: AI Agents */}
          <div className="space-y-3">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#6B675C] font-semibold flex items-center gap-1.5">
              <Bot className="w-3.5 h-3.5" />
              <span>3. Mapped AI Agents</span>
            </div>
            {agents.map((a) => (
              <motion.div
                key={a.id}
                whileHover={{ scale: 1.02 }}
                onClick={() =>
                  setSelectedNode({
                    id: a.id,
                    type: 'agent',
                    title: a.name,
                    detail: `Calls tools: ${a.tools.join(', ')}`,
                    status: a.impacted ? 'drift' : 'healthy'
                  })
                }
                className={`p-3 rounded-xl border cursor-pointer transition-all shadow-2xs ${
                  a.impacted
                    ? 'border-[#D8341B]/40 bg-[#FDE7E2]/50 hover:border-[#D8341B]'
                    : 'border-[#DCD8CB] bg-white hover:border-[#0D0D0C]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-sans text-xs font-bold text-[#0D0D0C] truncate" title={a.name}>{a.name}</span>
                  {a.impacted ? (
                    <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-[#D8341B] text-white">
                      Impacted
                    </span>
                  ) : (
                    <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-[#DDF2E8] text-[#1F5A3A]">
                      Intact
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-[#6B675C] font-mono mt-1 truncate">
                  {a.tools.length} tool dependencies
                </div>
              </motion.div>
            ))}
          </div>

          {/* Column 4: Production Workflows */}
          <div className="space-y-3">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#6B675C] font-semibold flex items-center gap-1.5">
              <Workflow className="w-3.5 h-3.5" />
              <span>4. Target Workflows</span>
            </div>
            {workflows.map((w) => (
              <motion.div
                key={w.id}
                whileHover={{ scale: 1.02 }}
                onClick={() =>
                  setSelectedNode({
                    id: w.id,
                    type: 'workflow',
                    title: w.name,
                    detail: `Owner Agent: ${w.agent} · Blast Radius: ${w.risk.toUpperCase()}`,
                    status: w.risk === 'critical' ? 'drift' : 'healthy'
                  })
                }
                className={`p-3 rounded-xl border cursor-pointer transition-all shadow-2xs ${
                  w.risk === 'critical'
                    ? 'border-[#D8341B]/40 bg-[#FDE7E2]/50 hover:border-[#D8341B]'
                    : 'border-[#DCD8CB] bg-white hover:border-[#0D0D0C]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-sans text-xs font-bold text-[#0D0D0C] truncate" title={w.name}>{w.name}</span>
                  <span className={`text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded ${
                    w.risk === 'critical' ? 'bg-[#D8341B] text-white' : 'bg-[#ECE9DF] text-[#6B675C]'
                  }`}>
                    {w.risk}
                  </span>
                </div>
                <div className="text-[11px] text-[#6B675C] font-mono mt-1 truncate">
                  {w.agent}
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </div>

      {/* Node Inspector Drawer */}
      {selectedNode && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="p-5 rounded-xl border border-[#DCD8CB] bg-white shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono uppercase font-bold text-[#6B675C]">
                {selectedNode.type} Node:
              </span>
              <span className="font-bold text-sm text-[#0D0D0C] font-sans">
                {selectedNode.title}
              </span>
              {selectedNode.status === 'drift' && (
                <span className="text-[10px] font-mono font-bold bg-[#D8341B] text-white px-2 py-0.5 rounded uppercase">
                  Drift Warning
                </span>
              )}
            </div>
            <p className="text-xs font-mono text-[#6B675C]">{selectedNode.detail}</p>
          </div>

          <button
            onClick={() => setSelectedNode(null)}
            className="px-3 py-1.5 rounded-md border border-[#DCD8CB] text-xs font-mono text-[#6B675C] hover:text-[#0D0D0C] hover:border-[#0D0D0C] cursor-pointer"
          >
            Close Inspector
          </button>
        </motion.div>
      )}
    </div>
  );
}
