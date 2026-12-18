import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApi } from './hooks/useApi';
import { RiskBadge } from './components/RiskBadge';
import { TimeAgo } from './components/TimeAgo';
import { Spinner } from './components/Spinner';
import { ErrorBox } from './components/ErrorBox';
import { Button } from '../shared/ui/Button';
import { siteConfig } from '../config/site';
import type { ProjectData } from './components/ProjectCard';
import {
  ShieldAlert,
  Server,
  Clock,
  AlertTriangle,
  ArrowRight,
  Plus,
  RefreshCw,
  Bot,
  CheckCircle2,
  Cpu,
  FolderGit2,
  Globe,
  Sparkles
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
  const { data: projects } = useApi<ProjectData[]>('/projects');
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  };

  if (loading && !metrics) {
    return <Spinner label="Loading overview..." />;
  }

  if (error || !metrics) {
    return <ErrorBox message={error || 'Could not load overview.'} onRetry={reload} />;
  }

  const hasNoData = metrics.serversMonitored === 0 && metrics.projectsCount === 0;

  return (
    <div className="space-y-8 animate-in fade-in duration-200">
      {/* Clean Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0D0D0C] font-sans">
            Overview
          </h1>
          <p className="text-sm text-[#6B675C] mt-1">
            Track breaking schema changes and hidden prompt risks across your MCP servers and REST APIs.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] hover:bg-[#FAF9F5] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <Button
            onClick={() => navigate('/app/projects?new=1')}
            className="px-4 py-2 text-xs font-bold whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5 mr-1.5" />
            New Project
          </Button>
        </div>
      </div>

      {/* First-Time Empty State matching the Video Onboarding Flow */}
      {hasNoData ? (
        <div className="rounded-2xl border border-[#DCD8CB] bg-white p-6 sm:p-10 shadow-xs space-y-8">
          <div className="max-w-2xl space-y-2">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#0D0D0C] text-[#C8F031] text-xs font-semibold">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Quick Start</span>
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold font-sans text-[#0D0D0C] tracking-tight pt-1">
              Set up monitoring in under a minute.
            </h2>
            <p className="text-sm text-[#6B675C] leading-relaxed">
              {siteConfig.name} checks your MCP endpoints, OpenAPI / REST specs, and OpenAI tools automatically—so you know what changed before an agent fails.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-5 rounded-xl bg-[#FAF9F5] border border-[#DCD8CB] space-y-2">
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-0.5 rounded-full bg-[#0D0D0C] text-[#C8F031] font-mono text-[11px] font-bold">
                  STEP 1
                </span>
                <FolderGit2 className="w-4 h-4 text-[#6B675C]" />
              </div>
              <h3 className="font-bold text-sm text-[#0D0D0C] pt-1">Create a project</h3>
              <p className="text-xs text-[#6B675C] leading-relaxed">
                Group related AI agents, endpoints, and alerts inside one workspace.
              </p>
            </div>

            <div className="p-5 rounded-xl bg-[#FAF9F5] border border-[#DCD8CB] space-y-2">
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-0.5 rounded-full bg-[#0D0D0C] text-[#C8F031] font-mono text-[11px] font-bold">
                  STEP 2
                </span>
                <Globe className="w-4 h-4 text-[#6B675C]" />
              </div>
              <h3 className="font-bold text-sm text-[#0D0D0C] pt-1">Add MCP or OpenAPI / REST</h3>
              <p className="text-xs text-[#6B675C] leading-relaxed">
                Paste any MCP URL, Swagger / OpenAPI JSON link, or OpenAI tool schema to lock a baseline.
              </p>
            </div>

            <div className="p-5 rounded-xl bg-[#FAF9F5] border border-[#DCD8CB] space-y-2">
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-0.5 rounded-full bg-[#0D0D0C] text-[#C8F031] font-mono text-[11px] font-bold">
                  STEP 3
                </span>
                <ShieldAlert className="w-4 h-4 text-[#6B675C]" />
              </div>
              <h3 className="font-bold text-sm text-[#0D0D0C] pt-1">Catch drift early</h3>
              <p className="text-xs text-[#6B675C] leading-relaxed">
                See side-by-side schema diffs, affected agents, and instant Slack or email alerts.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button onClick={() => navigate('/app/projects?new=1')} className="px-5 py-2.5 text-xs font-bold">
              <Plus className="w-4 h-4 mr-1.5" />
              Create Project &amp; Add Endpoint
            </Button>
            <button
              type="button"
              onClick={() => navigate('/welcome')}
              className="px-4 py-2.5 rounded-lg border border-[#DCD8CB] text-xs font-semibold text-[#0D0D0C] bg-white hover:bg-[#FAF9F5] transition-colors cursor-pointer"
            >
              Guided 2-Step Wizard
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* 4 Crisp Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {/* Open Risks */}
            <div className="rounded-2xl bg-white border border-[#DCD8CB] p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-[#6B675C]">Open Risks</span>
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
                  <span className="text-xs text-[#6B675C]">unresolved</span>
                </div>
              </div>
              <div className="mt-4 text-xs">
                {metrics.openRisks > 0 ? (
                  <Link
                    to="/app/changes?status=open"
                    className="text-[#D8341B] font-semibold hover:underline inline-flex items-center gap-1"
                  >
                    Review open changes <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                ) : (
                  <span className="text-[#1F5A3A] font-medium">Everything in sync</span>
                )}
              </div>
            </div>

            {/* Security & Critical */}
            <div className="rounded-2xl bg-white border border-[#DCD8CB] p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-[#6B675C]">Critical &amp; Security</span>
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
                  <span className="text-xs text-[#6B675C]">
                    critical{(metrics.securityRisks ?? 0) > 0 ? ` · ${metrics.securityRisks} security` : ''}
                  </span>
                </div>
              </div>
              <div className="mt-4 text-xs">
                {(metrics.securityRisks ?? 0) > 0 ? (
                  <Link
                    to="/app/changes?category=security"
                    className="text-[#D8341B] font-semibold hover:underline inline-flex items-center gap-1"
                  >
                    Inspect security alerts <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                ) : metrics.critical > 0 ? (
                  <span className="text-[#D8341B] font-semibold">Immediate review suggested</span>
                ) : (
                  <span className="text-[#6B675C]">No security issues found</span>
                )}
              </div>
            </div>

            {/* Monitored Endpoints */}
            <div className="rounded-2xl bg-white border border-[#DCD8CB] p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-[#6B675C]">Monitored Endpoints</span>
                  <Server className="w-4 h-4 text-[#9A978B] shrink-0" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-extrabold font-mono text-[#0D0D0C]">
                    {metrics.serversMonitored}
                  </span>
                  <span className="text-xs text-[#6B675C]">
                    across {metrics.projectsCount} {metrics.projectsCount === 1 ? 'project' : 'projects'}
                  </span>
                </div>
              </div>
              <div className="mt-4 text-xs flex items-center gap-2">
                <span className="text-[#1F5A3A] font-medium">{metrics.healthyServers} healthy</span>
                {metrics.failingServers > 0 && (
                  <>
                    <span className="text-[#DCD8CB]">·</span>
                    <span className="text-[#D8341B] font-semibold">{metrics.failingServers} failing</span>
                  </>
                )}
              </div>
            </div>

            {/* Last Checked */}
            <div className="rounded-2xl bg-white border border-[#DCD8CB] p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-[#6B675C]">Last Checked</span>
                  <Clock className="w-4 h-4 text-[#9A978B] shrink-0" />
                </div>
                <div className="text-xl sm:text-2xl font-extrabold font-mono text-[#0D0D0C] truncate">
                  {metrics.lastScanAt ? <TimeAgo date={metrics.lastScanAt} /> : 'Pending'}
                </div>
              </div>
              <div className="mt-4 text-xs text-[#6B675C]">
                <Link to="/app/projects" className="font-semibold text-[#0D0D0C] hover:underline inline-flex items-center gap-1">
                  Manage endpoints <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          </div>

          {/* Two-Column Clean Focus: Needs Attention + Projects / Agents */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Needs Attention */}
            <div className="lg:col-span-8 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#D8341B] shrink-0" />
                  <h2 className="text-sm font-bold text-[#0D0D0C]">
                    Needs Attention
                  </h2>
                </div>
                <Link
                  to="/app/changes"
                  className="text-xs font-semibold text-[#6B675C] hover:text-[#0D0D0C] inline-flex items-center gap-1"
                >
                  View all ({metrics.openRisks}) <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              {metrics.needsAttention.length === 0 ? (
                <div className="rounded-2xl border border-[#DCD8CB] bg-white p-8 text-center">
                  <CheckCircle2 className="w-8 h-8 text-[#1F5A3A] mx-auto mb-2" />
                  <p className="text-sm font-bold text-[#0D0D0C]">All endpoints match their baselines</p>
                  <p className="text-xs text-[#6B675C] mt-1">
                    No breaking changes or security warnings right now.
                  </p>
                </div>
              ) : (
                <div className="rounded-2xl border border-[#DCD8CB] bg-white overflow-hidden divide-y divide-[#DCD8CB]">
                  {metrics.needsAttention.map((change) => {
                    const firstChange = change.changes[0];
                    return (
                      <Link
                        key={change._id}
                        to={`/app/changes/${change._id}`}
                        className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#FAF9F5] transition-colors group block"
                      >
                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <RiskBadge risk={change.risk} />
                            {(change.category === 'security' || change.category === 'mixed') && (
                              <span className="text-[10px] font-mono uppercase font-bold px-2 py-0.5 rounded-full bg-[#D8341B] text-white">
                                {change.category === 'mixed' ? 'Security + Schema' : 'Security'}
                              </span>
                            )}
                            <span className="text-sm font-bold text-[#0D0D0C] truncate">
                              {change.dependencyId?.name || 'Endpoint'}
                            </span>
                            {change.projectId?.name && (
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#F3F1EA] text-[#6B675C]">
                                {change.projectId.name}
                              </span>
                            )}
                            <span className="text-xs text-[#9A978B] ml-auto sm:ml-0">
                              <TimeAgo date={change.createdAt} />
                            </span>
                          </div>

                          <p className="text-xs text-[#44423C] truncate">
                            {firstChange ? (
                              <>
                                <span className="font-mono font-semibold text-[#0D0D0C]">{firstChange.tool}</span>
                                {' — '}
                                {firstChange.detail}
                              </>
                            ) : change.category === 'security' ? (
                              'Potential tool poisoning detected'
                            ) : (
                              'Schema change detected'
                            )}
                          </p>

                          {change.affectedAgents && change.affectedAgents.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              <span className="text-[11px] text-[#6B675C]">Impacts:</span>
                              {change.affectedAgents.map((agent) => (
                                <span
                                  key={agent}
                                  className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded-full bg-[#FDE7E2] text-[#D8341B]"
                                >
                                  {agent}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <span className="text-xs font-bold text-[#6B675C] group-hover:text-[#0D0D0C] inline-flex items-center gap-1 self-end sm:self-center shrink-0">
                          Inspect Diff <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                        </span>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Rail: Projects & At-Risk Agents */}
            <div className="lg:col-span-4 space-y-6">
              {/* Quick Projects Jump */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#0D0D0C] flex items-center gap-2">
                    <FolderGit2 className="w-4 h-4 text-[#0D0D0C]" />
                    Your Projects
                  </h2>
                  <Link
                    to="/app/projects"
                    className="text-xs font-semibold text-[#6B675C] hover:text-[#0D0D0C]"
                  >
                    All projects
                  </Link>
                </div>

                {projects && projects.length > 0 ? (
                  <div className="rounded-2xl border border-[#DCD8CB] bg-white divide-y divide-[#DCD8CB] overflow-hidden">
                    {projects.slice(0, 4).map((p) => (
                      <Link
                        key={p._id}
                        to={`/app/projects/${p._id}`}
                        className="p-3.5 flex items-center justify-between gap-3 hover:bg-[#FAF9F5] transition-colors group"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[#0D0D0C] truncate group-hover:text-[#1F5A3A]">
                            {p.name}
                          </div>
                          <div className="text-xs text-[#6B675C]">
                            {p.agents?.length || 0} {p.agents?.length === 1 ? 'agent' : 'agents'}
                          </div>
                        </div>
                        <ArrowRight className="w-4 h-4 text-[#9A978B] group-hover:text-[#0D0D0C] shrink-0" />
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-[#DCD8CB] bg-white p-5 text-center space-y-2">
                    <p className="text-xs text-[#6B675C]">No projects yet.</p>
                    <Button
                      onClick={() => navigate('/app/projects?new=1')}
                      className="text-xs py-1.5 px-3"
                    >
                      Create Project
                    </Button>
                  </div>
                )}
              </div>

              {/* At-Risk Agents */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#0D0D0C] flex items-center gap-2">
                    <Bot className="w-4 h-4 text-[#0D0D0C]" />
                    Agents Status
                  </h2>
                  <Link
                    to="/app/impact"
                    className="text-xs font-semibold text-[#6B675C] hover:text-[#0D0D0C]"
                  >
                    Blast Radius
                  </Link>
                </div>

                {metrics.atRiskAgents.length === 0 ? (
                  <div className="rounded-2xl border border-[#DCD8CB] bg-white p-6 text-center">
                    <Bot className="w-6 h-6 text-[#9A978B] mx-auto mb-2" />
                    <p className="text-xs font-bold text-[#0D0D0C]">All mapped agents look good</p>
                    <p className="text-xs text-[#6B675C] mt-1">
                      Map tools under a project&apos;s Agents tab to trace impact automatically.
                    </p>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-[#DCD8CB] bg-white overflow-hidden divide-y divide-[#DCD8CB]">
                    {metrics.atRiskAgents.map((agent) => (
                      <div key={agent.name} className="p-4 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Cpu className="w-3.5 h-3.5 text-[#6B675C] shrink-0" />
                            <span className="font-mono text-xs font-bold text-[#0D0D0C] truncate">
                              {agent.name}
                            </span>
                          </div>
                          {agent.criticalCount > 0 ? (
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#D8341B] text-white shrink-0">
                              {agent.criticalCount} Critical
                            </span>
                          ) : agent.changesCount > 0 ? (
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#FFF0E6] text-[#DD5C1B] shrink-0">
                              {agent.changesCount} Warning
                            </span>
                          ) : (
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#E3EFE7] text-[#1F5A3A] shrink-0">
                              Healthy
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between text-xs text-[#6B675C]">
                          <span className="truncate">{agent.projectName}</span>
                          <span className="shrink-0">{agent.tools.length} tools</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
