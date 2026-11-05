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
  Layers,
  ArrowRight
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

  const [hoveredNode, setHoveredNode] = useState<{
    id: string;
    type: 'server' | 'tool' | 'agent' | 'workflow';
  } | null>(null);

  const activeNode = hoveredNode || (selectedNode ? { id: selectedNode.id, type: selectedNode.type } : null);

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

  // Check if a node is actively highlighted or part of the hovered/selected connection path
  const isNodeActive = (type: 'server' | 'tool' | 'agent' | 'workflow', id: string) => {
    if (!activeNode) return false;
    if (activeNode.type === type && activeNode.id === id) return true;

    if (activeNode.type === 'agent') {
      const ag = agents.find((a) => a.id === activeNode.id);
      if (type === 'tool') return ag?.tools.includes(id) ?? false;
      if (type === 'server') {
        const agTools = ag?.tools || [];
        return tools.some(
          (t) => agTools.includes(t.id) && (t.server === id || servers.some((s) => s._id === id && s.name === t.server))
        );
      }
      if (type === 'workflow') return workflows.some((w) => w.id === id && w.agent === activeNode.id);
    }

    if (activeNode.type === 'tool') {
      const t = tools.find((item) => item.id === activeNode.id);
      if (type === 'server') return t?.server === id || servers.some((s) => s.name === t?.server && s._id === id);
      if (type === 'agent') {
        const ag = agents.find((a) => a.id === id);
        return ag?.tools.includes(activeNode.id) ?? false;
      }
      if (type === 'workflow') {
        return workflows.some((w) => {
          const ag = agents.find((a) => a.id === w.agent);
          return ag?.tools.includes(activeNode.id);
        });
      }
    }

    if (activeNode.type === 'server') {
      const s = servers.find((item) => item._id === activeNode.id || item.name === activeNode.id);
      const sName = s?.name || activeNode.id;
      if (type === 'tool') {
        const t = tools.find((item) => item.id === id);
        return t?.server === sName;
      }
      if (type === 'agent') {
        const ag = agents.find((a) => a.id === id);
        return ag?.tools.some((tName) => tools.some((t) => t.id === tName && t.server === sName)) ?? false;
      }
      if (type === 'workflow') {
        return workflows.some((w) => {
          const ag = agents.find((a) => a.id === w.agent);
          return ag?.tools.some((tName) => tools.some((t) => t.id === tName && t.server === sName)) ?? false;
        });
      }
    }

    if (activeNode.type === 'workflow') {
      const w = workflows.find((item) => item.id === activeNode.id);
      if (type === 'agent') return w?.agent === id;
      if (type === 'tool') {
        const ag = agents.find((a) => a.id === w?.agent);
        return ag?.tools.includes(id) ?? false;
      }
      if (type === 'server') {
        const ag = agents.find((a) => a.id === w?.agent);
        const agTools = ag?.tools || [];
        return tools.some(
          (t) => agTools.includes(t.id) && (t.server === id || servers.some((s) => s._id === id && s.name === t.server))
        );
      }
    }

    return false;
  };

  // Node socket handle component (n8n/ReactFlow style connector dot)
  const SocketHandle = ({ position, active = false }: { position: 'left' | 'right'; active?: boolean }) => (
    <div
      className={`absolute ${position === 'left' ? '-left-1.5' : '-right-1.5'} top-1/2 -translate-y-1/2 w-3 h-3 rounded-full border-2 flex items-center justify-center transition-all z-10 ${
        active
          ? 'border-[#0D0D0C] bg-[#C8F031] scale-125 shadow-xs'
          : 'border-[#DCD8CB] bg-white group-hover:border-[#0D0D0C]'
      }`}
    >
      <div className={`w-1 h-1 rounded-full ${active ? 'bg-[#0D0D0C]' : 'bg-[#9A978B]'}`} />
    </div>
  );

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

      {/* Main Interactive Graph Canvas with Native n8n Dotted Flow Aesthetic */}
      <div
        className="p-4 sm:p-5 lg:p-5 xl:p-6 rounded-2xl border border-[#DCD8CB] bg-white shadow-sm relative overflow-hidden"
        style={{
          backgroundImage: 'radial-gradient(#DCD8CB 1px, transparent 1px)',
          backgroundSize: '16px 16px'
        }}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#DCD8CB] mb-6 gap-3 relative z-10 bg-white/80 backdrop-blur-xs p-2 rounded-xl">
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
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 xl:gap-5 w-full relative z-10">
          {/* Column 1: Upstream Providers */}
          <div className="space-y-3">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#6B675C] font-semibold flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5" />
                <span>1. Upstream Protocol</span>
              </div>
              <ArrowRight className="w-3 h-3 text-[#9A978B] hidden lg:block" />
            </div>
            {servers.map((s) => {
              const active = isNodeActive('server', s._id) || isNodeActive('server', s.name);
              const dimmed = activeNode !== null && !active;

              return (
                <motion.div
                  key={s._id}
                  whileHover={{ scale: 1.02 }}
                  onMouseEnter={() => setHoveredNode({ id: s._id, type: 'server' })}
                  onMouseLeave={() => setHoveredNode(null)}
                  onClick={() =>
                    setSelectedNode({
                      id: s._id,
                      type: 'server',
                      title: s.name,
                      detail: `Type: ${s.type?.toUpperCase() || 'MCP'} · Endpoint: ${s.url}`,
                      status: 'drift'
                    })
                  }
                  className={`relative group p-3 rounded-xl border cursor-pointer transition-all shadow-2xs ${
                    active
                      ? 'border-[#0D0D0C] bg-white ring-2 ring-[#0D0D0C] shadow-md z-20'
                      : dimmed
                      ? 'opacity-35 grayscale-[25%] border-[#DCD8CB] bg-[#FAF9F5]'
                      : 'border-[#DCD8CB] bg-[#FAF9F5] hover:border-[#0D0D0C]'
                  }`}
                >
                  <SocketHandle position="right" active={active} />
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-[#0D0D0C] truncate" title={s.name}>{s.name}</span>
                    <span className="text-[9px] px-1.5 py-0.5 rounded font-mono font-bold bg-[#ECE9DF] text-[#6B675C] uppercase">
                      {s.type || 'mcp'}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#6B675C] truncate font-mono mt-1" title={s.url}>{s.url}</div>
                </motion.div>
              );
            })}
          </div>

          {/* Column 2: Specific Tools */}
          <div className="space-y-3">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#6B675C] font-semibold flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5" />
                <span>2. Tool Schemas</span>
              </div>
              <ArrowRight className="w-3 h-3 text-[#9A978B] hidden lg:block" />
            </div>
            {tools.map((t) => {
              const active = isNodeActive('tool', t.id);
              const dimmed = activeNode !== null && !active;

              return (
                <motion.div
                  key={t.id}
                  whileHover={{ scale: 1.02 }}
                  onMouseEnter={() => setHoveredNode({ id: t.id, type: 'tool' })}
                  onMouseLeave={() => setHoveredNode(null)}
                  onClick={() =>
                    setSelectedNode({
                      id: t.id,
                      type: 'tool',
                      title: t.name,
                      detail: `Server: ${t.server} · Parameters: Updated upstream JSON schema`,
                      status: t.hasDrift ? 'drift' : 'healthy'
                    })
                  }
                  className={`relative group p-3 rounded-xl border cursor-pointer transition-all shadow-2xs ${
                    active
                      ? 'border-[#0D0D0C] bg-white ring-2 ring-[#0D0D0C] shadow-md z-20'
                      : dimmed
                      ? 'opacity-35 grayscale-[25%] border-[#DCD8CB] bg-white'
                      : t.hasDrift
                      ? 'border-[#D8341B]/40 bg-[#FDE7E2]/50 hover:border-[#D8341B]'
                      : 'border-[#DCD8CB] bg-white hover:border-[#0D0D0C]'
                  }`}
                >
                  <SocketHandle position="left" active={active} />
                  <SocketHandle position="right" active={active} />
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
              );
            })}
          </div>

          {/* Column 3: AI Agents */}
          <div className="space-y-3">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#6B675C] font-semibold flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Bot className="w-3.5 h-3.5" />
                <span>3. Mapped AI Agents</span>
              </div>
              <ArrowRight className="w-3 h-3 text-[#9A978B] hidden lg:block" />
            </div>
            {agents.map((a) => {
              const active = isNodeActive('agent', a.id);
              const dimmed = activeNode !== null && !active;

              return (
                <motion.div
                  key={a.id}
                  whileHover={{ scale: 1.02 }}
                  onMouseEnter={() => setHoveredNode({ id: a.id, type: 'agent' })}
                  onMouseLeave={() => setHoveredNode(null)}
                  onClick={() =>
                    setSelectedNode({
                      id: a.id,
                      type: 'agent',
                      title: a.name,
                      detail: `Calls tools: ${a.tools.join(', ')}`,
                      status: a.impacted ? 'drift' : 'healthy'
                    })
                  }
                  className={`relative group p-3 rounded-xl border cursor-pointer transition-all shadow-2xs ${
                    active
                      ? 'border-[#0D0D0C] bg-white ring-2 ring-[#0D0D0C] shadow-md z-20'
                      : dimmed
                      ? 'opacity-35 grayscale-[25%] border-[#DCD8CB] bg-white'
                      : a.impacted
                      ? 'border-[#D8341B]/40 bg-[#FDE7E2]/50 hover:border-[#D8341B]'
                      : 'border-[#DCD8CB] bg-white hover:border-[#0D0D0C]'
                  }`}
                >
                  <SocketHandle position="left" active={active} />
                  <SocketHandle position="right" active={active} />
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
              );
            })}
          </div>

          {/* Column 4: Production Workflows */}
          <div className="space-y-3">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#6B675C] font-semibold flex items-center gap-1.5">
              <Workflow className="w-3.5 h-3.5" />
              <span>4. Target Workflows</span>
            </div>
            {workflows.map((w) => {
              const active = isNodeActive('workflow', w.id);
              const dimmed = activeNode !== null && !active;

              return (
                <motion.div
                  key={w.id}
                  whileHover={{ scale: 1.02 }}
                  onMouseEnter={() => setHoveredNode({ id: w.id, type: 'workflow' })}
                  onMouseLeave={() => setHoveredNode(null)}
                  onClick={() =>
                    setSelectedNode({
                      id: w.id,
                      type: 'workflow',
                      title: w.name,
                      detail: `Owner Agent: ${w.agent} · Blast Radius: ${w.risk.toUpperCase()}`,
                      status: w.risk === 'critical' ? 'drift' : 'healthy'
                    })
                  }
                  className={`relative group p-3 rounded-xl border cursor-pointer transition-all shadow-2xs ${
                    active
                      ? 'border-[#0D0D0C] bg-white ring-2 ring-[#0D0D0C] shadow-md z-20'
                      : dimmed
                      ? 'opacity-35 grayscale-[25%] border-[#DCD8CB] bg-white'
                      : w.risk === 'critical'
                      ? 'border-[#D8341B]/40 bg-[#FDE7E2]/50 hover:border-[#D8341B]'
                      : 'border-[#DCD8CB] bg-white hover:border-[#0D0D0C]'
                  }`}
                >
                  <SocketHandle position="left" active={active} />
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
              );
            })}
          </div>
        </div>
      </div>

      {/* Live Pipeline Connection Flow Ribbon */}
      {activeNode && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="p-3.5 rounded-xl bg-white border border-[#DCD8CB] shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs font-mono"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#9A978B]">
              Live Connection Path:
            </span>
            <span className="font-bold text-[#0D0D0C] px-2 py-0.5 rounded bg-[#F3F1EA] border border-[#DCD8CB]">
              {activeNode.type.toUpperCase()}: {activeNode.id}
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-[#1F5A3A]" />
            <span className="text-[#1F5A3A] font-semibold">
              {activeNode.type === 'agent'
                ? `${agents.find((a) => a.id === activeNode.id)?.tools.length || 0} Tools Connected · 1 Target Workflow Pipeline`
                : activeNode.type === 'tool'
                ? `Powers ${agents.filter((a) => a.tools.includes(activeNode.id)).length} AI Agent(s)`
                : activeNode.type === 'server'
                ? `Upstream Host for ${tools.filter((t) => t.server === activeNode.id || servers.some(s => s._id === activeNode.id && s.name === t.server)).length} Monitored Tools`
                : 'Execution Workflow Pipeline Connected'}
            </span>
          </div>

          <span className="text-[10px] text-[#9A978B] font-mono">
            Hover or click any node to trace connection wire
          </span>
        </motion.div>
      )}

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
