import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApi } from '../hooks/useApi';
import { EmptyState } from '../components/EmptyState';
import { ErrorBox } from '../components/ErrorBox';
import { Spinner } from '../components/Spinner';
import { TimeAgo } from '../components/TimeAgo';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Button } from '../../shared/ui/Button';
import { Input } from '../../shared/ui/Input';
import { useToast } from '../../shared/ui/useToast';
import { api } from '../../shared/lib/api';
import { siteConfig } from '../../config/site';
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
  Lock,
  Activity,
  ShieldCheck,
  Terminal,
  KeyRound,
  Unlink
} from 'lucide-react';

export interface DependencyData {
  _id: string;
  projectId: string;
  name: string;
  url: string;
  type?: 'mcp' | 'openai' | 'api';
  transport?: 'http' | 'stdio' | 'inline';
  source?: 'dashboard' | 'cli' | 'github';
  authType?: 'none' | 'bearer' | 'oauth2';
  hasAuthToken?: boolean;
  hasOAuthAccessToken?: boolean;
  hasOAuthRefreshToken?: boolean;
  oauthTokenExpiresAt?: string;
  oauthStatus?: 'disconnected' | 'connected' | 'expired' | 'error';
  oauthLastError?: string;
  oauthConfig?: {
    issuer?: string;
    authorizationEndpoint?: string;
    tokenEndpoint?: string;
    clientId?: string;
    hasClientSecret?: boolean;
    scopes?: string[];
  };
  canaryEnabled?: boolean;
  canaryTool?: string;
  canaryArgsJson?: string;
  lastCanaryStatus?: 'passed' | 'failed' | 'blocked_security';
  lastCanaryTool?: string;
  lastCanaryLatencyMs?: number;
  lastCanaryError?: string;
  lastCanaryCheckedAt?: string;
  lastScanStatus?: 'first_snapshot' | 'unchanged' | 'changed' | 'error';
  lastError?: string;
  lastScannedAt?: string;
  createdAt: string;
}

interface DependenciesTabProps {
  projectId: string;
  callerRole?: 'owner' | 'admin' | 'editor' | 'viewer';
  onNavigateToChanges?: () => void;
}

