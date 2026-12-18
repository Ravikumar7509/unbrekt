import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApi } from './hooks/useApi';
import { RiskBadge } from './components/RiskBadge';
import { TimeAgo } from './components/TimeAgo';
import { Spinner } from './components/Spinner';
import { ErrorBox } from './components/ErrorBox';
import { Button } from '../shared/ui/Button';
import { siteConfig } from '../config/site';
import {
  ShieldAlert,
  Server,
  Activity,
  AlertTriangle,
  ArrowRight,
  Plus,
  RefreshCw,
  Bot,
  CheckCircle2,
  Cpu
} from 'lucide-react';

interface OverviewMetrics {
  openRisks: number;
  critical: number;
  securityRisks?: number;
  serversMonitored: number;
  healthyServers: number;
  failingServers: number;
  lastScanAt: string | null;
  projectsCount: number;
  needsAttention: Array<{
    _id: string;
    projectId?: { _id: string; name: string };
    dependencyId?: { _id: string; name: string; url: string };
    risk: 'critical' | 'high' | 'medium' | 'low' | 'none';
    confidence: number;
    category?: 'schema' | 'security' | 'mixed';
    changes: Array<{
      kind?: string;
      category?: 'schema' | 'security';
      tool: string;
      severity: string;
      detail: string;
      path?: string;
    }>;
    affectedAgents: string[];
    status: 'open' | 'acknowledged' | 'resolved' | 'muted';
    createdAt: string;
  }>;
  atRiskAgents: Array<{
    name: string;
    projectName: string;
    changesCount: number;
    criticalCount: number;
    tools: string[];
  }>;
}

