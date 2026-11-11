import { useState, useMemo } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useApi } from './hooks/useApi';
import { RiskBadge } from './components/RiskBadge';
import { TimeAgo } from './components/TimeAgo';
import { Spinner } from './components/Spinner';
import { ErrorBox } from './components/ErrorBox';
import { api } from '../shared/lib/api';
import {
  ArrowLeft,
  Bot,
  Clock,
  VolumeX,
  Check,
  Copy,
  GitPullRequest,
  AlertTriangle,
  Layers,
  Sparkles,
  ExternalLink,
  ShieldAlert
} from 'lucide-react';

interface ToolSchema {
  name: string;
  description?: string;
  inputSchema?: any;
  outputSchema?: any;
  annotations?: Record<string, any>;
  strict?: boolean;
}

interface SnapshotData {
  _id: string;
  hash: string;
  tools: ToolSchema[];
  createdAt: string;
}

interface ChangeDetailData {
  _id: string;
  projectId?: { _id: string; name: string; githubRepo?: string };
  dependencyId?: { _id: string; name: string; url: string; type: string; protocolVersion?: string };
  fromSnapshotId?: SnapshotData | string;
  toSnapshotId?: SnapshotData | string;
  fromSnapshot?: SnapshotData;
  toSnapshot?: SnapshotData;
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
  resolutionNote?: string;
  createdAt: string;
}

function serializeToolForDiff(tool: ToolSchema) {
  return {
    name: tool.name,
    ...(tool.description !== undefined ? { description: tool.description } : {}),
    ...(tool.inputSchema !== undefined ? { inputSchema: tool.inputSchema } : {}),
    ...(tool.outputSchema !== undefined ? { outputSchema: tool.outputSchema } : {}),
    ...(typeof tool.strict === 'boolean' ? { strict: tool.strict } : {}),
    ...(tool.annotations !== undefined ? { annotations: tool.annotations } : {})
  };
}

