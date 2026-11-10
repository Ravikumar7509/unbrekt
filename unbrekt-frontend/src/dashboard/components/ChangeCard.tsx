import React, { useState } from 'react';
import { RiskBadge } from './RiskBadge';
import { tokenStore } from '../../shared/lib/api';
import { TimeAgo } from './TimeAgo';
import { ChevronDown, AlertTriangle, ShieldCheck, Bot, GitPullRequest, Sparkles, CheckCircle2 } from 'lucide-react';

export interface ChangeEventData {
  _id: string;
  projectId: string;
  dependencyId: any;
  risk: string;
  confidence: number;
  changes: Array<{
    type?: string;
    tool?: string;
    path?: string;
    message?: string;
    description?: string;
    severity?: string;
    [key: string]: any;
  }>;
  affectedAgents: string[];
  createdAt: string;
}

interface ChangeCardProps {
  change: ChangeEventData;
  onNavigateToAgents?: () => void;
}

export const ChangeCard: React.FC<ChangeCardProps> = ({ change, onNavigateToAgents }) => {
  const [expanded, setExpanded] = useState(false);
  const [prLoading, setPrLoading] = useState(false);
  const [prResult, setPrResult] = useState<{
    prUrl: string;
    prNumber: number;
    branchName: string;
    patchDiff: string;
  } | null>(null);

  const handleCreatePr = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setPrLoading(true);
    try {
      const res = await fetch(`/api/projects/${change.projectId}/changes/${change._id}/create-pr`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenStore.get() || ''}`,
          'Content-Type': 'application/json'
        }
      });
      if (res.ok) {
        const data = await res.json();
        setPrResult(data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setPrLoading(false);
    }
  };

  // Extract dependency name (populated object or fallback)
  const dependencyName =
    typeof change.dependencyId === 'object' && change.dependencyId?.name
      ? change.dependencyId.name
      : 'MCP Server';

  const confidencePercent = Math.round((change.confidence || 0.94) * 100);

  return (
    <div className="rounded-xl border border-[#DCD8CB] bg-white overflow-hidden shadow-xs hover:border-[#1F5A3A]/60 transition-colors">
      {/* Main Header Row */}
      <div
        onClick={() => setExpanded(!expanded)}
        className="p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 cursor-pointer select-none"
      >
        {/* Left: Risk badge, confidence, dependency and timestamp */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <RiskBadge risk={change.risk} />
            <span className="font-mono text-xs text-[#6B675C]">
              Confidence: {confidencePercent}%
            </span>
            <span className="text-[#DCD8CB]">·</span>
            <span className="font-mono text-xs font-bold text-[#0D0D0C]">
              {dependencyName}
            </span>
            <span className="text-[#DCD8CB]">·</span>
            <TimeAgo date={change.createdAt} />
          </div>

          <div className="text-sm font-semibold text-[#0D0D0C] font-mono">
            {change.changes?.length || 0} upstream schema change
            {change.changes?.length === 1 ? '' : 's'} recorded
          </div>
        </div>

        {/* Right: Blast radius / Affected agents & Accordion arrow */}
        <div className="flex items-center justify-between md:justify-end gap-4">
          <div className="flex items-center gap-1.5 flex-wrap">
            {change.affectedAgents && change.affectedAgents.length > 0 ? (
              change.affectedAgents.map((agent) => (
                <span
                  key={agent}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FDE7E2] text-[#D8341B] border border-[#D8341B]/30 font-mono text-[11px] font-bold uppercase tracking-wider"
                >
                  <Bot className="w-3 h-3" />
                  <span>{agent}</span>
                </span>
              ))
            ) : (
              <span className="text-xs text-[#9A978B] font-mono">
                No agents mapped ·{' '}
                {onNavigateToAgents && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onNavigateToAgents();
                    }}
                    className="text-[#1F5A3A] hover:underline font-semibold"
                  >
                    Map agents
                  </button>
                )}
              </span>
            )}
          </div>

          <ChevronDown
            className={`w-4 h-4 text-[#6B675C] transition-transform duration-200 shrink-0 ${
              expanded ? 'rotate-180' : ''
            }`}
          />
        </div>
      </div>

      {/* Expanded Accordion Details */}
      {expanded && (
        <div className="border-t border-[#DCD8CB] bg-[#F3F1EA]/40 p-5 sm:p-6 space-y-4 animate-in fade-in duration-150">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs uppercase tracking-wider text-[#6B675C] font-bold">
              Detected Schema Diffs ({change.changes?.length || 0})
            </span>
          </div>

          {/* List of changes */}
          <div className="space-y-2.5">
            {change.changes?.map((item, idx) => {
              const isBreaking =
                item.severity === 'breaking' ||
                item.type === 'breaking' ||
                change.risk === 'critical' ||
                change.risk === 'high';

              const message =
                item.message ||
                item.description ||
                `${item.tool ? `Tool "${item.tool}": ` : ''}${item.type || 'Parameter modified'}`;

              return (
                <div
                  key={idx}
                  className="rounded-lg border border-[#DCD8CB] bg-white p-3.5 flex items-start gap-3 text-xs font-mono"
                >
                  {isBreaking ? (
                    <AlertTriangle className="w-4 h-4 text-[#D8341B] shrink-0 mt-0.5" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-[#1F5A3A] shrink-0 mt-0.5" />
                  )}

                  <div className="grow space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.2 rounded border ${
                          isBreaking
                            ? 'bg-[#FDE7E2] text-[#D8341B] border-[#D8341B]/30'
                            : 'bg-[#E3EFE7] text-[#1F5A3A] border-[#1F5A3A]/30'
                        }`}
                      >
                        {isBreaking ? 'Breaking' : 'Non-breaking'}
                      </span>
                      {item.tool && (
                        <span className="font-bold text-[#0D0D0C]">
                          {item.tool}
                        </span>
                      )}
                    </div>
                    <p className="text-[#0D0D0C]/90 text-[12px] leading-relaxed">
                      {message}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Automated Remediation PR Action */}
          <div className="mt-4 pt-4 border-t border-[#DCD8CB] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#FAF9F5] p-3.5 rounded-lg">
            <div className="text-xs font-mono text-[#6B675C]">
              {prResult ? (
                <span className="text-[#1F5A3A] font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> Pull Request created: <code className="text-[#0D0D0C]">{prResult.branchName}</code>
                </span>
              ) : (
                <span>Remediate breaking change by generating an automated GitHub PR patch</span>
              )}
            </div>

            {prResult ? (
              <a
                href={
                  prResult.prUrl && /^https?:\/\//i.test(prResult.prUrl)
                    ? prResult.prUrl
                    : 'https://github.com'
                }
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0D0D0C] text-[#F3F1EA] hover:bg-[#C8F031] hover:text-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider transition-colors"
              >
                <GitPullRequest className="w-3.5 h-3.5" />
                <span>View PR #{prResult.prNumber} ↗</span>
              </a>
            ) : (
              <button
                type="button"
                disabled={prLoading}
                onClick={handleCreatePr}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider transition-colors disabled:opacity-50 cursor-pointer shadow-2xs"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#0D0D0C]" />
                <span>{prLoading ? 'Generating Patch...' : 'Generate PR Patch'}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