export default function OverviewPage() {
  const navigate = useNavigate();
  const { data: metrics, error, loading, reload } = useApi<OverviewMetrics>('/overview');
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  };

  if (loading && !metrics) {
    return <Spinner label="Loading workspace overview..." />;
  }

  if (error || !metrics) {
    return <ErrorBox message={error || 'Failed to load workspace overview'} onRetry={reload} />;
  }

  const hasNoData = metrics.serversMonitored === 0 && metrics.projectsCount === 0;

  return (
    <div className="space-y-8 animate-in fade-in duration-200">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#DCD8CB]/70">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-[#0D0D0C] font-sans">
            Overview
          </h1>
          <p className="text-xs sm:text-sm text-[#6B675C] mt-1 font-mono">
            Continuous schema drift and MCP tool-poisoning surveillance across all registered endpoints.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-mono font-bold uppercase rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] hover:bg-[#F3F1EA] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <Button
            onClick={() => navigate('/app/projects')}
            className="px-3.5 py-2 font-mono text-xs font-bold uppercase tracking-wider whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5 mr-1.5" />
            New Project
          </Button>
        </div>
      </div>

      {/* Empty State Banner if no servers registered */}
      {hasNoData ? (
        <div className="rounded-2xl border border-[#DCD8CB] bg-white p-6 sm:p-10 shadow-xs space-y-8">
          <div className="text-center max-w-xl mx-auto">
            <div className="w-12 h-12 rounded-xl bg-[#C8F031] flex items-center justify-center mx-auto mb-4 text-[#0D0D0C]">
              <Server className="w-6 h-6" />
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold font-sans text-[#0D0D0C] tracking-tight">
              Start monitoring in 3 quick steps
            </h2>
            <p className="text-xs sm:text-sm text-[#6B675C] mt-2 leading-relaxed">
              {siteConfig.name} checks your MCP endpoints, OpenAI tools, and API schemas on a schedule so you catch breaking changes before your agents fail.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-[#FAF9F5] border border-[#DCD8CB] space-y-1.5">
              <span className="inline-block px-2 py-0.5 rounded bg-[#0D0D0C] text-[#C8F031] font-mono text-[10px] font-bold">
                STEP 01
              </span>
              <h3 className="font-bold text-sm text-[#0D0D0C]">Add an MCP or API URL</h3>
              <p className="text-xs text-[#6B675C] leading-relaxed">
                Connect an HTTP/SSE endpoint, OpenAI tool schema, or push snapshots from the local CLI.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[#FAF9F5] border border-[#DCD8CB] space-y-1.5">
              <span className="inline-block px-2 py-0.5 rounded bg-[#0D0D0C] text-[#C8F031] font-mono text-[10px] font-bold">
                STEP 02
              </span>
              <h3 className="font-bold text-sm text-[#0D0D0C]">Map your AI agents</h3>
              <p className="text-xs text-[#6B675C] leading-relaxed">
                Link which agents use which tools so alerts tell you exactly what breaks.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[#FAF9F5] border border-[#DCD8CB] space-y-1.5">
              <span className="inline-block px-2 py-0.5 rounded bg-[#0D0D0C] text-[#C8F031] font-mono text-[10px] font-bold">
                STEP 03
              </span>
              <h3 className="font-bold text-sm text-[#0D0D0C]">Get Slack &amp; PR alerts</h3>
              <p className="text-xs text-[#6B675C] leading-relaxed">
                Receive instant drift &amp; tool-poisoning warnings before customers notice.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button onClick={() => navigate('/welcome')}>
              Launch Quick Setup Wizard
            </Button>
            <button
              type="button"
              onClick={() => navigate('/app/projects')}
              className="px-4 py-2.5 rounded-lg border border-[#DCD8CB] text-xs font-mono font-bold text-[#0D0D0C] bg-white hover:bg-[#F3F1EA] transition-colors cursor-pointer"
            >
              Create First Project
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* 4 KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {/* 1. Open Risks */}
            <div className="rounded-xl bg-white border border-[#DCD8CB] p-5 shadow-xs relative overflow-hidden flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[11px] font-mono uppercase font-bold tracking-wider text-[#6B675C] truncate">
                    Open Risks
                  </span>
                  <span
                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                      metrics.openRisks > 0 ? 'bg-[#D8341B] animate-pulse' : 'bg-[#1F5A3A]'
                    }`}
                  />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-extrabold font-mono text-[#0D0D0C]">
                    {metrics.openRisks}
                  </span>
                  <span className="text-xs font-mono text-[#6B675C] whitespace-nowrap">unresolved</span>
                </div>
              </div>
              <div className="mt-3 text-[11px] font-mono text-[#6B675C] truncate">
                {metrics.openRisks > 0 ? (
                  <Link
                    to="/app/changes?status=open"
                    className="text-[#D8341B] font-bold hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    Review open changes <ArrowRight className="w-3 h-3 shrink-0" />
                  </Link>
                ) : (
                  <span className="text-[#1F5A3A] font-semibold whitespace-nowrap">Zero schema violations</span>
                )}
              </div>
            </div>

            {/* 2. Critical & Security */}
            <div className="rounded-xl bg-white border border-[#DCD8CB] p-5 shadow-xs relative overflow-hidden flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[11px] font-mono uppercase font-bold tracking-wider text-[#6B675C] truncate">
                    Critical &amp; Security
                  </span>
                  <ShieldAlert
                    className={`w-4 h-4 shrink-0 ${
                      metrics.critical > 0 || (metrics.securityRisks ?? 0) > 0
                        ? 'text-[#D8341B]'
                        : 'text-[#9A978B]'
                    }`}
                  />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-extrabold font-mono text-[#0D0D0C]">
                    {metrics.critical}
                  </span>
                  <span className="text-xs font-mono text-[#6B675C] whitespace-nowrap">
                    critical{(metrics.securityRisks ?? 0) > 0 ? ` · ${metrics.securityRisks} security` : ''}
                  </span>
                </div>
              </div>
              <div className="mt-3 text-[11px] font-mono text-[#6B675C] truncate">
                {(metrics.securityRisks ?? 0) > 0 ? (
                  <Link
                    to="/app/changes?category=security"
                    className="text-[#D8341B] font-bold hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    Inspect security poisoning <ArrowRight className="w-3 h-3 shrink-0" />
                  </Link>
                ) : metrics.critical > 0 ? (
                  <span className="text-[#D8341B] font-bold whitespace-nowrap">Immediate attention required</span>
                ) : (
                  <span className="whitespace-nowrap">No critical or security violations</span>
                )}
              </div>
            </div>

            {/* 3. Servers Monitored */}
            <div className="rounded-xl bg-white border border-[#DCD8CB] p-5 shadow-xs relative overflow-hidden flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[11px] font-mono uppercase font-bold tracking-wider text-[#6B675C] truncate">
                    Servers Monitored
                  </span>
                  <Server className="w-4 h-4 text-[#9A978B] shrink-0" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-extrabold font-mono text-[#0D0D0C]">
                    {metrics.serversMonitored}
                  </span>
                  <span className="text-xs font-mono text-[#6B675C] whitespace-nowrap">endpoints</span>
                </div>
              </div>
              <div className="mt-3 text-[11px] font-mono text-[#6B675C] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-[#1F5A3A] font-semibold whitespace-nowrap">{metrics.healthyServers} healthy</span>
                {metrics.failingServers > 0 && (
                  <>
                    <span>·</span>
                    <span className="text-[#D8341B] font-semibold whitespace-nowrap">{metrics.failingServers} failing</span>
                  </>
                )}
              </div>
            </div>

            {/* 4. Last Scan */}
            <div className="rounded-xl bg-white border border-[#DCD8CB] p-5 shadow-xs relative overflow-hidden flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[11px] font-mono uppercase font-bold tracking-wider text-[#6B675C] truncate">
                    Last Scan
                  </span>
                  <Activity className="w-4 h-4 text-[#9A978B] shrink-0" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-xl sm:text-2xl font-extrabold font-mono text-[#0D0D0C] truncate">
                    {metrics.lastScanAt ? <TimeAgo date={metrics.lastScanAt} /> : 'Never'}
                  </span>
                </div>
              </div>
              <div className="mt-3 text-[11px] font-mono text-[#6B675C] truncate">
                <span className="whitespace-nowrap">Automated background interval</span>
              </div>
            </div>
          </div>

          {/* Stacked Layout: Needs Attention & At-Risk Agents */}
          <div className="space-y-8">
            {/* 1. Needs Attention */}
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-[#D8341B] shrink-0" />
                  <h2 className="text-sm font-mono font-bold uppercase tracking-wider text-[#0D0D0C] truncate">
                    Needs Attention (Latest Unresolved)
                  </h2>
                </div>
                <Link
                  to="/app/changes"
                  className="text-xs font-mono font-bold text-[#6B675C] hover:text-[#0D0D0C] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  View all ({metrics.openRisks}) <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              {metrics.needsAttention.length === 0 ? (
                <div className="rounded-xl border border-[#DCD8CB] bg-white p-8 text-center shadow-xs">
                  <CheckCircle2 className="w-8 h-8 text-[#1F5A3A] mx-auto mb-2" />
                  <p className="font-mono text-xs font-semibold text-[#0D0D0C]">
                    No changes needing attention
                  </p>
                  <p className="font-mono text-[11px] text-[#6B675C] mt-1">
                    All tools and schemas match their baseline snapshots.
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-[#DCD8CB] bg-white overflow-hidden shadow-xs divide-y divide-[#DCD8CB]">
                  {metrics.needsAttention.map((change) => {
                    const firstChange = change.changes[0];
                    return (
                      <Link
                        key={change._id}
                        to={`/app/changes/${change._id}`}
                        className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F3F1EA]/60 transition-colors group block"
                      >
                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <RiskBadge risk={change.risk} />
                            {(change.category === 'security' || change.category === 'mixed') && (
                              <span className="text-[10px] font-mono uppercase font-bold px-2 py-0.5 rounded-full bg-[#D8341B] text-white">
                                {change.category === 'mixed' ? 'Security + Schema' : 'Security'}
                              </span>
                            )}
                            <span className="text-xs font-mono font-bold text-[#0D0D0C] truncate">
                              {change.dependencyId?.name || 'MCP Server'}
                            </span>
                            {change.projectId?.name && (
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#F3F1EA] text-[#6B675C]">
                                {change.projectId.name}
                              </span>
                            )}
                            <span className="text-[11px] font-mono text-[#9A978B] ml-auto sm:ml-0">
                              <TimeAgo date={change.createdAt} />
                            </span>
                          </div>

                          <div className="text-xs font-mono text-[#44423C] truncate">
                            {firstChange ? (
                              <span>
                                <span className="font-bold text-[#0D0D0C]">{firstChange.tool}</span>: {firstChange.detail}
                              </span>
                            ) : change.category === 'security' ? (
                              'MCP tool security warning detected'
                            ) : (
                              'Schema drift detected across tools'
                            )}
                          </div>

                          {/* Affected Agents chips */}
                          {change.affectedAgents && change.affectedAgents.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              <span className="text-[10px] font-mono text-[#6B675C]">Affects:</span>
                              {change.affectedAgents.map((agent) => (
                                <span
                                  key={agent}
                                  className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-[#D8341B]/10 text-[#D8341B] border border-[#D8341B]/20"
                                >
                                  {agent}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                          <span className="text-xs font-mono font-bold text-[#6B675C] group-hover:text-[#0D0D0C] flex items-center gap-1">
                            Inspect Diff <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 2. At-Risk AI Agents */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Bot className="w-4 h-4 text-[#0D0D0C]" />
                  <h2 className="text-sm font-mono font-bold uppercase tracking-wider text-[#0D0D0C]">
                    At-Risk Agents
                  </h2>
                </div>
                <Link
                  to="/app/projects"
                  className="text-xs font-mono font-bold text-[#6B675C] hover:text-[#0D0D0C]"
                >
                  Manage
                </Link>
              </div>

              {metrics.atRiskAgents.length === 0 ? (
                <div className="rounded-xl border border-[#DCD8CB] bg-white p-6 text-center shadow-xs">
                  <Bot className="w-6 h-6 text-[#9A978B] mx-auto mb-2" />
                  <p className="font-mono text-xs font-semibold text-[#0D0D0C]">
                    All agents operational
                  </p>
                  <p className="font-mono text-[11px] text-[#6B675C] mt-1">
                    No active drift impacting mapped agent tools.
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-[#DCD8CB] bg-white overflow-hidden shadow-xs divide-y divide-[#DCD8CB]">
                  {metrics.atRiskAgents.map((agent) => (
                    <div key={agent.name} className="p-4 sm:p-5 space-y-2">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <Cpu className="w-3.5 h-3.5 text-[#6B675C] shrink-0" />
                          <span className="font-mono text-xs font-bold text-[#0D0D0C] truncate">
                            {agent.name}
                          </span>
                        </div>
                        {agent.criticalCount > 0 ? (
                          <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-[#D8341B] text-white whitespace-nowrap shrink-0">
                            {agent.criticalCount} Critical
                          </span>
                        ) : agent.changesCount > 0 ? (
                          <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-[#E56D00] text-white whitespace-nowrap shrink-0">
                            {agent.changesCount} Warning
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-[#1F5A3A]/15 text-[#1F5A3A] whitespace-nowrap shrink-0">
                            Healthy
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-3 text-xs font-mono text-[#6B675C]">
                        <span className="truncate">Project: {agent.projectName}</span>
                        <span className="whitespace-nowrap shrink-0">{agent.tools.length} mapped tools</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Blast Radius Tracking tip box */}
              <div className="rounded-xl border border-[#DCD8CB] bg-[#F3F1EA] p-4 text-xs font-mono text-[#6B675C] space-y-1">
                <span className="font-bold text-[#0D0D0C] uppercase tracking-wide block">
                  Blast Radius Tracking
                </span>
                <p className="text-[11px] leading-relaxed">
                  Map tools to your agents under Project Settings to get instant alerts whenever an upstream MCP schema mutation or tool-poisoning finding affects specific agent tools.
                </p>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