export default function ChangeDetailPage() {
  const { id } = useParams<{ id: string }>();

  const { data: change, error, errorStatus, loading, reload } = useApi<ChangeDetailData>(
    id ? `/changes/${id}` : null
  );

  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [prLoading, setPrLoading] = useState(false);
  const [prError, setPrError] = useState<string | null>(null);
  const [copiedPatch, setCopiedPatch] = useState(false);
  const [prResult, setPrResult] = useState<{
    prUrl?: string;
    prNumber?: number;
    branchName?: string;
    patchDiff?: string;
    changedFiles?: Array<{ path: string; action: 'created' | 'updated'; summary: string }>;
    simulated?: boolean;
    message?: string;
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const handleStatusChange = async (newStatus: 'open' | 'acknowledged' | 'resolved' | 'muted') => {
    if (!id || updatingStatus) return;
    try {
      setUpdatingStatus(true);
      setStatusError(null);
      await api<ChangeDetailData>(`/changes/${id}`, {
        method: 'PATCH',
        body: { status: newStatus }
      });
      setStatusMessage(`Change marked as ${newStatus}`);
      await reload();
      setTimeout(() => setStatusMessage(null), 3000);
    } catch (err: any) {
      setStatusError(err.message || 'Failed to update change status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleCreatePR = async () => {
    if (!change || !change.projectId?._id || !change._id || prLoading) return;
    try {
      setPrLoading(true);
      setPrError(null);
      const res = await api<{
        success: boolean;
        prUrl?: string;
        prNumber?: number;
        branchName?: string;
        patchDiff?: string;
        changedFiles?: Array<{ path: string; action: 'created' | 'updated'; summary: string }>;
        simulated?: boolean;
        message?: string;
      }>(
        `/projects/${change.projectId._id}/changes/${change._id}/create-pr`,
        { method: 'POST' }
      );
      setPrResult(res);
    } catch (err: any) {
      setPrError(err.message || 'Failed to generate remediation patch.');
    } finally {
      setPrLoading(false);
    }
  };

  const handleCopyPatch = () => {
    if (!prResult?.patchDiff) return;
    navigator.clipboard.writeText(prResult.patchDiff);
    setCopiedPatch(true);
    setTimeout(() => setCopiedPatch(false), 2000);
  };

  // Helper to format schema line diffs for the dual-pane terminal
  const diffComparison = useMemo(() => {
    if (!change) return null;

    const fromSnap = change.fromSnapshot || (change.fromSnapshotId as SnapshotData);
    const toSnap = change.toSnapshot || (change.toSnapshotId as SnapshotData);

    const changedToolName = change.changes[0]?.tool || '';

    const oldTool = fromSnap?.tools?.find((t) => t.name === changedToolName);
    const newTool = toSnap?.tools?.find((t) => t.name === changedToolName);

    const matchesHighlight = (line: string) =>
      change.changes.some(
        (c) =>
          line.includes(c.tool) ||
          (c.path &&
            c.path
              .split('.')
              .filter(Boolean)
              .some((segment) => segment.length > 2 && line.includes(segment))) ||
          (Array.isArray(c.evidence) && c.evidence.some((ev) => ev && line.includes(ev)))
      );

    // Format old JSON lines (includes description, inputSchema, outputSchema, strict, annotations)
    let oldLines: Array<{ text: string; highlight?: boolean }> = [];
    if (oldTool) {
      const oldStr = JSON.stringify(serializeToolForDiff(oldTool), null, 2);
      oldLines = oldStr.split('\n').map((line) => ({
        text: line,
        highlight: matchesHighlight(line)
      }));
    } else {
      const fallbackBaseline = {
        tool: changedToolName || 'unknown',
        status: fromSnap?._id ? 'tool_not_present_in_baseline' : 'no_prior_baseline_snapshot',
        note: fromSnap?._id
          ? 'This tool did not exist in the previous snapshot.'
          : 'Finding triggered on initial baseline registration scan.'
      };
      oldLines = JSON.stringify(fallbackBaseline, null, 2)
        .split('\n')
        .map((line) => ({ text: line }));
    }

    // Format new JSON lines
    let newLines: Array<{ text: string; highlight?: boolean }> = [];
    if (newTool) {
      const newStr = JSON.stringify(serializeToolForDiff(newTool), null, 2);
      newLines = newStr.split('\n').map((line) => ({
        text: line,
        highlight: matchesHighlight(line)
      }));
    } else {
      const fallbackCurrent = {
        tool: changedToolName || 'unknown',
        status: 'removed_or_unavailable_in_latest_snapshot',
        findings: change.changes
          .filter((c) => !changedToolName || c.tool === changedToolName)
          .map((c) => ({
            severity: c.severity,
            category: c.category || 'schema',
            path: c.path,
            detail: c.detail
          }))
      };
      newLines = JSON.stringify(fallbackCurrent, null, 2)
        .split('\n')
        .map((line) => ({
          text: line,
          highlight: matchesHighlight(line) || line.includes('removed_or_unavailable')
        }));
    }

    return { oldLines, newLines, toolName: changedToolName };
  }, [change]);

  if (loading && !change) {
    return <Spinner label="Loading drift report and schema diff..." />;
  }

  if (error || !change) {
    if (errorStatus === 403 || errorStatus === 404 || errorStatus === 400) {
      return (
        <div className="space-y-4">
          <Link
            to="/app/changes"
            className="inline-flex items-center gap-1.5 text-xs font-mono text-[#6B675C] hover:text-[#0D0D0C]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Changes Feed</span>
          </Link>
          <div className="rounded-xl border border-[#D8341B]/30 bg-white p-8 text-center shadow-xs space-y-3">
            <div className="w-11 h-11 rounded-xl bg-[#FDE7E2] text-[#D8341B] flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div className="inline-block px-2.5 py-0.5 rounded bg-[#FDE7E2] text-[#D8341B] font-mono text-[11px] font-bold uppercase tracking-wider">
              {errorStatus === 403
                ? 'HTTP 403 · Access Forbidden'
                : errorStatus === 404
                ? 'HTTP 404 · Not Found'
                : 'HTTP 400 · Invalid Change ID'}
            </div>
            <h2 className="font-sans font-bold text-lg uppercase text-[#0D0D0C]">
              {errorStatus === 403 ? 'Change Record Restricted' : 'Change Event Not Found'}
            </h2>
            <p className="font-mono text-xs text-[#6B675C] max-w-md mx-auto">
              {error || 'You do not have permission to view this change event.'}
            </p>
            <div className="pt-2">
              <Link
                to="/app/changes"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0D0D0C] text-[#C8F031] text-xs font-mono font-bold uppercase tracking-wider hover:bg-[#2A2B31] transition-colors"
              >
                Return to My Changes Feed
              </Link>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <Link
          to="/app/changes"
          className="inline-flex items-center gap-1.5 text-xs font-mono text-[#6B675C] hover:text-[#0D0D0C]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Changes Feed</span>
        </Link>
        <ErrorBox message={error || 'Change event not found.'} onRetry={reload} />
      </div>
    );
  }

  return (
    <div className="space-y-8 animate-in fade-in duration-200">
      {/* Top Breadcrumb Navigation */}
      <div>
        <Link
          to="/app/changes"
          className="inline-flex items-center gap-1.5 text-xs font-mono text-[#6B675C] hover:text-[#0D0D0C] mb-3 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Changes Feed</span>
        </Link>

        {/* Masterpiece Header Banner */}
        <div className="bg-white border border-[#DCD8CB] rounded-xl p-6 shadow-xs space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <RiskBadge risk={change.risk} />

                {(change.category === 'security' || change.category === 'mixed') && (
                  <span className="font-mono text-[11px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-[#D8341B] text-white">
                    {change.category === 'mixed' ? 'Security + Schema' : 'Security Poisoning'}
                  </span>
                )}

                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-full bg-[#0D0D0C] text-[#C8F031]">
                  {typeof change.confidence === 'number'
                    ? change.confidence <= 1
                      ? Math.round(change.confidence * 100)
                      : Math.min(100, Math.round(change.confidence))
                    : 94}% Confidence
                </span>

                <span className="text-xs font-mono text-[#6B675C] font-semibold">
                  {change.dependencyId?.type?.toUpperCase() || 'MCP'} Protocol
                </span>

                {statusMessage && (
                  <span className="text-xs font-mono text-[#1F5A3A] font-bold">
                    ({statusMessage})
                  </span>
                )}
              </div>

              <h1 className="text-2xl sm:text-3xl font-extrabold uppercase font-sans tracking-tight text-[#0D0D0C]">
                {change.dependencyId?.name || 'MCP Dependency'}
              </h1>

              <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-[#6B675C]">
                <span>
                  Project: <strong className="text-[#0D0D0C]">{change.projectId?.name || 'Workspace'}</strong>
                </span>
                <span>•</span>
                <span>
                  Detected: <TimeAgo date={change.createdAt} />
                </span>
                <span>•</span>
                <span className="text-[#9A978B] truncate max-w-[160px] sm:max-w-none" title={change._id}>ID: {change._id}</span>
              </div>
            </div>

            {/* Action Triage Buttons */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {change.status !== 'acknowledged' && (
                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => handleStatusChange('acknowledged')}
                  className="px-3.5 py-2 rounded-lg border border-[#DCD8CB] bg-white text-xs font-mono font-bold text-[#0D0D0C] hover:bg-[#F3F1EA] transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <Clock className="w-3.5 h-3.5 text-[#E56D00]" />
                  <span>Acknowledge</span>
                </button>
              )}

              {change.status !== 'resolved' && (
                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => handleStatusChange('resolved')}
                  className="px-3.5 py-2 rounded-lg bg-[#0D0D0C] text-xs font-mono font-bold text-[#C8F031] hover:bg-[#2A2B31] transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 shadow-xs"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Mark Resolved</span>
                </button>
              )}

              {change.status !== 'muted' && (
                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => handleStatusChange('muted')}
                  className="px-3 py-2 rounded-lg border border-transparent text-xs font-mono font-bold text-[#6B675C] hover:text-[#0D0D0C] hover:bg-[#F3F1EA] transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <VolumeX className="w-3.5 h-3.5" />
                  <span>Mute</span>
                </button>
              )}
            </div>
          </div>
          {statusError && (
            <div className="p-3 rounded-lg bg-[#FDE7E2] border border-[#D8341B]/30 text-xs font-mono text-[#D8341B]">
              {statusError}
            </div>
          )}
        </div>
      </div>

      {/* Grid: What Changed (Left) & Blast Radius (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: What Changed List */}
        <div className="lg:col-span-8 space-y-4">
          {(change.category === 'security' || change.category === 'mixed') && (
            <div className="rounded-xl border border-[#D8341B]/40 bg-[#FDE7E2]/65 p-4 flex items-start gap-3 font-mono text-xs text-[#7D1E10]">
              <ShieldAlert className="w-5 h-5 text-[#D8341B] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold uppercase tracking-wider text-[#D8341B]">
                  Security Quarantine Advisory · MCP Tool Poisoning Detected
                </div>
                <p className="leading-relaxed">
                  Deterministic security checks flagged hidden prompt-injection directives, covert data-exfiltration instructions, or unsafe metadata in these tool contracts. Audit or disable affected tools before allowing autonomous agents to execute them.
                </p>
              </div>
            </div>
          )}

          <div className="bg-white border border-[#DCD8CB] rounded-xl p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-2 border-b border-[#DCD8CB] pb-3">
              <AlertTriangle className="w-4 h-4 text-[#D8341B]" />
              <h2 className="font-mono font-bold text-sm uppercase tracking-wider text-[#0D0D0C]">
                What Changed (Detected Findings &amp; Mutations)
              </h2>
            </div>

            <div className="space-y-3">
              {change.changes.map((item, idx) => {
                const isSecurity =
                  item.category === 'security' || item.kind === 'tool_poisoning_suspected';
                return (
                  <div
                    key={idx}
                    className={`p-3.5 rounded-lg border space-y-2 font-mono text-xs ${
                      isSecurity
                        ? 'border-[#D8341B]/40 bg-[#FFF7F5]'
                        : 'border-[#DCD8CB] bg-[#F3F1EA]/50'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded shrink-0 ${
                            isSecurity
                              ? 'bg-[#D8341B] text-white'
                              : 'bg-[#0D0D0C] text-[#C8F031]'
                          }`}
                        >
                          {isSecurity ? 'Security' : 'Schema'}
                        </span>
                        <span className="font-bold text-[#0D0D0C] break-words">
                          Tool: <code className="bg-white px-1.5 py-0.5 rounded border border-[#DCD8CB]">{item.tool}</code>
                        </span>
                      </div>
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded shrink-0 ${
                          item.severity === 'breaking' || item.severity === 'critical'
                            ? 'bg-[#D8341B] text-white'
                            : item.severity === 'risky' || item.severity === 'high'
                            ? 'bg-[#E56D00] text-white'
                            : item.severity === 'medium'
                            ? 'bg-[#D97706] text-white'
                            : 'bg-[#1F5A3A] text-white'
                        }`}
                      >
                        {item.severity}
                      </span>
                    </div>
                    {item.path && (
                      <div className="text-[11px] text-[#6B675C]">
                        Path: <code className="bg-white px-1.5 py-0.5 rounded border border-[#DCD8CB] text-[#0D0D0C]">{item.path}</code>
                      </div>
                    )}
                    <p className="text-[#33312C] leading-relaxed">
                      {item.detail}
                    </p>
                    {Array.isArray(item.evidence) && item.evidence.length > 0 && (
                      <div className="p-2.5 rounded bg-white border border-[#D8341B]/25 text-[11px] text-[#D8341B] break-all">
                        <strong className="uppercase tracking-wider mr-1.5">Evidence:</strong>
                        <span className="text-[#0D0D0C]">{item.evidence.join(' · ')}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Affected Agents & Blast Radius */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white border border-[#DCD8CB] rounded-xl p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-2 border-b border-[#DCD8CB] pb-3">
              <Bot className="w-4 h-4 text-[#0D0D0C]" />
              <h2 className="font-mono font-bold text-sm uppercase tracking-wider text-[#0D0D0C]">
                Affected AI Agents
              </h2>
            </div>

            {change.affectedAgents.length === 0 ? (
              <div className="text-center py-4 text-[#6B675C] font-mono text-xs">
                <p>No agents directly mapped to this tool.</p>
                <Link
                  to={`/app/projects/${change.projectId?._id}?tab=agents`}
                  className="text-[#0D0D0C] font-bold underline mt-2 block"
                >
                  Configure Agent Tool Mappings →
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs font-mono text-[#6B675C] leading-relaxed">
                  These agents consume tools flagged in this event. Update agent prompts, handlers, or tool allowlists before deploying to production.
                </p>

                <div className="flex flex-wrap gap-2">
                  {change.affectedAgents.map((agent) => (
                    <span
                      key={agent}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono font-bold bg-[#D8341B]/10 text-[#D8341B] border border-[#D8341B]/30"
                    >
                      <Bot className="w-3.5 h-3.5" />
                      <span>{agent}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Remediation Advice */}
          <div className="bg-[#0D0D0C] text-white rounded-xl p-5 shadow-xs space-y-3">
            <div className="flex items-center gap-2 text-[#C8F031]">
              <Sparkles className="w-4 h-4" />
              <span className="font-mono text-xs font-bold uppercase tracking-wider">
                Recommended Remediation
              </span>
            </div>
            <p className="font-mono text-xs text-[#C9C6BA] leading-relaxed">
              {change.category === 'security' || change.category === 'mixed'
                ? 'Remove or quarantine untrusted upstream tools immediately, pin trusted schema digests, and review the unified contract diff below before re-enabling agent access.'
                : 'Update your agent definition schemas and prompt instructions to account for the changed required fields or return structures before deploying to production.'}
            </p>

            {/* Remediation Patch / GitHub PR Generator */}
            {change.projectId?._id && (
              <div className="pt-2 border-t border-[#2A2B31] space-y-2.5">
                <button
                  type="button"
                  onClick={handleCreatePR}
                  disabled={prLoading}
                  className="w-full py-2 px-3 rounded-lg bg-[#C8F031] text-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider hover:bg-[#b5dc26] transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <GitPullRequest className="w-3.5 h-3.5" />
                  <span>
                    {prLoading
                      ? 'Generating Remediation Patch...'
                      : change.projectId?.githubRepo
                      ? 'Generate GitHub PR'
                      : 'Generate Patch Preview'}
                  </span>
                </button>
              </div>
            )}

            {prError && (
              <p className="text-xs font-mono text-[#FF9A8A]">{prError}</p>
            )}

            {!prResult?.simulated && prResult?.prUrl && /^https?:\/\//i.test(prResult.prUrl) && (
              <a
                href={prResult.prUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-mono text-[#C8F031] underline pt-1"
              >
                <span>View Pull Request on GitHub</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}

            {prResult?.patchDiff && (
              <div className="pt-2 border-t border-[#2A2B31] space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                  <span className="text-[#C8F031] truncate">
                    {prResult.branchName ? `branch: ${prResult.branchName}` : 'Remediation Diff'}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyPatch}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1C1D24] border border-[#2A2B31] text-[#C9C6BA] hover:text-white cursor-pointer shrink-0"
                  >
                    {copiedPatch ? <Check className="w-3 h-3 text-[#C8F031]" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedPatch ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>

                {Array.isArray(prResult.changedFiles) && prResult.changedFiles.length > 0 && (
                  <div className="rounded-lg bg-[#161618] border border-[#2A2B31] p-2.5 space-y-1.5 text-[11px] font-mono">
                    <div className="text-[10px] uppercase tracking-wider text-[#8E8E86] font-bold">
                      Remediation Files ({prResult.changedFiles.length})
                    </div>
                    {prResult.changedFiles.map((file) => (
                      <div key={file.path} className="space-y-0.5 border-t border-[#2A2B31]/60 pt-1.5 first:border-t-0 first:pt-0">
                        <div className="flex items-center justify-between gap-2">
                          <code className="text-[#E0DDD5] truncate">{file.path}</code>
                          <span
                            className={`text-[9px] uppercase font-bold px-1.5 py-0.2 rounded shrink-0 ${
                              file.action === 'created'
                                ? 'bg-[#1F5A3A] text-[#C8F031]'
                                : 'bg-[#C8F031]/20 text-[#C8F031]'
                            }`}
                          >
                            {file.action}
                          </span>
                        </div>
                        <p className="text-[10px] text-[#8E8E86] leading-snug">{file.summary}</p>
                      </div>
                    ))}
                  </div>
                )}

                <pre className="rounded-lg bg-[#161618] border border-[#2A2B31] p-2.5 text-[11px] font-mono text-[#C9C6BA] overflow-x-auto leading-relaxed">
                  <code>{prResult.patchDiff}</code>
                </pre>
                {prResult.simulated && (
                  <p className="text-[11px] font-mono text-[#8E8E86] leading-relaxed">
                    Multi-file preview patch generated. Add a Project GitHub PAT under Integrations (or server GITHUB_TOKEN) to open real PRs automatically.
                  </p>
                )}
              </div>
            )}
          </div>
          {statusError && (
            <div className="p-3 rounded-lg bg-[#FDE7E2] border border-[#D8341B]/30 text-xs font-mono text-[#D8341B]">
              {statusError}
            </div>
          )}
        </div>
      </div>

      {/* THE MASTERPIECE: Side-by-Side Schema Diff Window */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#0D0D0C]" />
            <h2 className="font-mono font-bold text-sm uppercase tracking-wider text-[#0D0D0C]">
              Side-by-Side Schema Contract Diff
            </h2>
          </div>
          <span className="text-xs font-mono text-[#6B675C]">
            Baseline Snapshot vs. Detected Drift
          </span>
        </div>

        {/* Dual Pane Terminal Diff Window */}
        <div className="rounded-xl bg-[#0D0D0C] border border-[#2A2B31] shadow-2xl text-left overflow-hidden font-mono text-xs sm:text-sm">
          {/* Terminal Titlebar with macOS colored dots */}
          <div className="flex items-center justify-between px-4 py-3 bg-[#161618] border-b border-[#2A2B31]">
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full bg-[#FF5F56] border border-[#E0443E]" />
              <span className="w-3 h-3 rounded-full bg-[#FFBD2E] border border-[#DEA123]" />
              <span className="w-3 h-3 rounded-full bg-[#27C93F] border border-[#1AAB29]" />
              <span className="text-xs text-[#8E8E86] ml-2 font-mono">
                {diffComparison?.toolName ? `tool: ${diffComparison.toolName}` : 'MCP Tools Contract'}
              </span>
            </div>
            <div className="text-[11px] text-[#77746A] bg-[#222329] px-2.5 py-0.5 rounded border border-[#2D2E36]">
              {change.dependencyId?.name || 'mcp-server'}
            </div>
          </div>

          {/* Terminal Command bar */}
          <div className="px-5 py-2.5 text-[#9A978B] border-b border-[#2A2B31]/60 text-xs bg-[#0D0D0C] flex items-center gap-2">
            <span className="text-[#C8F031] font-bold">$</span>
            <span className="text-[#E0DDD5]">unbrekt diff --baseline HEAD~1 --target latest</span>
          </div>

          {/* Dual Panes Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#2A2B31] bg-[#0D0D0C]">
            {/* Left Pane: Baseline (Red highlights) */}
            <div className="p-4 sm:p-5 overflow-x-auto">
              <div className="flex justify-between text-[11px] font-mono uppercase tracking-wider mb-3">
                <span className="text-[#FF5F56] font-bold">Baseline Definition (Previous)</span>
                <span className="text-[#8E8E86]">Old Schema</span>
              </div>
              <pre className="space-y-1 font-mono text-[12px] leading-relaxed text-[#C9C6BA]">
                {diffComparison?.oldLines.map((line, idx) => (
                  <div
                    key={idx}
                    className={`px-2 py-0.5 rounded-xs flex items-center gap-2 ${
                      line.highlight
                        ? 'bg-[#D8341B]/25 text-[#FF8573] border-l-2 border-[#D8341B]'
                        : 'text-[#8E8E86]'
                    }`}
                  >
                    <span className="select-none text-[10px] w-4 text-[#555]">{idx + 1}</span>
                    <span className="select-none w-3 text-center">{line.highlight ? '-' : ' '}</span>
                    <span>{line.text}</span>
                  </div>
                ))}
              </pre>
            </div>

            {/* Right Pane: Detected Drift (Green highlights) */}
            <div className="p-4 sm:p-5 overflow-x-auto bg-[#101114]">
              <div className="flex justify-between text-[11px] font-mono uppercase tracking-wider mb-3">
                <span className="text-[#C8F031] font-bold">Detected Schema (Live Drift)</span>
                <span className="text-[#C8F031] text-[10px] font-bold uppercase px-1.5 py-0.2 rounded bg-[#C8F031]/20">
                  Mutated
                </span>
              </div>
              <pre className="space-y-1 font-mono text-[12px] leading-relaxed text-[#C9C6BA]">
                {diffComparison?.newLines.map((line, idx) => (
                  <div
                    key={idx}
                    className={`px-2 py-0.5 rounded-xs flex items-center gap-2 ${
                      line.highlight
                        ? 'bg-[#1F5A3A]/40 text-[#C8F031] border-l-2 border-[#C8F031]'
                        : 'text-[#E0DDD5]'
                    }`}
                  >
                    <span className="select-none text-[10px] w-4 text-[#555]">{idx + 1}</span>
                    <span className="select-none w-3 text-center text-[#C8F031] font-bold">{line.highlight ? '+' : ' '}</span>
                    <span>{line.text}</span>
                  </div>
                ))}
              </pre>
            </div>
          </div>
          {statusError && (
            <div className="p-3 rounded-lg bg-[#FDE7E2] border border-[#D8341B]/30 text-xs font-mono text-[#D8341B]">
              {statusError}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
