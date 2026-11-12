import { useState, useMemo } from 'react';
import { useApi } from '../hooks/useApi';
import { ChangeCard, type ChangeEventData } from '../components/ChangeCard';
import { ErrorBox } from '../components/ErrorBox';
import { Spinner } from '../components/Spinner';
import { ShieldCheck, CheckCircle2 } from 'lucide-react';
import { siteConfig } from '../../config/site';

interface ChangesTabProps {
  projectId: string;
  onNavigateToAgents?: () => void;
}

export default function ChangesTab({ projectId, onNavigateToAgents }: ChangesTabProps) {
  const { data: changes, error, loading, reload } = useApi<ChangeEventData[]>(
    `/projects/${projectId}/changes`
  );

  const [filterRisk, setFilterRisk] = useState<string>('all');
  const [filterCategory, setFilterCategory] = useState<'all' | 'security' | 'schema'>('all');

  // Compute risk category counts for filter buttons
  const riskCounts = useMemo(() => {
    const list = changes || [];
    return {
      all: list.length,
      critical: list.filter((c) => c.risk?.toLowerCase() === 'critical').length,
      high: list.filter((c) => c.risk?.toLowerCase() === 'high').length,
      medium: list.filter((c) => c.risk?.toLowerCase() === 'medium').length,
      low: list.filter((c) => c.risk?.toLowerCase() === 'low').length
    };
  }, [changes]);

  const securityCount = useMemo(
    () => (changes || []).filter((c) => c.category === 'security' || c.category === 'mixed').length,
    [changes]
  );

  const filterOptions = [
    { label: 'All', value: 'all', count: riskCounts.all },
    { label: 'Critical', value: 'critical', count: riskCounts.critical },
    { label: 'High', value: 'high', count: riskCounts.high },
    { label: 'Medium', value: 'medium', count: riskCounts.medium },
    { label: 'Low', value: 'low', count: riskCounts.low }
  ];

  const filteredChanges = (changes || []).filter((item) => {
    const matchesRisk = filterRisk === 'all' || item.risk?.toLowerCase() === filterRisk.toLowerCase();
    const matchesCategory =
      filterCategory === 'all'
        ? true
        : filterCategory === 'security'
        ? item.category === 'security' || item.category === 'mixed'
        : item.category === 'schema' || !item.category;
    return matchesRisk && matchesCategory;
  });

  const hasNoChanges = !changes || changes.length === 0;

  return (
    <div className="space-y-6">
      {/* Top Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#DCD8CB]/70">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg sm:text-xl font-bold font-sans uppercase tracking-tight text-[#0D0D0C]">
            Detected Changes &amp; Drift
          </h2>
          <p className="text-xs text-[#6B675C] font-mono mt-0.5">
            Audit history of tool schema modifications, additions, and removals.
          </p>
        </div>

        {/* Live Monitoring Indicator */}
        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold bg-[#E3EFE7] text-[#1F5A3A] border border-[#1F5A3A]/20 whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-[#1F5A3A] animate-pulse" />
            <span>Live Monitoring</span>
          </span>
        </div>
      </div>

      {/* Main Content Area */}
      {loading && !changes ? (
        <Spinner label="Loading change history..." />
      ) : error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : hasNoChanges ? (
        /* Zero-Changes Cohesive Hero State (No floating pill bar!) */
        <div className="rounded-2xl border border-[#DCD8CB] bg-white p-8 sm:p-12 text-center shadow-xs space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#E3EFE7] border border-[#1F5A3A]/20 flex items-center justify-center mx-auto text-[#1F5A3A] shadow-2xs">
            <ShieldCheck className="w-7 h-7" />
          </div>

          <div className="max-w-md mx-auto space-y-1.5">
            <h3 className="font-extrabold text-base uppercase tracking-tight text-[#0D0D0C] font-sans">
              No Upstream Changes Detected
            </h3>
            <p className="text-xs text-[#6B675C] font-mono leading-relaxed">
              All registered MCP tools and schema definitions match their baseline snapshots. When an upstream parameter, tool, or version changes, {siteConfig.name} will capture and log the audit diff here.
            </p>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-center gap-2 text-[11px] font-mono text-[#6B675C]">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#F3F1EA] border border-[#DCD8CB]/60">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#1F5A3A]" />
              <span className="font-bold text-[#0D0D0C]">Contract Fidelity: 100%</span>
            </span>
            <span className="text-[#DCD8CB] hidden sm:inline">·</span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#F3F1EA] border border-[#DCD8CB]/60">
              <span>Active Schema Drifts:</span>
              <span className="font-bold text-[#0D0D0C]">0</span>
            </span>
          </div>
        </div>
      ) : (
        /* Changes List with Integrated Filter Header */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Risk Filter Bar */}
            <div className="flex flex-wrap items-center gap-1.5 p-1 bg-white rounded-xl border border-[#DCD8CB] shadow-2xs max-w-full">
              {filterOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setFilterRisk(opt.value)}
                  className={`px-3 py-1.5 rounded-lg font-mono text-xs uppercase tracking-wider font-semibold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                    filterRisk === opt.value
                      ? 'bg-[#0D0D0C] text-[#C8F031] shadow-2xs'
                      : 'text-[#6B675C] hover:text-[#0D0D0C] hover:bg-[#F3F1EA]'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                      filterRisk === opt.value
                        ? 'bg-[#C8F031]/20 text-[#C8F031]'
                        : 'bg-[#ECE9DF] text-[#6B675C]'
                    }`}
                  >
                    {opt.count}
                  </span>
                </button>
              ))}
            </div>

            {/* Category Filter Bar */}
            <div className="flex flex-wrap items-center gap-1.5 p-1 bg-white rounded-xl border border-[#DCD8CB] shadow-2xs max-w-full">
              {(['all', 'security', 'schema'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFilterCategory(cat)}
                  className={`px-3 py-1.5 rounded-lg font-mono text-xs uppercase tracking-wider font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    filterCategory === cat
                      ? cat === 'security'
                        ? 'bg-[#D8341B] text-white shadow-2xs'
                        : 'bg-[#0D0D0C] text-[#C8F031] shadow-2xs'
                      : 'text-[#6B675C] hover:text-[#0D0D0C] hover:bg-[#F3F1EA]'
                  }`}
                >
                  {cat === 'all' ? 'All Types' : cat === 'security' ? `Security (${securityCount})` : 'Schema'}
                </button>
              ))}
            </div>
          </div>

          {filteredChanges.length === 0 ? (
            <div className="rounded-xl border border-[#DCD8CB] bg-white p-8 text-center text-xs font-mono text-[#6B675C] space-y-2">
              <p>No recorded events match your active risk and category filters.</p>
              <button
                type="button"
                onClick={() => {
                  setFilterRisk('all');
                  setFilterCategory('all');
                }}
                className="text-[#1F5A3A] font-bold underline cursor-pointer"
              >
                Show All Changes
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredChanges.map((change) => (
                <ChangeCard
                  key={change._id}
                  change={change}
                  onNavigateToAgents={onNavigateToAgents}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
