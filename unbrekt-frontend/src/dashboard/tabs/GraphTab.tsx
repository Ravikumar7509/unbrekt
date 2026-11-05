import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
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
  ArrowRight,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Hand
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

interface SvgLine {
  id: string;
  fromType: 'server' | 'tool' | 'agent' | 'workflow';
  fromId: string;
  toType: 'server' | 'tool' | 'agent' | 'workflow';
  toId: string;
  hasDrift: boolean;
  d: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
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

  // Pan and Zoom Canvas State (n8n / Miro style drag canvas)
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 24, y: 24 });
  const [zoom, setZoom] = useState<number>(1);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    initialPanX: number;
    initialPanY: number;
    hasMoved: boolean;
  }>({ startX: 0, startY: 0, initialPanX: 0, initialPanY: 0, hasMoved: false });

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const [lines, setLines] = useState<SvgLine[]>([]);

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
  const isNodeActive = useCallback((type: 'server' | 'tool' | 'agent' | 'workflow', id: string) => {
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
  }, [activeNode, agents, tools, servers, workflows]);

  // Recalculate SVG smooth Bézier curves between node cards
  const calculateLines = useCallback(() => {
    if (!canvasRef.current) return;
    const containerRect = canvasRef.current.getBoundingClientRect();
    if (containerRect.width === 0 || containerRect.height === 0) return;

    const newLines: SvgLine[] = [];

    const getCardRightCenter = (id: string) => {
      const el = document.getElementById(id);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        x: (r.right - containerRect.left) / zoom,
        y: (r.top + r.height / 2 - containerRect.top) / zoom
      };
    };

    const getCardLeftCenter = (id: string) => {
      const el = document.getElementById(id);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        x: (r.left - containerRect.left) / zoom,
        y: (r.top + r.height / 2 - containerRect.top) / zoom
      };
    };

    // 1. Upstream Protocol -> Tools
    tools.forEach((tool) => {
      const s = servers.find((srv) => srv.name === tool.server || srv._id === tool.server) || servers[0];
      if (!s) return;
      const from = getCardRightCenter(`node-server-${s._id}`);
      const to = getCardLeftCenter(`node-tool-${tool.id}`);
      if (from && to) {
        const dx = Math.max(30, (to.x - from.x) * 0.45);
        newLines.push({
          id: `line-srv-${s._id}-tool-${tool.id}`,
          fromType: 'server',
          fromId: s._id,
          toType: 'tool',
          toId: tool.id,
          hasDrift: tool.hasDrift,
          d: `M ${from.x} ${from.y} C ${from.x + dx} ${from.y}, ${to.x - dx} ${to.y}, ${to.x} ${to.y}`,
          startX: from.x,
          startY: from.y,
          endX: to.x,
          endY: to.y
        });
      }
    });

    // 2. Tools -> Agents
    agents.forEach((agent) => {
      agent.tools.forEach((toolId) => {
        const from = getCardRightCenter(`node-tool-${toolId}`);
        const to = getCardLeftCenter(`node-agent-${agent.id}`);
        if (from && to) {
          const toolItem = tools.find((t) => t.id === toolId);
          const hasDrift = toolItem?.hasDrift || false;
          const dx = Math.max(30, (to.x - from.x) * 0.45);
          newLines.push({
            id: `line-tool-${toolId}-agent-${agent.id}`,
            fromType: 'tool',
            fromId: toolId,
            toType: 'agent',
            toId: agent.id,
            hasDrift,
            d: `M ${from.x} ${from.y} C ${from.x + dx} ${from.y}, ${to.x - dx} ${to.y}, ${to.x} ${to.y}`,
            startX: from.x,
            startY: from.y,
            endX: to.x,
            endY: to.y
          });
        }
      });
    });

    // 3. Agents -> Workflows
    workflows.forEach((wf) => {
      const from = getCardRightCenter(`node-agent-${wf.agent}`);
      const to = getCardLeftCenter(`node-workflow-${wf.id}`);
      if (from && to) {
        const ag = agents.find((a) => a.id === wf.agent);
        const hasDrift = ag?.impacted || false;
        const dx = Math.max(30, (to.x - from.x) * 0.45);
        newLines.push({
          id: `line-agent-${wf.agent}-wf-${wf.id}`,
          fromType: 'agent',
          fromId: wf.agent,
          toType: 'workflow',
          toId: wf.id,
          hasDrift,
          d: `M ${from.x} ${from.y} C ${from.x + dx} ${from.y}, ${to.x - dx} ${to.y}, ${to.x} ${to.y}`,
          startX: from.x,
          startY: from.y,
          endX: to.x,
          endY: to.y
        });
      }
    });

    setLines(newLines);
  }, [servers, tools, agents, workflows, zoom]);

  // Update SVG lines whenever nodes or window size updates
  useEffect(() => {
    const timer = setTimeout(() => {
      calculateLines();
    }, 60);

    window.addEventListener('resize', calculateLines);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', calculateLines);
    };
  }, [calculateLines]);

  // Mouse Pan Handlers
  const handleMouseDown = (e: React.MouseEvent) => {
    // Only drag on primary (left) mouse click
    if (e.button !== 0) return;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initialPanX: pan.x,
      initialPanY: pan.y,
      hasMoved: false
    };
    setIsDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragRef.current.hasMoved = true;
    }
    setPan({
      x: dragRef.current.initialPanX + dx,
      y: dragRef.current.initialPanY + dy
    });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  // Touch Pan Handlers (Mobile & Tablet)
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    dragRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      initialPanX: pan.x,
      initialPanY: pan.y,
      hasMoved: false
    };
    setIsDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isDragging || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - dragRef.current.startX;
    const dy = touch.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragRef.current.hasMoved = true;
    }
    setPan({
      x: dragRef.current.initialPanX + dx,
      y: dragRef.current.initialPanY + dy
    });
  };

  const handleTouchEnd = () => {
    setIsDragging(false);
  };

  // Zoom Controls
  const handleZoomIn = () => {
    setZoom((z) => Math.min(1.3, Number((z + 0.1).toFixed(1))));
  };

  const handleZoomOut = () => {
    setZoom((z) => Math.max(0.6, Number((z - 0.1).toFixed(1))));
  };

  const handleResetView = () => {
    setPan({ x: 24, y: 24 });
    setZoom(1);
  };

  const isLineActive = (line: SvgLine) => {
    if (!activeNode) return false;
    if (
      (line.fromType === activeNode.type && line.fromId === activeNode.id) ||
      (line.toType === activeNode.type && line.toId === activeNode.id)
    ) {
      return true;
    }
    return isNodeActive(line.fromType, line.fromId) && isNodeActive(line.toType, line.toId);
  };

  if (loadingProj || loadingDeps || loadingChanges) {
    return <Spinner label="Generating dependency topology..." />;
  }

  if (errorDeps) {
    return <ErrorBox message={errorDeps} />;
  }

  return (
    <div className="space-y-5">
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

      {/* Main Interactive Pan & Drag Canvas (n8n & Langflow Style) */}
      <div className="rounded-2xl border border-[#DCD8CB] bg-white shadow-sm overflow-hidden flex flex-col">
        {/* Canvas Toolbar & Status Bar */}
        <div className="flex flex-wrap items-center justify-between px-4 py-3 border-b border-[#DCD8CB] bg-[#FAF9F5] gap-3">
          <div className="flex items-center gap-2.5">
            <Layers className="w-4 h-4 text-[#1F5A3A]" />
            <h3 className="font-extrabold text-sm uppercase tracking-tight text-[#0D0D0C] font-sans">
              End-to-End Blast Radius Topology
            </h3>
            <span className="hidden md:inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-mono text-[#6B675C] bg-white border border-[#DCD8CB]">
              <Hand className="w-3 h-3 text-[#1F5A3A]" /> Left-click hold & drag to pan canvas
            </span>
          </div>

          <div className="flex items-center gap-3">
            {/* Legend */}
            <div className="hidden sm:flex items-center gap-3.5 text-xs font-mono text-[#6B675C] mr-1">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#2E7D4F]" /> Healthy
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#D8341B] animate-pulse" /> Drift
              </span>
            </div>

            {/* Canvas Pan/Zoom Controls */}
            <div className="flex items-center rounded-lg border border-[#DCD8CB] bg-white p-0.5 shadow-2xs">
              <button
                type="button"
                onClick={handleZoomIn}
                title="Zoom In"
                className="p-1.5 rounded text-[#6B675C] hover:text-[#0D0D0C] hover:bg-[#F3F1EA] transition-colors cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-mono font-bold px-1.5 text-[#0D0D0C] select-none">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={handleZoomOut}
                title="Zoom Out"
                className="p-1.5 rounded text-[#6B675C] hover:text-[#0D0D0C] hover:bg-[#F3F1EA] transition-colors cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <div className="w-px h-3.5 bg-[#DCD8CB] mx-0.5" />
              <button
                type="button"
                onClick={handleResetView}
                title="Reset View & Center"
                className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono text-[#6B675C] hover:text-[#0D0D0C] hover:bg-[#F3F1EA] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span className="hidden sm:inline">Reset</span>
              </button>
            </div>
          </div>
        </div>

        {/* Viewport: user drags with left mouse hold or touch swipe */}
        <div
          ref={viewportRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          className={`relative w-full h-[540px] sm:h-[580px] lg:h-[620px] bg-[#FAF9F5] overflow-hidden select-none ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
          style={{
            backgroundImage: 'radial-gradient(#D5D1C3 0.75px, transparent 0.75px)',
            backgroundSize: '24px 24px'
          }}
        >
          {/* Inner Pannable & Zoomable Canvas */}
          <div
            ref={canvasRef}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: '0 0'
            }}
            className="absolute top-0 left-0 min-w-max p-6 pb-20 will-change-transform"
          >
            {/* SVG Curved Connections Layer */}
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none z-0 overflow-visible"
              style={{ width: '100%', height: '100%' }}
            >
              {lines.map((line) => {
                const active = isLineActive(line);
                const dimmed = activeNode !== null && !active;

                const strokeColor = active
                  ? line.hasDrift
                    ? '#D8341B'
                    : '#0D0D0C'
                  : dimmed
                  ? '#E5E2D9'
                  : line.hasDrift
                  ? '#D8341B'
                  : '#B8B4A7';

                const strokeWidth = active ? 2.5 : dimmed ? 1.25 : 1.75;
                const strokeOpacity = dimmed ? 0.25 : active ? 1 : line.hasDrift ? 0.9 : 0.65;

                return (
                  <g key={line.id}>
                    {/* Glowing under-stroke for active state */}
                    {active && (
                      <path
                        d={line.d}
                        fill="none"
                        stroke={line.hasDrift ? '#D8341B' : '#C8F031'}
                        strokeWidth={6}
                        strokeOpacity={0.4}
                        strokeLinecap="round"
                      />
                    )}

                    {/* Main smooth curved wire */}
                    <path
                      d={line.d}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={strokeWidth}
                      strokeOpacity={strokeOpacity}
                      strokeDasharray={line.hasDrift && !active ? '5 4' : undefined}
                      strokeLinecap="round"
                      className="transition-colors duration-150"
                    />

                    {/* Anchor circles at endpoints of wire */}
                    <circle
                      cx={line.startX}
                      cy={line.startY}
                      r={active ? 3.5 : 2.5}
                      fill={active ? '#0D0D0C' : '#9A978B'}
                      opacity={strokeOpacity}
                    />
                    <circle
                      cx={line.endX}
                      cy={line.endY}
                      r={active ? 3.5 : 2.5}
                      fill={active ? (line.hasDrift ? '#D8341B' : '#1F5A3A') : '#9A978B'}
                      opacity={strokeOpacity}
                    />
                  </g>
                );
              })}
            </svg>

            {/* 4 Multi-Hop Columns with generous spacing for wires to curve naturally */}
            <div className="relative z-10 flex items-start gap-16 xl:gap-20">
              {/* Column 1: Upstream Protocol */}
              <div className="w-60 xl:w-64 space-y-3 shrink-0">
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#6B675C] font-semibold flex items-center justify-between pb-1 border-b border-[#DCD8CB]">
                  <div className="flex items-center gap-1.5">
                    <Server className="w-3.5 h-3.5" />
                    <span>1. Upstream Protocol</span>
                  </div>
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-white border border-[#DCD8CB] text-[#0D0D0C] font-mono">
                    {servers.length}
                  </span>
                </div>

                {servers.map((s) => {
                  const active = isNodeActive('server', s._id) || isNodeActive('server', s.name);
                  const dimmed = activeNode !== null && !active;

                  return (
                    <motion.div
                      id={`node-server-${s._id}`}
                      key={s._id}
                      whileHover={{ scale: 1.02 }}
                      onMouseEnter={() => setHoveredNode({ id: s._id, type: 'server' })}
                      onMouseLeave={() => setHoveredNode(null)}
                      onClick={() => {
                        if (dragRef.current.hasMoved) return;
                        setSelectedNode({
                          id: s._id,
                          type: 'server',
                          title: s.name,
                          detail: `Protocol: ${s.type?.toUpperCase() || 'MCP'} · Endpoint: ${s.url}`,
                          status: 'healthy'
                        });
                      }}
                      className={`relative p-3.5 rounded-xl border cursor-pointer transition-all shadow-2xs ${
                        active
                          ? 'border-[#0D0D0C] bg-white ring-2 ring-[#0D0D0C] shadow-md z-20'
                          : dimmed
                          ? 'opacity-35 grayscale-[20%] border-[#DCD8CB] bg-white'
                          : 'border-[#DCD8CB] bg-white hover:border-[#0D0D0C]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold text-[#0D0D0C] truncate" title={s.name}>
                          {s.name}
                        </span>
                        <span className="text-[9px] px-1.5 py-0.5 rounded font-mono font-bold bg-[#ECE9DF] text-[#6B675C] uppercase">
                          {s.type || 'mcp'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#6B675C] truncate font-mono mt-1" title={s.url}>
                        {s.url}
                      </div>
                    </motion.div>
                  );
                })}
              </div>

              {/* Column 2: Tool Schemas */}
              <div className="w-60 xl:w-64 space-y-3 shrink-0">
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#6B675C] font-semibold flex items-center justify-between pb-1 border-b border-[#DCD8CB]">
                  <div className="flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5" />
                    <span>2. Tool Schemas</span>
                  </div>
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-white border border-[#DCD8CB] text-[#0D0D0C] font-mono">
                    {tools.length}
                  </span>
                </div>

                {tools.map((t) => {
                  const active = isNodeActive('tool', t.id);
                  const dimmed = activeNode !== null && !active;

                  return (
                    <motion.div
                      id={`node-tool-${t.id}`}
                      key={t.id}
                      whileHover={{ scale: 1.02 }}
                      onMouseEnter={() => setHoveredNode({ id: t.id, type: 'tool' })}
                      onMouseLeave={() => setHoveredNode(null)}
                      onClick={() => {
                        if (dragRef.current.hasMoved) return;
                        setSelectedNode({
                          id: t.id,
                          type: 'tool',
                          title: t.name,
                          detail: `Host: ${t.server} · State: ${t.hasDrift ? 'Upstream schema changed' : 'Baseline synced'}`,
                          status: t.hasDrift ? 'drift' : 'healthy'
                        });
                      }}
                      className={`relative p-3.5 rounded-xl border cursor-pointer transition-all shadow-2xs ${
                        active
                          ? 'border-[#0D0D0C] bg-white ring-2 ring-[#0D0D0C] shadow-md z-20'
                          : dimmed
                          ? 'opacity-35 grayscale-[20%] border-[#DCD8CB] bg-white'
                          : t.hasDrift
                          ? 'border-[#D8341B]/40 bg-[#FDE7E2]/50 hover:border-[#D8341B]'
                          : 'border-[#DCD8CB] bg-white hover:border-[#0D0D0C]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold text-[#0D0D0C] truncate" title={t.name}>
                          {t.name}
                        </span>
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

              {/* Column 3: Mapped AI Agents */}
              <div className="w-60 xl:w-64 space-y-3 shrink-0">
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#6B675C] font-semibold flex items-center justify-between pb-1 border-b border-[#DCD8CB]">
                  <div className="flex items-center gap-1.5">
                    <Bot className="w-3.5 h-3.5" />
                    <span>3. Mapped AI Agents</span>
                  </div>
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-white border border-[#DCD8CB] text-[#0D0D0C] font-mono">
                    {agents.length}
                  </span>
                </div>

                {agents.map((a) => {
                  const active = isNodeActive('agent', a.id);
                  const dimmed = activeNode !== null && !active;

                  return (
                    <motion.div
                      id={`node-agent-${a.id}`}
                      key={a.id}
                      whileHover={{ scale: 1.02 }}
                      onMouseEnter={() => setHoveredNode({ id: a.id, type: 'agent' })}
                      onMouseLeave={() => setHoveredNode(null)}
                      onClick={() => {
                        if (dragRef.current.hasMoved) return;
                        setSelectedNode({
                          id: a.id,
                          type: 'agent',
                          title: a.name,
                          detail: `Tools bound: ${a.tools.join(', ')}`,
                          status: a.impacted ? 'drift' : 'healthy'
                        });
                      }}
                      className={`relative p-3.5 rounded-xl border cursor-pointer transition-all shadow-2xs ${
                        active
                          ? 'border-[#0D0D0C] bg-white ring-2 ring-[#0D0D0C] shadow-md z-20'
                          : dimmed
                          ? 'opacity-35 grayscale-[20%] border-[#DCD8CB] bg-white'
                          : a.impacted
                          ? 'border-[#D8341B]/40 bg-[#FDE7E2]/50 hover:border-[#D8341B]'
                          : 'border-[#DCD8CB] bg-white hover:border-[#0D0D0C]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-sans text-xs font-bold text-[#0D0D0C] truncate" title={a.name}>
                          {a.name}
                        </span>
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

              {/* Column 4: Target Workflows */}
              <div className="w-60 xl:w-64 space-y-3 shrink-0">
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#6B675C] font-semibold flex items-center justify-between pb-1 border-b border-[#DCD8CB]">
                  <div className="flex items-center gap-1.5">
                    <Workflow className="w-3.5 h-3.5" />
                    <span>4. Target Workflows</span>
                  </div>
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-white border border-[#DCD8CB] text-[#0D0D0C] font-mono">
                    {workflows.length}
                  </span>
                </div>

                {workflows.map((w) => {
                  const active = isNodeActive('workflow', w.id);
                  const dimmed = activeNode !== null && !active;

                  return (
                    <motion.div
                      id={`node-workflow-${w.id}`}
                      key={w.id}
                      whileHover={{ scale: 1.02 }}
                      onMouseEnter={() => setHoveredNode({ id: w.id, type: 'workflow' })}
                      onMouseLeave={() => setHoveredNode(null)}
                      onClick={() => {
                        if (dragRef.current.hasMoved) return;
                        setSelectedNode({
                          id: w.id,
                          type: 'workflow',
                          title: w.name,
                          detail: `Host Agent: ${w.agent} · Blast Radius: ${w.risk.toUpperCase()}`,
                          status: w.risk === 'critical' ? 'drift' : 'healthy'
                        });
                      }}
                      className={`relative p-3.5 rounded-xl border cursor-pointer transition-all shadow-2xs ${
                        active
                          ? 'border-[#0D0D0C] bg-white ring-2 ring-[#0D0D0C] shadow-md z-20'
                          : dimmed
                          ? 'opacity-35 grayscale-[20%] border-[#DCD8CB] bg-white'
                          : w.risk === 'critical'
                          ? 'border-[#D8341B]/40 bg-[#FDE7E2]/50 hover:border-[#D8341B]'
                          : 'border-[#DCD8CB] bg-white hover:border-[#0D0D0C]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-sans text-xs font-bold text-[#0D0D0C] truncate" title={w.name}>
                          {w.name}
                        </span>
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
              Active Path:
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
                ? `Upstream Host for ${tools.filter((t) => t.server === activeNode.id || servers.some((s) => s._id === activeNode.id && s.name === t.server)).length} Monitored Tools`
                : 'Execution Workflow Pipeline Connected'}
            </span>
          </div>

          <span className="text-[10px] text-[#9A978B] font-mono">
            Hover any node to trace wire connection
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
            type="button"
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
