import React, { useState } from 'react';
import { RiskBadge } from './RiskBadge';
import { api } from '../../shared/lib/api';
import { useToast } from '../../shared/ui/useToast';
import { TimeAgo } from './TimeAgo';
import { ChevronDown, AlertTriangle, ShieldAlert, ShieldCheck, Bot, GitPullRequest, Sparkles, CheckCircle2, Copy, Check } from 'lucide-react';

export interface ChangeEventData {
  _id: string;
  projectId: string | { _id: string; name?: string };
  dependencyId: any;
  risk: string;
  confidence: number;
  category?: 'schema' | 'security' | 'mixed';
  changes: Array<{
    kind?: string;
    category?: 'schema' | 'security';
    type?: string;
    tool?: string;
    path?: string;
    detail?: string;
    message?: string;
    description?: string;
    severity?: string;
    evidence?: string[];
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
  const toast = useToast();
  const [expanded, setExpanded] = useState(false);
  const [prLoading, setPrLoading] = useState(false);
  const [copiedPatch, setCopiedPatch] = useState(false);
  const [prResult, setPrResult] = useState<{
    prUrl: string;
    prNumber: number;
    branchName: string;
    patchDiff: string;
    simulated?: boolean;
  } | null>(null);

  const handleCreatePr = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (prLoading) return;
    const pid = typeof change.projectId === 'object' ? change.projectId._id : change.projectId;
    if (!pid) return;
    setPrLoading(true);
    try {
      const data = await api<{
        prUrl: string;
        prNumber: number;
        branchName: string;
        patchDiff: string;
        simulated?: boolean;
      }>(`/projects/${pid}/changes/${change._id}/create-pr`, {
        method: 'POST'
      });
      setPrResult(data);
      toast.success(data.simulated ? 'Remediation patch preview generated.' : `Pull Request #${data.prNumber} created.`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to generate remediation patch.');
    } finally {
      setPrLoading(false);
    }
  };

  const handleCopyPatch = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!prResult?.patchDiff) return;
    navigator.clipboard.writeText(prResult.patchDiff);
    setCopiedPatch(true);
    toast.success('Remediation patch copied.');
    setTimeout(() => setCopiedPatch(false), 2000);
  };

  // Extract dependency name (populated object or fallback)
  const dependencyName =
    typeof change.dependencyId === 'object' && change.dependencyId?.name
      ? change.dependencyId.name
      : 'MCP Server';

  const rawConfidence = typeof change.confidence === 'number' ? change.confidence : 0.94;
  const confidencePercent =
    rawConfidence <= 1
      ? Math.round(rawConfidence * 100)
      : Math.min(100, Math.round(rawConfidence));

  return (
    <div className="rounded-xl border border-[#DCD8CB] bg-white overflow-hidden shadow-xs hover:border-[#1F5A3A]/60 transition-colors">
      {/* Main Header Row */}
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setExpanded((prev) => !prev);
          }
        }}
        className="p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 cursor-pointer select-none focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#0D0D0C]"
      >
        {/* Left: Risk badge, confidence, dependency and timestamp */}
        <div className="space-y-2 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <RiskBadge risk={change.risk} />
            {(change.category === 'security' || change.category === 'mixed') && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#D8341B] text-white font-mono text-[10px] font-bold uppercase tracking-wider whitespace-nowrap shrink-0">
                <ShieldAlert className="w-3 h-3" />
                <span>{change.category === 'mixed' ? 'Security + Schema' : 'Security Poisoning'}</span>
              </span>
            )}
            <span className="font-mono text-xs text-[#6B675C] whitespace-nowrap">
              Confidence: {confidencePercent}%
            </span>
            <span className="text-[#DCD8CB]">·</span>
            <span className="font-mono text-xs font-bold text-[#0D0D0C] truncate max-w-[200px]" title={dependencyName}>
              {dependencyName}
            </span>
            <span className="text-[#DCD8CB]">·</span>
            <TimeAgo date={change.createdAt} />
          </div>

          <div className="text-sm font-semibold text-[#0D0D0C] font-mono truncate">
            {change.changes?.length || 0}{' '}
            {change.category === 'security'
              ? `tool security alert${change.changes?.length === 1 ? '' : 's'} detected`
              : change.category === 'mixed'
              ? `security & schema finding${change.changes?.length === 1 ? '' : 's'} detected`
              : `upstream schema change${change.changes?.length === 1 ? '' : 's'} recorded`}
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
              Detected Findings ({change.changes?.length || 0})
            </span>
          </div>

          {/* List of changes */}
          <div className="space-y-2.5">
            {change.changes?.map((item, idx) => {
              const isSecurity =
                item.category === 'security' || item.kind === 'tool_poisoning_suspected';
              const isHighOrCritical =
                item.severity === 'critical' ||
                item.severity === 'high' ||
                item.severity === 'breaking' ||
                item.type === 'breaking';

              const message =
                item.detail ||
                item.message ||
                item.description ||
                `${item.tool ? `Tool "${item.tool}": ` : ''}${item.kind || item.type || 'Parameter modified'}`;

              return (
                <div
                  key={idx}
                  className={`rounded-lg border bg-white p-3.5 flex items-start gap-3 text-xs font-mono ${
                    isSecurity ? 'border-[#D8341B]/45 bg-[#FFF9F8]' : 'border-[#DCD8CB]'
                  }`}
                >
                  {isSecurity ? (
                    <ShieldAlert className="w-4 h-4 text-[#D8341B] shrink-0 mt-0.5" />
                  ) : isHighOrCritical ? (
                    <AlertTriangle className="w-4 h-4 text-[#D8341B] shrink-0 mt-0.5" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-[#1F5A3A] shrink-0 mt-0.5" />
                  )}

                  <div className="grow space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.2 rounded border ${
                          isSecurity
                            ? 'bg-[#D8341B] text-white border-[#D8341B]'
                            : 'bg-[#F3F1EA] text-[#0D0D0C] border-[#DCD8CB]'
                        }`}
                      >
                        {isSecurity ? 'Security' : 'Schema'}
                      </span>
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.2 rounded border ${
                          isHighOrCritical
                            ? 'bg-[#FDE7E2] text-[#D8341B] border-[#D8341B]/30'
                            : 'bg-[#E3EFE7] text-[#1F5A3A] border-[#1F5A3A]/30'
                        }`}
                      >
                        {item.severity || (isHighOrCritical ? 'Breaking' : 'Non-breaking')}
                      </span>
                      {item.tool && (
                        <span className="font-bold text-[#0D0D0C]">
                          {item.tool}
                        </span>
                      )}
                      {item.path && (
                        <span className="text-[10px] text-[#6B675C] bg-[#F3F1EA] px-1.5 py-0.2 rounded border border-[#DCD8CB]/70 break-all">
                          {item.path}
                        </span>
                      )}
                    </div>
                    <p className="text-[#0D0D0C]/90 text-[12px] leading-relaxed">
                      {message}
                    </p>
                    {Array.isArray(item.evidence) && item.evidence.length > 0 && (
                      <div className="rounded bg-[#FAF9F5] border border-[#DCD8CB] px-2.5 py-1.5 text-[11px] text-[#6B675C] break-all">
                        <span className="font-bold text-[#D8341B] mr-1">Evidence:</span>
                        <span>{item.evidence.join(' · ')}</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Automated Remediation PR / Patch Action */}
          <div className="mt-4 pt-4 border-t border-[#DCD8CB] space-y-3 bg-[#FAF9F5] p-3.5 rounded-lg">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs font-mono text-[#6B675C]">
                {prResult ? (
                  prResult.simulated ? (
                    <span className="text-[#1F5A3A] font-bold flex flex-wrap items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Patch ready for branch</span>
                      <code className="text-[#0D0D0C] bg-white px-1.5 py-0.5 rounded border border-[#DCD8CB]">{prResult.branchName}</code>
                    </span>
                  ) : (
                    <span className="text-[#1F5A3A] font-bold flex flex-wrap items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Pull Request created:</span>
                      <code className="text-[#0D0D0C]">{prResult.branchName}</code>
                    </span>
                  )
                ) : (
                  <span>
                    {change.category === 'security'
                      ? 'Audit or quarantine flagged tools and generate a unified snapshot patch'
                      : 'Remediate breaking change by generating a unified contract diff patch'}
                  </span>
                )}
              </div>

              {prResult ? (
                !prResult.simulated && prResult.prUrl && /^https?:\/\//i.test(prResult.prUrl) ? (
                  <a
                    href={prResult.prUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0D0D0C] text-[#F3F1EA] hover:bg-[#C8F031] hover:text-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider transition-colors self-start sm:self-auto whitespace-nowrap shrink-0"
                  >
                    <GitPullRequest className="w-3.5 h-3.5" />
                    <span>View PR #{prResult.prNumber} ↗</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={handleCopyPatch}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0D0D0C] text-[#C8F031] hover:bg-[#2A2B31] font-mono text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer self-start sm:self-auto whitespace-nowrap shrink-0"
                  >
                    {copiedPatch ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedPatch ? 'Copied Patch' : 'Copy Patch Diff'}</span>
                  </button>
                )
              ) : (
                <button
                  type="button"
                  disabled={prLoading}
                  onClick={handleCreatePr}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider transition-colors disabled:opacity-50 cursor-pointer shadow-2xs self-start sm:self-auto whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#0D0D0C]" />
                  <span>{prLoading ? 'Generating Patch...' : 'Generate PR Patch'}</span>
                </button>
              )}
            </div>

            {prResult?.patchDiff && (
              <div className="space-y-1.5">
                <pre className="rounded-lg bg-[#0D0D0C] text-[#C9C6BA] p-3 font-mono text-[11px] overflow-x-auto leading-relaxed border border-[#2A2B31]">
                  <code>{prResult.patchDiff}</code>
                </pre>
                {prResult.simulated && (
                  <p className="text-[11px] font-mono text-[#6B675C]">
                    Preview patch generated. Connect a repository &amp; GitHub token on the server to open PRs automatically.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
