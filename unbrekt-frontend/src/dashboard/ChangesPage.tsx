import { useState, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApi } from './hooks/useApi';
import { downloadApiFile } from '../shared/lib/api';
import { useToast } from '../shared/ui/useToast';
import { RiskBadge } from './components/RiskBadge';
import { TimeAgo } from './components/TimeAgo';
import { Spinner } from './components/Spinner';
import { ErrorBox } from './components/ErrorBox';
import type { ProjectData } from './components/ProjectCard';
import {
  CheckCircle2,
  ArrowRight,
  Download,
  RefreshCw,
  Search,
  ShieldAlert
} from 'lucide-react';

interface ChangeItem {
  _id: string;
  projectId?: { _id: string; name: string };
  dependencyId?: { _id: string; name: string; url: string; type: string };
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
    evidence?: string[];
  }>;
  affectedAgents: string[];
  status: 'open' | 'acknowledged' | 'resolved' | 'muted';
  createdAt: string;
}

interface ChangesResponse {
  changes: ChangeItem[];
  total: number;
  hasMore: boolean;
}

export default function ChangesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();

  const riskFilter = searchParams.get('risk') || 'all';
  const statusFilter = searchParams.get('status') || 'all';
  const categoryFilter = searchParams.get('category') || 'all';
  const projectFilter = searchParams.get('projectId') || 'all';
  const [searchTerm, setSearchTerm] = useState('');
  const [exportingFormat, setExportingFormat] = useState<'csv' | 'json' | 'sarif' | null>(null);

  const { data: projects } = useApi<ProjectData[]>('/projects');

  const queryUrl = useMemo(() => {
    const params = new URLSearchParams();
    if (riskFilter !== 'all') params.set('risk', riskFilter);
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (categoryFilter !== 'all') params.set('category', categoryFilter);
    if (projectFilter !== 'all') params.set('projectId', projectFilter);
    params.set('limit', '50');
    return `/changes?${params.toString()}`;
  }, [riskFilter, statusFilter, categoryFilter, projectFilter]);

  const handleExport = async (format: 'csv' | 'json' | 'sarif') => {
    try {
      setExportingFormat(format);
      const params = new URLSearchParams();
      params.set('format', format);
      if (riskFilter !== 'all') params.set('risk', riskFilter);
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (categoryFilter !== 'all') params.set('category', categoryFilter);
      if (projectFilter !== 'all') params.set('projectId', projectFilter);
      await downloadApiFile(`/changes/export?${params.toString()}`, `unbrekt-changes.${format}`);
      toast.success(`Exported ${format.toUpperCase()} drift report.`);
    } catch (err: any) {
      toast.error(err?.message || `Failed to export ${format.toUpperCase()} report.`);
    } finally {
      setExportingFormat(null);
    }
  };

  const { data, error, errorStatus, loading, reload } = useApi<ChangesResponse>(queryUrl);

  const setFilter = (key: string, value: string) => {
    const updated = new URLSearchParams(searchParams);
    if (value === 'all') {
      updated.delete(key);
    } else {
      updated.set(key, value);
    }
    setSearchParams(updated);
  };

  const filteredChanges = useMemo(() => {
    const list = data?.changes;
    if (!list) return [];
    if (!searchTerm.trim()) return list;
    const term = searchTerm.toLowerCase().trim();
    return list.filter(
      (c) =>
        c.dependencyId?.name.toLowerCase().includes(term) ||
        c.projectId?.name.toLowerCase().includes(term) ||
        c.changes.some(
          (item) =>
            item.tool.toLowerCase().includes(term) ||
            item.detail.toLowerCase().includes(term) ||
            (item.path && item.path.toLowerCase().includes(term)) ||
            (item.evidence && item.evidence.some((e) => e.toLowerCase().includes(term)))
        ) ||
        c.affectedAgents.some((a) => a.toLowerCase().includes(term))
    );
  }, [data, searchTerm]);

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Page Title */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-2 border-b border-[#DCD8CB]/70">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-[#0D0D0C] font-sans truncate">
              Changes &amp; Drift Feed
            </h1>
            {data && data.total > 0 && (
              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-full bg-[#0D0D0C] text-[#C8F031] whitespace-nowrap shrink-0">
                {data.total}
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-[#6B675C] mt-1 font-mono">
            Every schema drift, parameter mutation, and MCP tool-poisoning alert detected across your endpoints.
          </p>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 self-start lg:self-auto">
          {(['csv', 'json', 'sarif'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => handleExport(fmt)}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3 text-[11px] font-mono font-bold uppercase rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] hover:bg-[#F3F1EA] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="w-3 h-3 shrink-0" />
              <span>{exportingFormat === fmt ? '...' : fmt}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => reload()}
            className="inline-flex items-center justify-center gap-2 h-9 px-3.5 text-xs font-mono font-bold uppercase rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] hover:bg-[#F3F1EA] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white border border-[#DCD8CB] rounded-xl p-4 shadow-xs space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          {/* Search box */}
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-[#9A978B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by tool, JSON path, server, or agent..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]/40 text-[#0D0D0C] placeholder-[#9A978B] focus:outline-hidden focus:border-[#0D0D0C]"
            />
          </div>

          {/* Quick Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:flex xl:items-center gap-2 w-full xl:w-auto">
            {/* Project Filter */}
            {projects && projects.length > 0 && (
              <select
                value={projectFilter}
                onChange={(e) => setFilter('projectId', e.target.value)}
                className="text-xs font-mono px-3 py-2 rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden cursor-pointer w-full xl:w-auto min-w-[130px]"
              >
                <option value="all">All Projects</option>
                {projects.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}

            {/* Category Filter */}
            <select
              value={categoryFilter}
              onChange={(e) => setFilter('category', e.target.value)}
              className="text-xs font-mono px-3 py-2 rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden cursor-pointer w-full xl:w-auto min-w-[140px]"
            >
              <option value="all">All Categories</option>
              <option value="security">Security Poisoning</option>
              <option value="schema">Schema Drift</option>
              <option value="mixed">Mixed (Both)</option>
            </select>

            {/* Risk Filter */}
            <select
              value={riskFilter}
              onChange={(e) => setFilter('risk', e.target.value)}
              className="text-xs font-mono px-3 py-2 rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden cursor-pointer w-full xl:w-auto min-w-[130px]"
            >
              <option value="all">All Risk Levels</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>

            {/* Status Filter */}
            <select
              value={statusFilter}
              onChange={(e) => setFilter('status', e.target.value)}
              className="text-xs font-mono px-3 py-2 rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden cursor-pointer w-full xl:w-auto min-w-[130px]"
            >
              <option value="all">All Statuses</option>
              <option value="open">Open</option>
              <option value="acknowledged">Acknowledged</option>
              <option value="resolved">Resolved</option>
              <option value="muted">Muted</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      {loading && !data ? (
        <Spinner label="Loading drift events..." />
      ) : error ? (
        errorStatus === 403 || errorStatus === 404 || errorStatus === 400 ? (
          <div className="rounded-xl border border-[#D8341B]/30 bg-white p-8 text-center shadow-xs space-y-3">
            <div className="w-11 h-11 rounded-xl bg-[#FDE7E2] text-[#D8341B] flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div className="inline-block px-2.5 py-0.5 rounded bg-[#FDE7E2] text-[#D8341B] font-mono text-[11px] font-bold uppercase tracking-wider">
              {errorStatus === 403
                ? 'HTTP 403 · Access Forbidden'
                : errorStatus === 404
                ? 'HTTP 404 · Project Not Found'
                : 'HTTP 400 · Invalid Filter'}
            </div>
            <h2 className="font-sans font-bold text-lg uppercase text-[#0D0D0C] tracking-tight">
              {errorStatus === 403
                ? 'Unauthorized Project Access'
                : errorStatus === 404
                ? 'Requested Project Not Found'
                : 'Invalid Project Parameter'}
            </h2>
            <p className="font-mono text-xs text-[#6B675C] max-w-md mx-auto leading-relaxed">
              {error}
            </p>
            <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setSearchParams({});
                }}
                className="px-4 py-2 rounded-lg bg-[#0D0D0C] text-[#C8F031] text-xs font-mono font-bold uppercase tracking-wider hover:bg-[#2A2B31] transition-colors cursor-pointer"
              >
                Show My Projects Feed
              </button>
              <Link
                to="/app/projects"
                className="px-4 py-2 rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] text-xs font-mono font-bold hover:bg-[#F3F1EA] transition-colors"
              >
                Browse My Projects
              </Link>
            </div>
          </div>
        ) : (
          <ErrorBox message={error} onRetry={reload} />
        )
      ) : filteredChanges.length === 0 ? (
        <div className="rounded-xl border border-[#DCD8CB] bg-white p-12 text-center shadow-xs">
          <CheckCircle2 className="w-10 h-10 text-[#1F5A3A] mx-auto mb-3" />
          <h2 className="font-sans font-bold text-lg uppercase text-[#0D0D0C] tracking-tight">
            No changes found
          </h2>
          <p className="font-mono text-xs text-[#6B675C] max-w-md mx-auto mt-1 leading-relaxed">
            {searchTerm || riskFilter !== 'all' || statusFilter !== 'all' || categoryFilter !== 'all'
              ? 'No change records match your active search filters.'
              : 'All registered MCP tools match their baseline schemas and pass security checks.'}
          </p>
          {(searchTerm || riskFilter !== 'all' || statusFilter !== 'all' || categoryFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setSearchParams({});
              }}
              className="mt-4 px-3 py-1.5 rounded-lg border border-[#DCD8CB] text-xs font-mono font-bold text-[#0D0D0C] hover:bg-[#F3F1EA] cursor-pointer"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-[#DCD8CB] bg-white overflow-hidden shadow-xs divide-y divide-[#DCD8CB]">
          {filteredChanges.map((change) => {
            const firstChange = change.changes[0];
            const extraChangesCount = change.changes.length - 1;
            const hasSecurity = change.category === 'security' || change.category === 'mixed';

            return (
              <Link
                key={change._id}
                to={`/app/changes/${change._id}`}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#F3F1EA]/60 transition-colors group block"
              >
                <div className="space-y-2 flex-1 min-w-0">
                  {/* Row 1: Badges & Timestamps */}
                  <div className="flex flex-wrap items-center gap-2">
                    <RiskBadge risk={change.risk} />

                    {hasSecurity && (
                      <span className="text-[10px] font-mono uppercase font-bold px-2 py-0.5 rounded-full bg-[#D8341B] text-white whitespace-nowrap shrink-0">
                        {change.category === 'mixed' ? 'Security + Schema' : 'Security Poisoning'}
                      </span>
                    )}

                    <span className="text-xs font-mono font-bold text-[#0D0D0C] truncate max-w-[200px]" title={change.dependencyId?.name || 'MCP Server'}>
                      {change.dependencyId?.name || 'MCP Server'}
                    </span>

                    {change.projectId?.name && (
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#F3F1EA] text-[#6B675C] truncate max-w-[160px]" title={change.projectId.name}>
                        {change.projectId.name}
                      </span>
                    )}

                    {/* Status badge */}
                    <span
                      className={`text-[10px] font-mono uppercase font-bold px-2 py-0.5 rounded-full whitespace-nowrap shrink-0 ${
                        change.status === 'open'
                          ? 'bg-[#D8341B]/15 text-[#D8341B] border border-[#D8341B]/30'
                          : change.status === 'acknowledged'
                          ? 'bg-[#E56D00]/15 text-[#E56D00] border border-[#E56D00]/30'
                          : change.status === 'resolved'
                          ? 'bg-[#1F5A3A]/15 text-[#1F5A3A] border border-[#1F5A3A]/30'
                          : 'bg-[#9A978B]/20 text-[#6B675C]'
                      }`}
                    >
                      {change.status}
                    </span>

                    <span className="text-[11px] font-mono text-[#9A978B] ml-auto sm:ml-0 whitespace-nowrap shrink-0">
                      <TimeAgo date={change.createdAt} />
                    </span>
                  </div>

                  {/* Row 2: Detail message */}
                  <div className="text-xs font-mono text-[#33312C] leading-relaxed space-y-1">
                    {firstChange ? (
                      <>
                        <div>
                          <span className="font-bold text-[#0D0D0C] font-mono">
                            [{firstChange.category === 'security' ? 'SECURITY' : 'SCHEMA'} · {firstChange.severity.toUpperCase()}] {firstChange.tool}
                          </span>
                          : {firstChange.detail}
                          {extraChangesCount > 0 && (
                            <span className="text-[#6B675C] ml-1.5 font-semibold">
                              (+{extraChangesCount} more finding{extraChangesCount > 1 ? 's' : ''})
                            </span>
                          )}
                        </div>
                        {(firstChange.path || (firstChange.evidence && firstChange.evidence.length > 0)) && (
                          <div className="text-[11px] text-[#6B675C] truncate">
                            {firstChange.path && <span className="mr-3">Path: <code className="text-[#0D0D0C]">{firstChange.path}</code></span>}
                            {firstChange.evidence && firstChange.evidence.length > 0 && (
                              <span>Evidence: <code className="text-[#D8341B]">{firstChange.evidence[0]}</code></span>
                            )}
                          </div>
                        )}
                      </>
                    ) : (
                      change.category === 'security'
                        ? 'MCP tool security warning detected'
                        : 'Detected schema drift across MCP tool declarations'
                    )}
                  </div>

                  {/* Row 3: Affected Agents */}
                  {change.affectedAgents && change.affectedAgents.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="text-[10px] font-mono text-[#6B675C]">Affected Agents:</span>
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

                {/* Right Arrow Action */}
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <span className="text-xs font-mono font-bold text-[#6B675C] group-hover:text-[#0D0D0C] flex items-center gap-1">
                    Diff & Triage <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
