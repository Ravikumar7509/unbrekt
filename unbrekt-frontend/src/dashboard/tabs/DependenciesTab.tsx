import React, { useState } from 'react';
import { useApi } from '../hooks/useApi';
import { EmptyState } from '../components/EmptyState';
import { ErrorBox } from '../components/ErrorBox';
import { Spinner } from '../components/Spinner';
import { TimeAgo } from '../components/TimeAgo';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Button } from '../../shared/ui/Button';
import { Input } from '../../shared/ui/Input';
import { api } from '../../shared/lib/api';
import {
  Server,
  Plus,
  RefreshCw,
  Trash2,
  Copy,
  Check,
  AlertCircle,
  CheckCircle2,
  X,
  Lock
} from 'lucide-react';

export interface DependencyData {
  _id: string;
  projectId: string;
  name: string;
  url: string;
  type?: 'mcp' | 'openai' | 'api';
  lastScanStatus?: 'first_snapshot' | 'unchanged' | 'changed' | 'error';
  lastError?: string;
  lastScannedAt?: string;
  createdAt: string;
}

interface DependenciesTabProps {
  projectId: string;
  onNavigateToChanges?: () => void;
}

export default function DependenciesTab({
  projectId,
  onNavigateToChanges
}: DependenciesTabProps) {
  const {
    data: dependencies,
    error,
    loading,
    reload
  } = useApi<DependencyData[]>(`/projects/${projectId}/dependencies`);

  // Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [depName, setDepName] = useState('');
  const [depUrl, setDepUrl] = useState('');
  const [depType, setDepType] = useState<'mcp' | 'openai' | 'api'>('mcp');
  const [authToken, setAuthToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [baselineAlert, setBaselineAlert] = useState<{ type: 'success' | 'warning'; message: string } | null>(null);

  // Per-row scanning state
  const [scanningId, setScanningId] = useState<string | null>(null);
  const [scanToast, setScanToast] = useState<{ id: string; message: string; isChange?: boolean } | null>(null);

  // Deletion modal state
  const [deleteTarget, setDeleteTarget] = useState<DependencyData | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Copied URL helper
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopyUrl = (id: string, url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleAddDependency = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!depName.trim() || !depUrl.trim()) return;

    try {
      setSubmitting(true);
      setSubmitError('');
      setBaselineAlert(null);

      const res = await api<{
        id: string;
        name: string;
        url: string;
        firstScan?: string;
        error?: string;
      }>(`/projects/${projectId}/dependencies`, {
        method: 'POST',
        body: {
          name: depName.trim(),
          url: depUrl.trim(),
          type: depType,
          authToken: authToken.trim() || undefined
        }
      });

      if (res.firstScan === 'error') {
        setBaselineAlert({
          type: 'warning',
          message: `Server registered, but initial snapshot failed: ${res.error || 'Connection timeout'}`
        });
      } else {
        setBaselineAlert({
          type: 'success',
          message: `Server added and baseline snapshot created successfully!`
        });
      }

      setDepName('');
      setDepUrl('');
      setAuthToken('');
      setModalOpen(false);
      reload();
    } catch (err: any) {
      setSubmitError(err.message || 'Failed to register MCP server.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleScanNow = async (dep: DependencyData) => {
    try {
      setScanningId(dep._id);
      setScanToast(null);

      const result = await api<{
        status: 'unchanged' | 'changed' | 'error';
        error?: string;
        changesCount?: number;
      }>(`/projects/${projectId}/dependencies/${dep._id}/scan`, {
        method: 'POST'
      });

      if (result.status === 'changed') {
        setScanToast({
          id: dep._id,
          message: `Drift detected! ${result.changesCount || 'New'} changes found.`,
          isChange: true
        });
      } else if (result.status === 'unchanged') {
        setScanToast({
          id: dep._id,
          message: 'Upstream schema is in sync. No changes detected.'
        });
      } else {
        setScanToast({
          id: dep._id,
          message: `Scan failed: ${result.error || 'Connection error'}`
        });
      }

      reload();
    } catch (err: any) {
      setScanToast({
        id: dep._id,
        message: err.message || 'Failed to scan MCP server.'
      });
    } finally {
      setScanningId(null);
    }
  };

  const handleDeleteDependency = async () => {
    if (!deleteTarget) return;
    try {
      setDeleting(true);
      await api(`/projects/${projectId}/dependencies/${deleteTarget._id}`, {
        method: 'DELETE'
      });
      setDeleteTarget(null);
      reload();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner Alert (e.g. from baseline creation) */}
      {baselineAlert && (
        <div
          className={`p-4 rounded-xl border flex items-start justify-between gap-3 text-xs ${
            baselineAlert.type === 'success'
              ? 'bg-[#E3EFE7] border-[#1F5A3A]/30 text-[#1F5A3A]'
              : 'bg-[#FFF8E1] border-[#A66E00]/30 text-[#A66E00]'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="font-semibold">{baselineAlert.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setBaselineAlert(null)}
            className="p-1 hover:opacity-75"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold font-sans uppercase tracking-tight text-[#0D0D0C]">
            MCP Servers & Dependencies
          </h2>
          <p className="text-xs text-[#6B675C] font-mono mt-0.5">
            Monitored tools and endpoints snapshotted for breaking changes.
          </p>
        </div>

        <Button
          variant="primary"
          onClick={() => {
            setSubmitError('');
            setModalOpen(true);
          }}
          className="font-mono text-xs uppercase tracking-wider py-2 px-3.5 self-start sm:self-auto shrink-0"
        >
          <Plus className="w-4 h-4 mr-1.5" />
          <span>Add MCP Server</span>
        </Button>
      </div>

      {/* Dependencies Table or States */}
      {loading && !dependencies ? (
        <Spinner label="Loading MCP dependencies..." />
      ) : error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : !dependencies || dependencies.length === 0 ? (
        <EmptyState
          icon={Server}
          title="No MCP Servers Registered"
          description="Register your first Model Context Protocol server or tool endpoint to automatically snapshot definitions and detect breaking changes."
          actionLabel="Add MCP Server"
          onAction={() => setModalOpen(true)}
        />
      ) : (
        <div className="rounded-xl border border-[#DCD8CB] bg-white overflow-hidden shadow-xs divide-y divide-[#DCD8CB]">
          {/* Table Header */}
          <div className="hidden md:grid grid-cols-12 px-6 py-3.5 bg-[#F3F1EA] text-[11px] font-mono uppercase tracking-wider text-[#6B675C] font-semibold items-center">
            <div className="col-span-5 lg:col-span-4">Server Name & Endpoint</div>
            <div className="col-span-3">Status</div>
            <div className="col-span-2">Last Scan</div>
            <div className="col-span-2 lg:col-span-3 text-right">Actions</div>
          </div>

          {/* Table Rows */}
          {dependencies.map((dep) => {
            const hasError = !!dep.lastError || dep.lastScanStatus === 'error';
            const isScanning = scanningId === dep._id;

            return (
              <div
                key={dep._id}
                className="p-4 sm:px-6 sm:py-4 flex flex-col md:grid md:grid-cols-12 md:items-center gap-3 md:gap-4 hover:bg-[#F3F1EA]/30 transition-colors"
              >
                {/* Column 1: Name and URL */}
                <div className="md:col-span-5 lg:col-span-4 min-w-0">
                  <div className="flex items-center gap-2">
                    <Server className="w-4 h-4 text-[#1F5A3A] shrink-0" />
                    <span className="font-bold text-sm text-[#0D0D0C] font-mono whitespace-nowrap truncate max-w-[180px] sm:max-w-[240px] lg:max-w-[280px]" title={dep.name}>
                      {dep.name}
                    </span>
                    <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-[#ECE9DF] text-[#6B675C] shrink-0">
                      {dep.type || 'mcp'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 mt-1">
                    <span className="text-xs text-[#6B675C] font-mono truncate max-w-[200px] sm:max-w-[260px] lg:max-w-[320px]" title={dep.url}>
                      {dep.url}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyUrl(dep._id, dep.url)}
                      className="p-1 text-[#9A978B] hover:text-[#0D0D0C] transition-colors shrink-0"
                      title="Copy URL"
                    >
                      {copiedId === dep._id ? (
                        <Check className="w-3.5 h-3.5 text-[#1F5A3A]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Column 2: Status Badge */}
                <div className="md:col-span-3 min-w-0">
                  {hasError ? (
                    <div className="flex flex-col gap-0.5">
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded font-mono text-[11px] font-bold uppercase tracking-wider bg-[#FDE7E2] text-[#D8341B] border border-[#D8341B]/30 self-start shrink-0">
                        <AlertCircle className="w-3 h-3" />
                        <span>Error</span>
                      </span>
                      {dep.lastError && (
                        <span className="text-[11px] text-[#D8341B] truncate max-w-[180px] sm:max-w-[220px]" title={dep.lastError}>
                          {dep.lastError}
                        </span>
                      )}
                    </div>
                  ) : dep.lastScanStatus === 'first_snapshot' ? (
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded font-mono text-[11px] font-bold uppercase tracking-wider bg-[#E8F4FD] text-[#0A66C2] border border-[#0A66C2]/30 self-start shrink-0">
                      <span>Baseline</span>
                    </span>
                  ) : dep.lastScanStatus === 'changed' ? (
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded font-mono text-[11px] font-bold uppercase tracking-wider bg-[#FFF0E6] text-[#DD5C1B] border border-[#DD5C1B]/30 self-start shrink-0">
                      <span>Drift Detected</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded font-mono text-[11px] font-bold uppercase tracking-wider bg-[#E3EFE7] text-[#1F5A3A] border border-[#1F5A3A]/30 self-start shrink-0">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Healthy</span>
                    </span>
                  )}

                  {/* Inline Toast Notification for this row */}
                  {scanToast?.id === dep._id && (
                    <div className="mt-1.5 text-[11px] font-mono flex items-center gap-1.5 text-[#0D0D0C]">
                      <span>{scanToast.message}</span>
                      {scanToast.isChange && onNavigateToChanges && (
                        <button
                          type="button"
                          onClick={onNavigateToChanges}
                          className="text-[#1F5A3A] font-bold underline cursor-pointer"
                        >
                          View Changes
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Column 3: Last Scan (hidden on mobile, shown in bottom actions bar) */}
                <div className="hidden md:block md:col-span-2">
                  <TimeAgo date={dep.lastScannedAt || dep.createdAt} />
                </div>

                {/* Column 4: Row Actions */}
                <div className="md:col-span-2 lg:col-span-3 flex items-center justify-between md:justify-end gap-2.5 pt-2.5 md:pt-0 border-t md:border-t-0 border-[#DCD8CB]/40">
                  <div className="md:hidden">
                    <TimeAgo date={dep.lastScannedAt || dep.createdAt} />
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      disabled={isScanning}
                      loading={isScanning}
                      onClick={() => handleScanNow(dep)}
                      className="text-xs py-1.5 px-2.5 border-[#DCD8CB] hover:bg-[#F3F1EA] whitespace-nowrap shadow-2xs"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 mr-1 ${isScanning ? 'animate-spin' : ''}`} />
                      <span>Scan</span>
                    </Button>

                    <button
                      type="button"
                      onClick={() => setDeleteTarget(dep)}
                      className="p-1.5 text-[#9A978B] hover:text-[#D8341B] rounded hover:bg-[#FDE7E2]/60 transition-colors shrink-0 cursor-pointer"
                      title="Remove dependency"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Dependency Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D0D0C]/40 backdrop-blur-xs">
          <div className="bg-white border border-[#DCD8CB] rounded-xl max-w-lg w-full p-6 sm:p-7 shadow-xl space-y-5 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Server className="w-5 h-5 text-[#1F5A3A]" />
                <h3 className="text-base font-bold font-sans uppercase tracking-tight text-[#0D0D0C]">
                  Register MCP Server
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-[#6B675C] hover:text-[#0D0D0C] rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {submitError && (
              <div className="p-3 rounded-lg bg-[#FDE7E2] border border-[#D8341B]/30 flex items-start gap-2 text-xs text-[#D8341B]">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{submitError}</span>
              </div>
            )}

            <form onSubmit={handleAddDependency} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-mono uppercase tracking-wider text-[#6B675C]">
                  Protocol Type
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setDepType('mcp')}
                    className={`px-2 py-2 rounded-lg font-mono text-[11px] font-bold transition-all cursor-pointer border ${
                      depType === 'mcp'
                        ? 'bg-[#0D0D0C] text-[#F3F1EA] border-[#0D0D0C]'
                        : 'bg-white text-[#6B675C] border-[#DCD8CB] hover:border-[#0D0D0C]'
                    }`}
                  >
                    MCP Server
                  </button>
                  <button
                    type="button"
                    onClick={() => setDepType('openai')}
                    className={`px-2 py-2 rounded-lg font-mono text-[11px] font-bold transition-all cursor-pointer border ${
                      depType === 'openai'
                        ? 'bg-[#0D0D0C] text-[#F3F1EA] border-[#0D0D0C]'
                        : 'bg-white text-[#6B675C] border-[#DCD8CB] hover:border-[#0D0D0C]'
                    }`}
                  >
                    OpenAI Tools
                  </button>
                  <button
                    type="button"
                    onClick={() => setDepType('api')}
                    className={`px-2 py-2 rounded-lg font-mono text-[11px] font-bold transition-all cursor-pointer border ${
                      depType === 'api'
                        ? 'bg-[#0D0D0C] text-[#F3F1EA] border-[#0D0D0C]'
                        : 'bg-white text-[#6B675C] border-[#DCD8CB] hover:border-[#0D0D0C]'
                    }`}
                  >
                    SaaS REST API
                  </button>
                </div>
              </div>

              <Input
                label="Server Name"
                placeholder="e.g. postgres-mcp, github-api"
                required
                value={depName}
                onChange={(e) => setDepName(e.target.value)}
                hint="Identifier used in alerts and blast radius mappings."
              />

              <Input
                label="Server URL"
                type="url"
                placeholder="https://mcp.your-domain.com/sse or http://localhost:8000"
                required
                value={depUrl}
                onChange={(e) => setDepUrl(e.target.value)}
                hint="Accessible SSE or HTTP endpoint exposing MCP tool declarations."
              />

              <div className="space-y-1.5">
                <Input
                  label="Auth Token / API Key (Optional)"
                  type="password"
                  placeholder="Bearer token or secret key"
                  value={authToken}
                  onChange={(e) => setAuthToken(e.target.value)}
                />
                <p className="text-[11px] text-[#6B675C] font-mono flex items-center gap-1">
                  <Lock className="w-3 h-3 text-[#1F5A3A]" />
                  <span>Encrypted at rest with AES-256-GCM. Only needed if server requires auth.</span>
                </p>
              </div>

              {submitting && (
                <div className="p-3 rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] text-xs font-mono text-[#1F5A3A] flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Connecting to your server and creating baseline snapshot (up to 20s)...</span>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-3">
                <Button
                  type="button"
                  variant="outline"
                  disabled={submitting}
                  onClick={() => setModalOpen(false)}
                  className="text-xs py-2 px-4"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  loading={submitting}
                  className="text-xs py-2 px-4 font-mono uppercase tracking-wider"
                >
                  Register & Snapshot
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmDialog
        isOpen={!!deleteTarget}
        title="Remove Dependency"
        message={`Are you sure you want to remove "${deleteTarget?.name}"? All snapshot baselines and change history for this MCP server will be deleted.`}
        confirmLabel="Remove"
        loading={deleting}
        onConfirm={handleDeleteDependency}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
