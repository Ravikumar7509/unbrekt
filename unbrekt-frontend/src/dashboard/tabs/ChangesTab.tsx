import { useState, useMemo } from 'react';
import { useApi } from '../hooks/useApi';
import { ChangeCard, type ChangeEventData } from '../components/ChangeCard';
import { ErrorBox } from '../components/ErrorBox';
import { Spinner } from '../components/Spinner';
import { ShieldCheck } from 'lucide-react';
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
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#DCD8CB]/70">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg sm:text-xl font-extrabold font-sans text-[#0D0D0C]">
            Detected Changes
          </h2>
          <p className="text-xs sm:text-sm text-[#6B675C] mt-0.5">
            History of schema updates, breaking changes, and security alerts for this project.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#E3EFE7] text-[#1F5A3A] whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-[#1F5A3A] animate-pulse" />
            <span>Monitoring Active</span>
          </span>
        </div>
      </div>

      {/* Main Content Area */}
      {loading && !changes ? (
        <Spinner label="Loading changes..." />
      ) : error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : hasNoChanges ? (
        <div className="rounded-2xl border border-[#DCD8CB] bg-[#FAF9F5] p-8 sm:p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#E3EFE7] flex items-center justify-center mx-auto text-[#1F5A3A]">
            <ShieldCheck className="w-6 h-6" />
          </div>

          <div className="max-w-md mx-auto space-y-1.5">
            <h3 className="font-bold text-base text-[#0D0D0C] font-sans">
              Everything matches its baseline
            </h3>
            <p className="text-xs sm:text-sm text-[#6B675C] leading-relaxed">
              Whenever an endpoint parameter, description, or schema changes, {siteConfig.name} will show the exact diff and affected agents here.
            </p>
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
