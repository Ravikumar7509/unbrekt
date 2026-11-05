import { useState } from 'react';
import { useApi } from '../hooks/useApi';
import { ChangeCard, type ChangeEventData } from '../components/ChangeCard';
import { EmptyState } from '../components/EmptyState';
import { ErrorBox } from '../components/ErrorBox';
import { Spinner } from '../components/Spinner';
import { GitCompare } from 'lucide-react';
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

  const filterOptions = [
    { label: 'All Risks', value: 'all' },
    { label: 'Critical', value: 'critical' },
    { label: 'High', value: 'high' },
    { label: 'Medium', value: 'medium' },
    { label: 'Low', value: 'low' }
  ];

  const filteredChanges = (changes || []).filter((item) => {
    if (filterRisk === 'all') return true;
    return item.risk?.toLowerCase() === filterRisk.toLowerCase();
  });

  return (
    <div className="space-y-6">
      {/* Top Header & Filter Bar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold font-sans uppercase tracking-tight text-[#0D0D0C]">
            Detected Changes & Drift
          </h2>
          <p className="text-xs text-[#6B675C] font-mono mt-0.5">
            Audit history of tool schema modifications, additions, and removals.
          </p>
        </div>

        {/* Filter Pills */}
        <div className="flex items-center gap-1.5 bg-white p-1 rounded-lg border border-[#DCD8CB] overflow-x-auto max-w-full w-fit self-start xl:self-auto shrink-0">
          {filterOptions.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setFilterRisk(opt.value)}
              className={`px-3 py-1.5 rounded-md font-mono text-xs uppercase tracking-wider font-semibold transition-colors cursor-pointer shrink-0 ${
                filterRisk === opt.value
                  ? 'bg-[#0D0D0C] text-[#C8F031]'
                  : 'text-[#6B675C] hover:text-[#0D0D0C]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Content Area */}
      {loading && !changes ? (
        <Spinner label="Loading change history..." />
      ) : error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : !changes || changes.length === 0 ? (
        <EmptyState
          icon={GitCompare}
          title="No Upstream Changes Detected"
          description={`Your registered MCP servers are currently matching their baseline snapshots. When an upstream parameter, tool, or version changes, ${siteConfig.name} will log the diff here.`}
        />
      ) : filteredChanges.length === 0 ? (
        <div className="rounded-xl border border-[#DCD8CB] bg-white p-8 text-center text-xs font-mono text-[#6B675C]">
          No recorded change events match the "{filterRisk.toUpperCase()}" risk filter.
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
  );
}
