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
  ExternalLink
} from 'lucide-react';

interface ToolSchema {
  name: string;
  description?: string;
  inputSchema?: any;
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
  changes: Array<{ tool: string; severity: string; detail: string; path?: string }>;
  affectedAgents: string[];
  status: 'open' | 'acknowledged' | 'resolved' | 'muted';
  resolutionNote?: string;
  createdAt: string;
}

export default function ChangeDetailPage() {
  const { id } = useParams<{ id: string }>();

  const { data: change, error, loading, reload } = useApi<ChangeDetailData>(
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
    simulated?: boolean;
    message?: string;
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const handleStatusChange = async (newStatus: 'open' | 'acknowledged' | 'resolved' | 'muted') => {
    if (!id || updatingStatus) return;
    try {
      setUpdatingStatus(true);
      await api<ChangeDetailData>(`/changes/${id}`, {
        method: 'PATCH',
        body: { status: newStatus }
      });
      setStatusMessage(`Change marked as ${newStatus}`);
      await reload();
      setTimeout(() => setStatusMessage(null), 3000);
    } catch (err: any) {
      alert(err.message || 'Failed to update status');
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

    // Format old JSON lines
    let oldLines: Array<{ text: string; highlight?: boolean }> = [];
    if (oldTool) {
      const oldStr = JSON.stringify(oldTool.inputSchema || oldTool, null, 2);
      oldLines = oldStr.split('\n').map((line) => ({
        text: line,
        highlight: change.changes.some((c) => line.includes(c.tool) || (c.path && line.includes(c.path)))
      }));
    } else {
      // Fallback synthetic diff representation
      oldLines = [
        { text: `{` },
        { text: `  "name": "${changedToolName}",` },
        { text: `  "status": "baseline_schema",` },
        { text: `  "parameters": {` },
        { text: `    "type": "object",` },
        { text: `    "required": []` },
        { text: `  }` },
        { text: `}` }
      ];
    }

    // Format new JSON lines
    let newLines: Array<{ text: string; highlight?: boolean }> = [];
    if (newTool) {
      const newStr = JSON.stringify(newTool.inputSchema || newTool, null, 2);
      newLines = newStr.split('\n').map((line) => ({
        text: line,
        highlight: change.changes.some((c) => line.includes(c.tool) || (c.path && line.includes(c.path)))
      }));
    } else {
      newLines = [
        { text: `{` },
        { text: `  "name": "${changedToolName}",` },
        { text: `  "status": "drifted_schema",` },
        { text: `  "parameters": {` },
        { text: `    "type": "object",` },
        { text: `    "required": ["${change.changes[0]?.detail.split(' ')[0] || 'repository_id'}"],`, highlight: true },
        { text: `    "properties": {` },
        { text: `      "mutated_field": { "type": "string" }`, highlight: true },
        { text: `    }` },
        { text: `  }` },
        { text: `}` }
      ];
    }

    return { oldLines, newLines, toolName: changedToolName };
  }, [change]);

  if (loading && !change) {
    return <Spinner label="Loading drift report and schema diff..." />;
  }

  if (error || !change) {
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

                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-full bg-[#0D0D0C] text-[#C8F031]">
                  {change.confidence}% Confidence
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
        </div>
      </div>

      {/* Grid: What Changed (Left) & Blast Radius (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: What Changed List */}
        <div className="lg:col-span-8 space-y-4">
          <div className="bg-white border border-[#DCD8CB] rounded-xl p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-2 border-b border-[#DCD8CB] pb-3">
              <AlertTriangle className="w-4 h-4 text-[#D8341B]" />
              <h2 className="font-mono font-bold text-sm uppercase tracking-wider text-[#0D0D0C]">
                What Changed (Detected Schema Mutations)
              </h2>
            </div>

            <div className="space-y-3">
              {change.changes.map((item, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]/50 space-y-1.5 font-mono text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[#0D0D0C] break-words">
                      [{item.severity.toUpperCase()}] Tool: <code className="bg-white px-1.5 py-0.5 rounded border border-[#DCD8CB]">{item.tool}</code>
                    </span>
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded shrink-0 ${
                        item.severity === 'breaking'
                          ? 'bg-[#D8341B] text-white'
                          : item.severity === 'risky'
                          ? 'bg-[#E56D00] text-white'
                          : 'bg-[#1F5A3A] text-white'
                      }`}
                    >
                      {item.severity}
                    </span>
                  </div>
                  <p className="text-[#33312C] leading-relaxed">
                    {item.detail}
                  </p>
                </div>
              ))}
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
                  These agents consume tools mutated in this change event. Without prompt or handler updates, agent executions may fail.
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
              Update your agent definition schemas and prompt instructions to account for the newly required fields or altered return structures before deploying to production.
            </p>

            {/* GitHub PR Integration Button if repo configured */}
            {change.projectId?.githubRepo && (
              <div className="pt-2 border-t border-[#2A2B31] space-y-2.5">
                <button
                  type="button"
                  onClick={handleCreatePR}
                  disabled={prLoading}
                  className="w-full py-2 px-3 rounded-lg bg-[#C8F031] text-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider hover:bg-[#b5dc26] transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <GitPullRequest className="w-3.5 h-3.5" />
                  <span>{prLoading ? 'Generating Remediation Patch...' : 'Generate Remediation Patch'}</span>
                </button>
              </div>
            )}

            {prError && (
              <p className="text-xs font-mono text-[#FF9A8A]">{prError}</p>
            )}

            {!prResult?.simulated && prResult?.prUrl && (
              <a
                href={prResult.prUrl}
                target="_blank"
                rel="noreferrer"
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
                <pre className="rounded-lg bg-[#161618] border border-[#2A2B31] p-2.5 text-[11px] font-mono text-[#C9C6BA] overflow-x-auto leading-relaxed">
                  <code>{prResult.patchDiff}</code>
                </pre>
                {prResult.simulated && (
                  <p className="text-[11px] font-mono text-[#8E8E86] leading-relaxed">
                    Preview patch generated. Add a GitHub access token on the server to open PRs automatically.
                  </p>
                )}
              </div>
            )}
          </div>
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
        </div>
      </div>
    </div>
  );
}