export default function DependenciesTab({
  projectId,
  callerRole = 'owner',
  onNavigateToChanges
}: DependenciesTabProps) {
  const toast = useToast();
  const canEditDeps = callerRole !== 'viewer';
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    data: dependencies,
    error,
    loading,
    reload
  } = useApi<DependencyData[]>(`/projects/${projectId}/dependencies`);

  const oauthParamStatus = searchParams.get('oauth');
  const oauthParamError = searchParams.get('oauth_error');
  const oauthParamDep = searchParams.get('dep');

  // Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [depName, setDepName] = useState('');
  const [depUrl, setDepUrl] = useState('');
  const [depType, setDepType] = useState<'mcp' | 'openai' | 'api'>('mcp');
  const [newAuthType, setNewAuthType] = useState<'none' | 'bearer' | 'oauth2'>('none');
  const [authToken, setAuthToken] = useState('');
  const [newOAuthClientId, setNewOAuthClientId] = useState('');
  const [newOAuthScopes, setNewOAuthScopes] = useState('');
  const [newCanaryEnabled, setNewCanaryEnabled] = useState(false);
  const [newCanaryTool, setNewCanaryTool] = useState('');
  const [newCanaryArgsJson, setNewCanaryArgsJson] = useState('{}');
  const [submitting, setSubmitting] = useState(false);

  // Per-row scanning state
  const [scanningId, setScanningId] = useState<string | null>(null);

  // Opt-in Canary config modal state
  const [editingCanaryDep, setEditingCanaryDep] = useState<DependencyData | null>(null);
  const [canaryEnabledDraft, setCanaryEnabledDraft] = useState(false);
  const [canaryToolDraft, setCanaryToolDraft] = useState('');
  const [canaryArgsDraft, setCanaryArgsDraft] = useState('{}');
  const [savingCanary, setSavingCanary] = useState(false);

  // Upstream MCP OAuth 2.1 + PKCE modal state
  const [oauthModalDep, setOauthModalDep] = useState<DependencyData | null>(null);
  const [oauthClientIdDraft, setOauthClientIdDraft] = useState('');
  const [oauthClientSecretDraft, setOauthClientSecretDraft] = useState('');
  const [oauthScopesDraft, setOauthScopesDraft] = useState('');
  const [oauthAuthUrlDraft, setOauthAuthUrlDraft] = useState('');
  const [oauthTokenUrlDraft, setOauthTokenUrlDraft] = useState('');
  const [oauthShowManualUrls, setOauthShowManualUrls] = useState(false);
  const [oauthStarting, setOauthStarting] = useState(false);
  const [disconnectingOAuthId, setDisconnectingOAuthId] = useState<string | null>(null);

  // Deletion modal state
  const [deleteTarget, setDeleteTarget] = useState<DependencyData | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Copied URL helper
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (oauthParamError) {
      toast.error(`OAuth authorization error: ${oauthParamError}`);
    } else if (oauthParamStatus === 'connected') {
      toast.success(
        `OAuth connected successfully${oauthParamDep ? ` for "${oauthParamDep}"` : ''}! Tokens are stored encrypted with automatic refresh.`
      );
    } else {
      return;
    }

    const next = new URLSearchParams(searchParams);
    next.delete('oauth');
    next.delete('oauth_error');
    next.delete('dep');
    setSearchParams(next, { replace: true });
  }, [oauthParamStatus, oauthParamError, oauthParamDep, searchParams, setSearchParams, toast]);

  const handleCopyUrl = (id: string, url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedId(id);
    toast.success('Endpoint URL copied.');
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleAddDependency = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!depName.trim() || !depUrl.trim()) return;

    try {
      setSubmitting(true);

      const effectiveAuthType = depType !== 'mcp' && newAuthType === 'oauth2' ? 'none' : newAuthType;

      const res = await api<{
        id: string;
        name: string;
        url: string;
        firstScan?: string;
        changeEventId?: string;
        changesCount?: number;
        error?: string;
      }>(`/projects/${projectId}/dependencies`, {
        method: 'POST',
        body: {
          name: depName.trim(),
          url: depUrl.trim(),
          type: depType,
          authType: effectiveAuthType,
          ...(effectiveAuthType === 'bearer' && authToken.trim()
            ? { authToken: authToken.trim() }
            : {}),
          ...(effectiveAuthType === 'oauth2'
            ? {
                ...(newOAuthClientId.trim() ? { oauthClientId: newOAuthClientId.trim() } : {}),
                ...(newOAuthScopes.trim() ? { oauthScopes: newOAuthScopes.trim() } : {})
              }
            : {}),
          ...(depType === 'mcp' && newCanaryEnabled
            ? {
                canaryEnabled: true,
                ...(newCanaryTool.trim() ? { canaryTool: newCanaryTool.trim() } : {}),
                ...(newCanaryArgsJson.trim() ? { canaryArgsJson: newCanaryArgsJson.trim() } : {})
              }
            : {})
        }
      });

      if (res.firstScan === 'oauth_pending') {
        toast.info(
          `"${res.name}" saved with OAuth login. Click "Connect OAuth" on the server row to authorize and run the baseline scan.`
        );
      } else if (res.firstScan === 'error') {
        toast.warning(`Server registered, but initial snapshot failed: ${res.error || 'Connection timeout'}`);
      } else if (res.changeEventId || (res.changesCount ?? 0) > 0) {
        toast.warning(
          `Baseline snapshot created with ${res.changesCount || 1} Day-1 security warning(s) flagged.`,
          {
            action: onNavigateToChanges
              ? { label: 'Open Changes & Drift', onClick: onNavigateToChanges }
              : undefined
          }
        );
      } else {
        toast.success('Server added, baseline snapshot created, and initial security checks passed.');
      }

      setDepName('');
      setDepUrl('');
      setNewAuthType('none');
      setAuthToken('');
      setNewOAuthClientId('');
      setNewOAuthScopes('');
      setNewCanaryEnabled(false);
      setNewCanaryTool('');
      setNewCanaryArgsJson('{}');
      setModalOpen(false);
      reload();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to register MCP server.');
    } finally {
      setSubmitting(false);
    }
  };

  const openOAuthModal = (dep: DependencyData) => {
    setOauthModalDep(dep);
    setOauthClientIdDraft(dep.oauthConfig?.clientId || '');
    setOauthClientSecretDraft('');
    setOauthScopesDraft((dep.oauthConfig?.scopes || []).join(' '));
    setOauthAuthUrlDraft(dep.oauthConfig?.authorizationEndpoint || '');
    setOauthTokenUrlDraft(dep.oauthConfig?.tokenEndpoint || '');
    setOauthShowManualUrls(
      Boolean(dep.oauthConfig?.authorizationEndpoint || dep.oauthConfig?.tokenEndpoint)
    );
  };

  const handleStartMcpOAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oauthModalDep) return;
    try {
      setOauthStarting(true);
      const res = await api<{ authorizationUrl: string }>(
        `/projects/${projectId}/dependencies/${oauthModalDep._id}/oauth/start`,
        {
          method: 'POST',
          body: {
            ...(oauthClientIdDraft.trim() ? { clientId: oauthClientIdDraft.trim() } : {}),
            ...(oauthClientSecretDraft.trim()
              ? { clientSecret: oauthClientSecretDraft.trim() }
              : {}),
            ...(oauthScopesDraft.trim() ? { scopes: oauthScopesDraft.trim() } : {}),
            ...(oauthAuthUrlDraft.trim()
              ? { authorizationEndpoint: oauthAuthUrlDraft.trim() }
              : {}),
            ...(oauthTokenUrlDraft.trim() ? { tokenEndpoint: oauthTokenUrlDraft.trim() } : {})
          }
        }
      );
      if (!res?.authorizationUrl) {
        toast.error('Server did not return an OAuth authorization URL.');
        return;
      }
      let parsedAuthUrl: URL;
      try {
        parsedAuthUrl = new URL(res.authorizationUrl);
      } catch {
        toast.error('Server returned a malformed OAuth authorization URL.');
        return;
      }
      if (parsedAuthUrl.protocol !== 'https:' && parsedAuthUrl.protocol !== 'http:') {
        toast.error('Blocked unsafe OAuth redirect protocol.');
        return;
      }
      window.location.assign(parsedAuthUrl.toString());
    } catch (err: any) {
      toast.error(err?.message || 'Failed to start OAuth login flow.');
    } finally {
      setOauthStarting(false);
    }
  };

  const handleDisconnectOAuth = async (dep: DependencyData) => {
    try {
      setDisconnectingOAuthId(dep._id);
      await api(`/projects/${projectId}/dependencies/${dep._id}/oauth/disconnect`, {
        method: 'POST',
        body: {}
      });
      toast.success(`Disconnected OAuth credentials for "${dep.name}".`);
      await reload();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to disconnect OAuth credentials.');
    } finally {
      setDisconnectingOAuthId(null);
    }
  };

  const openCanaryModal = (dep: DependencyData) => {
    setEditingCanaryDep(dep);
    setCanaryEnabledDraft(Boolean(dep.canaryEnabled));
    setCanaryToolDraft(dep.canaryTool || '');
    setCanaryArgsDraft(dep.canaryArgsJson || '{}');
  };

  const handleSaveCanary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCanaryDep) return;
    try {
      setSavingCanary(true);
      await api(`/projects/${projectId}/dependencies/${editingCanaryDep._id}`, {
        method: 'PATCH',
        body: {
          canaryEnabled: canaryEnabledDraft,
          canaryTool: canaryToolDraft.trim(),
          canaryArgsJson: canaryArgsDraft.trim() || '{}'
        }
      });
      toast.success(`Canary probe settings saved for "${editingCanaryDep.name}".`);
      setEditingCanaryDep(null);
      reload();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update read-only canary settings.');
    } finally {
      setSavingCanary(false);
    }
  };

  const handleScanNow = async (dep: DependencyData) => {
    try {
      setScanningId(dep._id);

      const result = await api<{
        status: 'unchanged' | 'changed' | 'error';
        error?: string;
        changesCount?: number;
        skippedStdio?: boolean;
      }>(`/projects/${projectId}/dependencies/${dep._id}/scan`, {
        method: 'POST'
      });

      if (result.skippedStdio) {
        toast.info(
          `Local servers run on your computer. Use the ${siteConfig.name} CLI to sync scans here.`
        );
      } else if (result.status === 'changed') {
        toast.warning(`Drift detected on ${dep.name}! ${result.changesCount || 'New'} change(s) found.`, {
          action: onNavigateToChanges
            ? { label: 'View Changes', onClick: onNavigateToChanges }
            : undefined
        });
      } else if (result.status === 'unchanged') {
        toast.success(`${dep.name}: upstream schema is in sync. No changes detected.`);
      } else {
        toast.error(`Scan failed on ${dep.name}: ${result.error || 'Connection error'}`);
      }

      reload();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to scan MCP server.');
    } finally {
      setScanningId(null);
    }
  };

  const handleDeleteDependency = async () => {
    if (!deleteTarget) return;
    try {
      setDeleting(true);
      const targetName = deleteTarget.name;
      await api(`/projects/${projectId}/dependencies/${deleteTarget._id}`, {
        method: 'DELETE'
      });
      setDeleteTarget(null);
      toast.success(`Removed "${targetName}".`);
      reload();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to remove dependency.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#DCD8CB]/70">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-bold font-sans uppercase tracking-tight text-[#0D0D0C]">
            MCP Servers &amp; Dependencies
          </h2>
          <p className="text-xs text-[#6B675C] font-mono mt-0.5">
            Monitored HTTP/SSE servers, OpenAI/OpenAPI contracts, and local CLI <code className="text-[#0D0D0C]">stdio</code> pushes.
          </p>
        </div>

        {canEditDeps && (
          <Button
            variant="primary"
            onClick={() => setModalOpen(true)}
            className="font-mono text-xs uppercase tracking-wider py-2 px-3.5 self-start sm:self-auto whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 mr-1.5" />
            <span>Add MCP Server</span>
          </Button>
        )}
      </div>

      {/* Dependencies Modern Resource List */}
      {loading && !dependencies ? (
        <Spinner label="Loading MCP dependencies..." />
      ) : error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : !dependencies || dependencies.length === 0 ? (
        <EmptyState
          icon={Server}
          title="No MCP Servers Registered"
          description="Register your first Model Context Protocol server or tool endpoint to automatically snapshot definitions and detect breaking changes."
          actionLabel={canEditDeps ? 'Add MCP Server' : undefined}
          onAction={canEditDeps ? () => setModalOpen(true) : undefined}
        />
      ) : (
        <div className="rounded-xl border border-[#DCD8CB] bg-white overflow-hidden shadow-xs divide-y divide-[#DCD8CB]">
          {dependencies.map((dep) => {
            const hasError = !!dep.lastError || dep.lastScanStatus === 'error';
            const isScanning = scanningId === dep._id;
            const isStdio = dep.transport === 'stdio' || dep.url.startsWith('stdio://');
            const isCanaryEligible = (dep.type || 'mcp') === 'mcp' && !isStdio && dep.transport !== 'inline';
            const isOAuthEligible = isCanaryEligible && /^https?:\/\//i.test(dep.url);
            const showOAuthBadge = dep.authType === 'oauth2' || dep.oauthStatus === 'connected';

            return (
              <div
                key={dep._id}
                className="p-4 sm:p-5 hover:bg-[#F3F1EA]/30 transition-colors space-y-2.5"
              >
                {/* Top Line: 1-line Server Name + Status Badges & 1-Row Action Buttons */}
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      {isStdio ? (
                        <Terminal className="w-4 h-4 text-[#0D0D0C] shrink-0" />
                      ) : (
                        <Server className="w-4 h-4 text-[#1F5A3A] shrink-0" />
                      )}
                      <span className="font-bold text-sm text-[#0D0D0C] font-mono tracking-tight truncate min-w-0" title={dep.name}>
                        {dep.name}
                      </span>
                      <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-[#ECE9DF] text-[#6B675C] whitespace-nowrap shrink-0">
                        {dep.type || 'mcp'}
                      </span>
                      {isStdio && (
                        <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-[#0D0D0C] text-[#C8F031] whitespace-nowrap shrink-0">
                          STDIO · CLI PUSH
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {hasError ? (
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase tracking-wider bg-[#FDE7E2] text-[#D8341B] border border-[#D8341B]/30 whitespace-nowrap shrink-0">
                          <AlertCircle className="w-3 h-3" />
                          <span>Error</span>
                        </span>
                      ) : dep.lastScanStatus === 'first_snapshot' ? (
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase tracking-wider bg-[#E8F4FD] text-[#0A66C2] border border-[#0A66C2]/30 whitespace-nowrap shrink-0">
                          <span>Baseline</span>
                        </span>
                      ) : dep.lastScanStatus === 'changed' ? (
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase tracking-wider bg-[#FFF0E6] text-[#DD5C1B] border border-[#DD5C1B]/30 whitespace-nowrap shrink-0">
                          <span>Drift Detected</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase tracking-wider bg-[#E3EFE7] text-[#1F5A3A] border border-[#1F5A3A]/30 whitespace-nowrap shrink-0">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Healthy</span>
                        </span>
                      )}

                      {showOAuthBadge && (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase tracking-wider border whitespace-nowrap shrink-0 ${
                            dep.oauthStatus === 'connected'
                              ? 'bg-[#E3EFE7] text-[#1F5A3A] border-[#1F5A3A]/30'
                              : dep.oauthStatus === 'error'
                              ? 'bg-[#FDE7E2] text-[#D8341B] border-[#D8341B]/30'
                              : dep.oauthStatus === 'expired'
                              ? 'bg-[#FFF8E1] text-[#A66E00] border-[#A66E00]/30'
                              : 'bg-[#ECE9DF] text-[#6B675C] border-[#DCD8CB]'
                          }`}
                          title={dep.oauthLastError || 'OAuth connection status'}
                        >
                          <KeyRound className="w-3 h-3" />
                          <span>
                            {dep.oauthStatus === 'connected'
                              ? 'OAuth Connected'
                              : dep.oauthStatus === 'expired'
                              ? 'OAuth Expired'
                              : dep.oauthStatus === 'error'
                              ? 'OAuth Error'
                              : 'OAuth Pending'}
                          </span>
                        </span>
                      )}

                      {(dep.canaryEnabled || dep.lastCanaryStatus) && (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase tracking-wider border whitespace-nowrap shrink-0 ${
                            dep.lastCanaryStatus === 'blocked_security' || dep.lastCanaryStatus === 'failed'
                              ? 'bg-[#FDE7E2] text-[#D8341B] border-[#D8341B]/30'
                              : dep.lastCanaryStatus === 'passed'
                              ? 'bg-[#E3EFE7] text-[#1F5A3A] border-[#1F5A3A]/30'
                              : 'bg-[#F3F1EA] text-[#0D0D0C] border-[#DCD8CB]'
                          }`}
                          title={dep.lastCanaryError || (dep.lastCanaryTool ? `Canary tool: ${dep.lastCanaryTool}` : 'Read-only canary enabled')}
                        >
                          <Activity className="w-3 h-3" />
                          <span>
                            {dep.lastCanaryStatus === 'passed'
                              ? `Canary Passed${typeof dep.lastCanaryLatencyMs === 'number' ? ` · ${dep.lastCanaryLatencyMs}ms` : ''}`
                              : dep.lastCanaryStatus === 'blocked_security'
                              ? 'Canary Guard Blocked'
                              : dep.lastCanaryStatus === 'failed'
                              ? 'Canary Failed'
                              : 'Canary Enabled'}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Single-Row Aligned Action Controls */}
                  {canEditDeps && (
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 shrink-0">
                      {isOAuthEligible && (
                        <>
                          <button
                            type="button"
                            onClick={() => openOAuthModal(dep)}
                            className={`inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg border text-xs font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                              dep.oauthStatus === 'connected'
                                ? 'border-[#1F5A3A]/40 bg-[#E3EFE7]/60 text-[#1F5A3A] hover:bg-[#E3EFE7]'
                                : dep.authType === 'oauth2'
                                ? 'border-[#0D0D0C] bg-[#C8F031] text-[#0D0D0C] hover:opacity-90'
                                : 'border-[#DCD8CB] bg-white text-[#6B675C] hover:text-[#0D0D0C] hover:bg-[#F3F1EA]'
                            }`}
                            title="Connect via OAuth"
                          >
                            <KeyRound className="w-3 h-3 shrink-0" />
                            <span>
                              {dep.oauthStatus === 'connected' ? 'Reconnect OAuth' : 'Connect OAuth'}
                            </span>
                          </button>

                          {dep.oauthStatus === 'connected' && (
                            <button
                              type="button"
                              disabled={disconnectingOAuthId === dep._id}
                              onClick={() => handleDisconnectOAuth(dep)}
                              className="inline-flex items-center justify-center h-8 w-8 border border-[#DCD8CB] text-[#9A978B] hover:text-[#D8341B] rounded-lg hover:bg-[#FDE7E2]/60 transition-colors shrink-0 cursor-pointer"
                              title="Disconnect OAuth"
                            >
                              <Unlink className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      )}

                      {isCanaryEligible && (
                        <button
                          type="button"
                          onClick={() => openCanaryModal(dep)}
                          className={`inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg border text-xs font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            dep.canaryEnabled
                              ? 'border-[#1F5A3A]/40 bg-[#E3EFE7]/60 text-[#1F5A3A] hover:bg-[#E3EFE7]'
                              : 'border-[#DCD8CB] bg-white text-[#6B675C] hover:text-[#0D0D0C] hover:bg-[#F3F1EA]'
                          }`}
                          title="Configure Opt-In Read-Only Canary Probe"
                        >
                          <Activity className="w-3 h-3 shrink-0" />
                          <span>Canary</span>
                        </button>
                      )}

                      <Button
                        variant="outline"
                        disabled={isScanning}
                        loading={isScanning}
                        onClick={() => handleScanNow(dep)}
                        className="h-8 text-xs px-2.5 border-[#DCD8CB] hover:bg-[#F3F1EA] whitespace-nowrap shadow-2xs font-mono font-semibold shrink-0"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 mr-1 ${isScanning ? 'animate-spin' : ''}`} />
                        <span>{isStdio ? 'CLI Info' : 'Scan'}</span>
                      </Button>

                      <button
                        type="button"
                        onClick={() => setDeleteTarget(dep)}
                        className="inline-flex items-center justify-center h-8 w-8 border border-[#DCD8CB] text-[#9A978B] hover:text-[#D8341B] rounded-lg hover:bg-[#FDE7E2]/60 transition-colors shrink-0 cursor-pointer"
                        title="Remove dependency"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Sub Line: Full Endpoint URL & Last Scan Timestamp */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6B675C] font-mono">
                  <div className="flex items-center gap-1.5 min-w-0 max-w-full">
                    <span className="truncate max-w-[260px] sm:max-w-[460px]" title={dep.url}>
                      {dep.url}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyUrl(dep._id, dep.url)}
                      className="p-0.5 text-[#9A978B] hover:text-[#0D0D0C] transition-colors shrink-0 cursor-pointer"
                      title="Copy URL"
                    >
                      {copiedId === dep._id ? (
                        <Check className="w-3.5 h-3.5 text-[#1F5A3A]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  <span className="text-[#DCD8CB] hidden sm:inline">·</span>

                  <span className="text-[11px] text-[#9A978B] flex items-center gap-1 whitespace-nowrap">
                    <span>Scanned:</span>
                    <TimeAgo date={dep.lastScannedAt || dep.createdAt} />
                  </span>
                </div>

                {/* Persisted Health Diagnostics */}
                {hasError && dep.lastError && (
                  <div className="flex items-start gap-2 p-2.5 rounded-lg bg-[#FDE7E2]/60 border border-[#D8341B]/20 text-[#D8341B] text-xs font-mono">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span className="font-semibold leading-normal break-words min-w-0">{dep.lastError}</span>
                  </div>
                )}

                {dep.oauthLastError && (dep.oauthStatus === 'error' || dep.oauthStatus === 'expired') && (
                  <div className="flex items-start gap-2 p-2.5 rounded-lg bg-[#FFF8E1] border border-[#A66E00]/25 text-[#7A5200] text-xs font-mono">
                    <KeyRound className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span className="leading-normal break-words min-w-0">OAuth 2.1: {dep.oauthLastError}</span>
                  </div>
                )}

                {dep.lastCanaryError && (
                  <div className="flex items-start gap-2 p-2.5 rounded-lg bg-[#FFF8E1] border border-[#A66E00]/25 text-[#7A5200] text-xs font-mono">
                    <Activity className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span className="leading-normal break-words min-w-0">
                      Canary ({dep.lastCanaryTool || dep.canaryTool || 'auto'}): {dep.lastCanaryError}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Add Dependency Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D0D0C]/40 backdrop-blur-xs">
          <div className="bg-white border border-[#DCD8CB] rounded-xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 sm:p-7 shadow-xl space-y-5 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Server className="w-5 h-5 text-[#1F5A3A] shrink-0" />
                <h3 className="text-base font-bold font-sans uppercase tracking-tight text-[#0D0D0C] truncate">
                  Register MCP Server
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-[#6B675C] hover:text-[#0D0D0C] rounded shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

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
                    onClick={() => {
                      setDepType('openai');
                      if (newAuthType === 'oauth2') setNewAuthType('none');
                    }}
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
                    onClick={() => {
                      setDepType('api');
                      if (newAuthType === 'oauth2') setNewAuthType('none');
                    }}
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
                placeholder="e.g. postgres-mcp, github-mcp, support-tools"
                required
                value={depName}
                onChange={(e) => setDepName(e.target.value)}
                hint="Identifier used in alerts and blast radius mappings."
              />

              {depType === 'openai' ? (
                <div className="space-y-1.5">
                  <label className="block text-xs font-mono uppercase tracking-wider text-[#6B675C]">
                    OpenAI Tools URL or Inline JSON
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={depUrl}
                    onChange={(e) => setDepUrl(e.target.value)}
                    placeholder='https://api.example.com/tools.json or [{"type":"function","function":{"name":"lookup_user","parameters":{...}}}]'
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD8CB] bg-white font-mono text-xs text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C] resize-y"
                  />
                  <p className="text-[11px] font-mono text-[#6B675C]">
                    Paste an OpenAI tools/functions JSON array/object directly or enter a GET endpoint URL returning tool definitions.
                  </p>
                </div>
              ) : (
                <Input
                  label={depType === 'api' ? 'OpenAPI JSON URL' : 'Server URL'}
                  type="url"
                  placeholder={
                    depType === 'api'
                      ? 'https://api.your-domain.com/openapi.json'
                      : 'https://mcp.your-domain.com/mcp or https://.../sse'
                  }
                  required
                  value={depUrl}
                  onChange={(e) => setDepUrl(e.target.value)}
                  hint={
                    depType === 'api'
                      ? 'Public HTTPS OpenAPI 3.0 JSON specification URL.'
                      : 'Streamable HTTP (JSON / SSE) or legacy HTTP+SSE (/sse) MCP endpoint.'
                  }
                />
              )}

              <div className="space-y-2">
                <label className="block text-xs font-mono uppercase tracking-wider text-[#6B675C]">
                  Authentication Method
                </label>
                <div className={`grid ${depType === 'mcp' ? 'grid-cols-3' : 'grid-cols-2'} gap-2`}>
                  <button
                    type="button"
                    onClick={() => setNewAuthType('none')}
                    className={`px-2 py-2 rounded-lg font-mono text-[11px] font-bold border transition-colors cursor-pointer ${
                      newAuthType === 'none'
                        ? 'bg-[#0D0D0C] text-[#F3F1EA] border-[#0D0D0C]'
                        : 'bg-white text-[#6B675C] border-[#DCD8CB]'
                    }`}
                  >
                    Public / None
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewAuthType('bearer')}
                    className={`px-2 py-2 rounded-lg font-mono text-[11px] font-bold border transition-colors cursor-pointer ${
                      newAuthType === 'bearer'
                        ? 'bg-[#0D0D0C] text-[#F3F1EA] border-[#0D0D0C]'
                        : 'bg-white text-[#6B675C] border-[#DCD8CB]'
                    }`}
                  >
                    Bearer Token
                  </button>
                  {depType === 'mcp' && (
                    <button
                      type="button"
                      onClick={() => setNewAuthType('oauth2')}
                      className={`px-2 py-2 rounded-lg font-mono text-[11px] font-bold border transition-colors cursor-pointer ${
                        newAuthType === 'oauth2'
                          ? 'bg-[#0D0D0C] text-[#C8F031] border-[#0D0D0C]'
                          : 'bg-white text-[#6B675C] border-[#DCD8CB]'
                      }`}
                    >
                      OAuth 2.1
                    </button>
                  )}
                </div>

                {newAuthType === 'bearer' && (
                  <div className="space-y-1.5 pt-1">
                    <Input
                      label="Auth Token / API Key"
                      type="password"
                      placeholder="Bearer token or secret key"
                      value={authToken}
                      onChange={(e) => setAuthToken(e.target.value)}
                    />
                    <p className="text-[11px] text-[#6B675C] font-mono flex items-center gap-1">
                      <Lock className="w-3 h-3 text-[#1F5A3A]" />
                      <span>Stored securely encrypted.</span>
                    </p>
                  </div>
                )}

                {newAuthType === 'oauth2' && depType === 'mcp' && (
                  <div className="p-3 rounded-xl border border-[#DCD8CB] bg-[#FAF9F5] space-y-2.5">
                    <p className="text-[11px] font-mono text-[#6B675C] leading-relaxed">
                      Automatically discovers your MCP server&apos;s OAuth login and refreshes access tokens before they expire. After saving, click <strong>Connect OAuth</strong> on the dependency row.
                    </p>
                    <Input
                      label="OAuth Client ID (Optional)"
                      type="text"
                      placeholder="Leave blank if auto-registration is enabled"
                      value={newOAuthClientId}
                      onChange={(e) => setNewOAuthClientId(e.target.value)}
                    />
                    <Input
                      label="Scopes (Optional)"
                      type="text"
                      placeholder="mcp:tools:read offline_access"
                      value={newOAuthScopes}
                      onChange={(e) => setNewOAuthScopes(e.target.value)}
                    />
                  </div>
                )}
              </div>

              {depType === 'mcp' && (
                <div className="p-3.5 rounded-xl border border-[#DCD8CB] bg-[#FAF9F5] space-y-3">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newCanaryEnabled}
                      onChange={(e) => setNewCanaryEnabled(e.target.checked)}
                      className="mt-0.5 rounded border-[#DCD8CB] accent-[#0D0D0C]"
                    />
                    <span className="space-y-0.5 font-mono">
                      <span className="block text-xs font-bold text-[#0D0D0C]">
                        Opt-in: Enable Read-Only Canary Probe (<code>tools/call</code>)
                      </span>
                      <span className="block text-[11px] text-[#6B675C] leading-snug">
                        Off by default. Verifies live read-only execution after static poisoning checks pass.
                      </span>
                    </span>
                  </label>

                  {newCanaryEnabled && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block text-[10px] font-mono uppercase text-[#6B675C] mb-1">
                          Read-Only Tool Name (Optional)
                        </label>
                        <input
                          type="text"
                          value={newCanaryTool}
                          onChange={(e) => setNewCanaryTool(e.target.value)}
                          placeholder="Auto-select readOnlyHint tool"
                          className="w-full px-2.5 py-1.5 rounded border border-[#DCD8CB] bg-white font-mono text-xs text-[#0D0D0C]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-mono uppercase text-[#6B675C] mb-1">
                          Canary JSON Arguments
                        </label>
                        <input
                          type="text"
                          value={newCanaryArgsJson}
                          onChange={(e) => setNewCanaryArgsJson(e.target.value)}
                          placeholder="{}"
                          className="w-full px-2.5 py-1.5 rounded border border-[#DCD8CB] bg-white font-mono text-xs text-[#0D0D0C]"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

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

      {/* Opt-In Read-Only Canary Config Modal */}
      {editingCanaryDep && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D0D0C]/40 backdrop-blur-xs">
          <div className="bg-white border border-[#DCD8CB] rounded-xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between gap-3 border-b border-[#DCD8CB] pb-3">
              <div className="flex items-center gap-2 min-w-0">
                <Activity className="w-4 h-4 text-[#1F5A3A] shrink-0" />
                <h3 className="text-sm font-bold font-mono uppercase tracking-wider text-[#0D0D0C] truncate">
                  Read-Only Canary Config · {editingCanaryDep.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingCanaryDep(null)}
                className="p-1 text-[#6B675C] hover:text-[#0D0D0C] rounded shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-lg bg-[#E3EFE7]/60 border border-[#1F5A3A]/20 flex items-start gap-2 text-[11px] font-mono text-[#1F5A3A]">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Safe checks only: {siteConfig.name} verifies tool safety first, skips mutating or destructive tools, and stops before making any live <code className="font-bold">tools/call</code> test if risks appear.
              </span>
            </div>

            <form onSubmit={handleSaveCanary} className="space-y-4">
              <label className="flex items-center gap-2.5 p-3 rounded-lg border border-[#DCD8CB] bg-[#FAF9F5] cursor-pointer">
                <input
                  type="checkbox"
                  checked={canaryEnabledDraft}
                  onChange={(e) => setCanaryEnabledDraft(e.target.checked)}
                  className="rounded border-[#DCD8CB] accent-[#0D0D0C]"
                />
                <span className="text-xs font-mono font-bold text-[#0D0D0C]">
                  Enable opt-in Read-Only Canary probe during scans
                </span>
              </label>

              <div>
                <label className="block text-[11px] font-mono uppercase text-[#6B675C] mb-1">
                  Target Read-Only Tool Name (Optional)
                </label>
                <input
                  type="text"
                  value={canaryToolDraft}
                  onChange={(e) => setCanaryToolDraft(e.target.value)}
                  placeholder="Leave blank to auto-pick safe readOnlyHint tool"
                  className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-white font-mono text-xs text-[#0D0D0C]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase text-[#6B675C] mb-1">
                  Canary Arguments (JSON Object)
                </label>
                <textarea
                  rows={3}
                  value={canaryArgsDraft}
                  onChange={(e) => setCanaryArgsDraft(e.target.value)}
                  placeholder="{}"
                  className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-white font-mono text-xs text-[#0D0D0C]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditingCanaryDep(null)}
                  className="text-xs py-2 px-4"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  loading={savingCanary}
                  className="text-xs py-2 px-4 font-mono uppercase tracking-wider"
                >
                  Save Canary Settings
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Upstream MCP OAuth 2.1 + PKCE Connect Modal */}
      {oauthModalDep && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D0D0C]/40 backdrop-blur-xs">
          <div className="bg-white border border-[#DCD8CB] rounded-xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between gap-3 border-b border-[#DCD8CB] pb-3">
              <div className="flex items-center gap-2 min-w-0">
                <KeyRound className="w-4 h-4 text-[#1F5A3A] shrink-0" />
                <h3 className="text-sm font-bold font-mono uppercase tracking-wider text-[#0D0D0C] truncate">
                  Connect OAuth · {oauthModalDep.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOauthModalDep(null)}
                className="p-1 text-[#6B675C] hover:text-[#0D0D0C] rounded cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-lg bg-[#FAF9F5] border border-[#DCD8CB] text-[11px] font-mono text-[#6B675C] leading-relaxed">
              {siteConfig.name} automatically detects the server&apos;s OAuth endpoints, verifies consent securely, and stores encrypted tokens with automatic refresh.
            </div>

            <form onSubmit={handleStartMcpOAuth} className="space-y-3.5">
              <Input
                label="OAuth Client ID (Optional)"
                type="text"
                placeholder="Leave blank if server supports auto-registration"
                value={oauthClientIdDraft}
                onChange={(e) => setOauthClientIdDraft(e.target.value)}
              />

              <Input
                label="OAuth Client Secret (Optional)"
                type="password"
                placeholder={oauthModalDep.oauthConfig?.hasClientSecret ? '•••• (keep saved)' : 'Optional client secret'}
                value={oauthClientSecretDraft}
                onChange={(e) => setOauthClientSecretDraft(e.target.value)}
              />

              <Input
                label="Scopes (Optional, space-separated)"
                type="text"
                placeholder="e.g. mcp:tools:read offline_access"
                value={oauthScopesDraft}
                onChange={(e) => setOauthScopesDraft(e.target.value)}
              />

              <div>
                <button
                  type="button"
                  onClick={() => setOauthShowManualUrls((v) => !v)}
                  className="text-[11px] font-mono font-bold text-[#1F5A3A] underline cursor-pointer"
                >
                  {oauthShowManualUrls ? 'Hide manual OAuth endpoint URLs' : 'Override Authorization / Token URLs manually'}
                </button>
              </div>

              {oauthShowManualUrls && (
                <div className="space-y-3 pt-1">
                  <Input
                    label="Authorization Endpoint URL"
                    type="url"
                    placeholder="https://auth.example.com/authorize"
                    value={oauthAuthUrlDraft}
                    onChange={(e) => setOauthAuthUrlDraft(e.target.value)}
                  />
                  <Input
                    label="Token Endpoint URL"
                    type="url"
                    placeholder="https://auth.example.com/oauth/token"
                    value={oauthTokenUrlDraft}
                    onChange={(e) => setOauthTokenUrlDraft(e.target.value)}
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setOauthModalDep(null)}
                  className="text-xs py-2 px-4"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  loading={oauthStarting}
                  className="text-xs py-2 px-4 font-mono uppercase tracking-wider"
                >
                  Authorize via OAuth 2.1 →
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmDialog
        isOpen={!!deleteTarget}
        title="Remove Dependency?"
        message={`Are you sure you want to remove "${deleteTarget?.name}"?`}
        confirmLabel="Remove"
        loading={deleting}
        onConfirm={handleDeleteDependency}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
