import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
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
  Globe,
  Code2,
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
  Unlink,
  ChevronDown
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

  // Add Endpoint Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [depName, setDepName] = useState('');
  const [depUrl, setDepUrl] = useState('');
  const [depType, setDepType] = useState<'mcp' | 'openai' | 'api'>('mcp');
  const [newAuthType, setNewAuthType] = useState<'none' | 'bearer' | 'oauth2'>('none');
  const [authToken, setAuthToken] = useState('');
  const [newOAuthClientId, setNewOAuthClientId] = useState('');
  const [newOAuthScopes, setNewOAuthScopes] = useState('');
  const [showAdvancedNew, setShowAdvancedNew] = useState(false);
  const [newCanaryEnabled, setNewCanaryEnabled] = useState(false);
  const [newCanaryTool, setNewCanaryTool] = useState('');
  const [newCanaryArgsJson, setNewCanaryArgsJson] = useState('{}');
  const [modalError, setModalError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Per-row scanning state
  const [scanningId, setScanningId] = useState<string | null>(null);

  // Canary config modal state
  const [editingCanaryDep, setEditingCanaryDep] = useState<DependencyData | null>(null);
  const [canaryEnabledDraft, setCanaryEnabledDraft] = useState(false);
  const [canaryToolDraft, setCanaryToolDraft] = useState('');
  const [canaryArgsDraft, setCanaryArgsDraft] = useState('{}');
  const [canaryError, setCanaryError] = useState('');
  const [savingCanary, setSavingCanary] = useState(false);

  // Upstream MCP OAuth modal state
  const [oauthModalDep, setOauthModalDep] = useState<DependencyData | null>(null);
  const [oauthClientIdDraft, setOauthClientIdDraft] = useState('');
  const [oauthClientSecretDraft, setOauthClientSecretDraft] = useState('');
  const [oauthScopesDraft, setOauthScopesDraft] = useState('');
  const [oauthAuthUrlDraft, setOauthAuthUrlDraft] = useState('');
  const [oauthTokenUrlDraft, setOauthTokenUrlDraft] = useState('');
  const [oauthShowManualUrls, setOauthShowManualUrls] = useState(false);
  const [oauthFormError, setOauthFormError] = useState('');
  const [oauthStarting, setOauthStarting] = useState(false);
  const [disconnectingOAuthId, setDisconnectingOAuthId] = useState<string | null>(null);

  // Deletion modal state
  const [deleteTarget, setDeleteTarget] = useState<DependencyData | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Copied URL helper
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (oauthParamError) {
      toast.error(`OAuth connection error: ${oauthParamError}`);
    } else if (oauthParamStatus === 'connected') {
      toast.success(
        `OAuth connected${oauthParamDep ? ` for "${oauthParamDep}"` : ''}. Tokens refresh automatically.`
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
    toast.success('Copied to clipboard.');
    setTimeout(() => setCopiedId(null), 2000);
  };

  const openAddModal = (preset?: 'mcp' | 'api' | 'openai') => {
    setModalError('');
    setDepName('');
    setDepUrl('');
    setDepType(preset || 'mcp');
    setNewAuthType('none');
    setAuthToken('');
    setNewOAuthClientId('');
    setNewOAuthScopes('');
    setShowAdvancedNew(false);
    setNewCanaryEnabled(false);
    setNewCanaryTool('');
    setNewCanaryArgsJson('{}');
    setModalOpen(true);
  };

  const handleAddDependency = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');

    if (!depName.trim() || !depUrl.trim()) {
      setModalError('Enter both an endpoint name and a valid URL or schema.');
      return;
    }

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
          `"${res.name}" saved. Click "Connect OAuth" on the endpoint row to sign in and run the first scan.`
        );
      } else if (res.firstScan === 'error') {
        toast.warning(
          `Saved "${res.name}", but the initial scan failed: ${res.error || 'Could not reach the endpoint.'}`
        );
      } else if (res.changeEventId || (res.changesCount ?? 0) > 0) {
        toast.warning(
          `Baseline saved with ${res.changesCount || 1} security warning(s) found.`,
          {
            action: onNavigateToChanges
              ? { label: 'Review Findings', onClick: onNavigateToChanges }
              : undefined
          }
        );
      } else {
        toast.success(`"${res.name}" connected and baseline snapshot saved.`);
      }

      setModalOpen(false);
      reload();
    } catch (err: any) {
      setModalError(err?.message || 'Could not register endpoint.');
    } finally {
      setSubmitting(false);
    }
  };

  const openOAuthModal = (dep: DependencyData) => {
    setOauthFormError('');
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
    setOauthFormError('');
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
        setOauthFormError('The server did not provide an OAuth sign-in URL.');
        return;
      }
      let parsedAuthUrl: URL;
      try {
        parsedAuthUrl = new URL(res.authorizationUrl);
      } catch {
        setOauthFormError('Received an invalid OAuth authorization URL.');
        return;
      }
      if (parsedAuthUrl.protocol !== 'https:' && parsedAuthUrl.protocol !== 'http:') {
        setOauthFormError('Unsupported OAuth redirect URL protocol.');
        return;
      }
      window.location.assign(parsedAuthUrl.toString());
    } catch (err: any) {
      setOauthFormError(err?.message || 'Could not start OAuth connection.');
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
      toast.success(`Disconnected OAuth for "${dep.name}".`);
      await reload();
    } catch (err: any) {
      toast.error(err?.message || 'Could not disconnect OAuth.');
    } finally {
      setDisconnectingOAuthId(null);
    }
  };

  const openCanaryModal = (dep: DependencyData) => {
    setCanaryError('');
    setEditingCanaryDep(dep);
    setCanaryEnabledDraft(Boolean(dep.canaryEnabled));
    setCanaryToolDraft(dep.canaryTool || '');
    setCanaryArgsDraft(dep.canaryArgsJson || '{}');
  };

  const handleSaveCanary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCanaryDep) return;
    setCanaryError('');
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
      toast.success(`Health probe updated for "${editingCanaryDep.name}".`);
      setEditingCanaryDep(null);
      reload();
    } catch (err: any) {
      setCanaryError(err?.message || 'Could not save health probe settings.');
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
          `Local stdio servers run on your machine. Run the ${siteConfig.name} CLI to push updates here.`
        );
      } else if (result.status === 'changed') {
        toast.warning(
          `Changes detected on "${dep.name}" (${result.changesCount || 'new'} item(s)).`,
          {
            action: onNavigateToChanges
              ? { label: 'View Changes', onClick: onNavigateToChanges }
              : undefined
          }
        );
      } else if (result.status === 'unchanged') {
        toast.success(`"${dep.name}" matches its baseline. No changes found.`);
      } else {
        toast.error(`Scan failed for "${dep.name}": ${result.error || 'Could not connect.'}`);
      }

      reload();
    } catch (err: any) {
      toast.error(err?.message || 'Could not scan endpoint.');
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
      toast.error(err?.message || 'Could not remove endpoint.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const getTypeLabel = (type?: string, isStdio?: boolean) => {
    if (isStdio) return 'Local CLI';
    if (type === 'api') return 'OpenAPI / REST';
    if (type === 'openai') return 'OpenAI Tools';
    return 'MCP Server';
  };

  return (
    <div className="space-y-6">
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#DCD8CB]/70">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-extrabold font-sans text-[#0D0D0C]">
            Monitored Endpoints
          </h2>
          <p className="text-xs sm:text-sm text-[#6B675C] mt-0.5">
            Connect MCP servers (HTTP / SSE), OpenAPI / REST specs, or OpenAI tool schemas.
          </p>
        </div>

        {canEditDeps && (
          <Button
            variant="primary"
            onClick={() => openAddModal('mcp')}
            className="text-xs font-bold py-2.5 px-4 self-start sm:self-auto whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 mr-1.5" />
            <span>Add Endpoint</span>
          </Button>
        )}
      </div>

      {/* Endpoint List */}
      {loading && !dependencies ? (
        <Spinner label="Loading endpoints..." />
      ) : error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : !dependencies || dependencies.length === 0 ? (
        <EmptyState
          icon={Server}
          title="No endpoints added yet"
          description="Add your first MCP server, OpenAPI / REST JSON URL, or OpenAI tool schema to start watching for breaking changes."
          actionLabel={canEditDeps ? 'Add Endpoint' : undefined}
          onAction={canEditDeps ? () => openAddModal('mcp') : undefined}
        />
      ) : (
        <div className="rounded-2xl border border-[#DCD8CB] bg-white overflow-hidden divide-y divide-[#DCD8CB]">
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
                className="p-4 sm:p-5 hover:bg-[#FAF9F5]/70 transition-colors space-y-3"
              >
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      {isStdio ? (
                        <Terminal className="w-4 h-4 text-[#0D0D0C] shrink-0" />
                      ) : dep.type === 'api' ? (
                        <Globe className="w-4 h-4 text-[#1F5A3A] shrink-0" />
                      ) : dep.type === 'openai' ? (
                        <Code2 className="w-4 h-4 text-[#1F5A3A] shrink-0" />
                      ) : (
                        <Server className="w-4 h-4 text-[#1F5A3A] shrink-0" />
                      )}

                      <span className="font-bold text-sm text-[#0D0D0C] truncate min-w-0" title={dep.name}>
                        {dep.name}
                      </span>

                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#F3F1EA] text-[#6B675C] whitespace-nowrap shrink-0">
                        {getTypeLabel(dep.type, isStdio)}
                      </span>

                      {hasError ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#FDE7E2] text-[#D8341B] whitespace-nowrap shrink-0">
                          <AlertCircle className="w-3 h-3" />
                          <span>Scan Error</span>
                        </span>
                      ) : dep.lastScanStatus === 'first_snapshot' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#E8F4FD] text-[#0A66C2] whitespace-nowrap shrink-0">
                          <span>Baseline Saved</span>
                        </span>
                      ) : dep.lastScanStatus === 'changed' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#FFF0E6] text-[#DD5C1B] whitespace-nowrap shrink-0">
                          <span>Changes Detected</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#E3EFE7] text-[#1F5A3A] whitespace-nowrap shrink-0">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Healthy</span>
                        </span>
                      )}

                      {showOAuthBadge && (
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                            dep.oauthStatus === 'connected'
                              ? 'bg-[#E3EFE7] text-[#1F5A3A]'
                              : dep.oauthStatus === 'error'
                              ? 'bg-[#FDE7E2] text-[#D8341B]'
                              : dep.oauthStatus === 'expired'
                              ? 'bg-[#FFF8E1] text-[#A66E00]'
                              : 'bg-[#ECE9DF] text-[#6B675C]'
                          }`}
                          title={dep.oauthLastError || 'OAuth status'}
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
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                            dep.lastCanaryStatus === 'blocked_security' || dep.lastCanaryStatus === 'failed'
                              ? 'bg-[#FDE7E2] text-[#D8341B]'
                              : dep.lastCanaryStatus === 'passed'
                              ? 'bg-[#E3EFE7] text-[#1F5A3A]'
                              : 'bg-[#F3F1EA] text-[#0D0D0C]'
                          }`}
                          title={dep.lastCanaryError || 'Health probe status'}
                        >
                          <Activity className="w-3 h-3" />
                          <span>
                            {dep.lastCanaryStatus === 'passed'
                              ? `Probe OK${typeof dep.lastCanaryLatencyMs === 'number' ? ` (${dep.lastCanaryLatencyMs}ms)` : ''}`
                              : dep.lastCanaryStatus === 'blocked_security'
                              ? 'Probe Blocked'
                              : dep.lastCanaryStatus === 'failed'
                              ? 'Probe Failed'
                              : 'Probe Enabled'}
                          </span>
                        </span>
                      )}
                    </div>

                    {/* URL + Timestamp */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6B675C]">
                      <div className="flex items-center gap-1.5 min-w-0 max-w-full">
                        <span className="font-mono truncate max-w-[260px] sm:max-w-[460px]" title={dep.url}>
                          {dep.url}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyUrl(dep._id, dep.url)}
                          className="p-1 text-[#9A978B] hover:text-[#0D0D0C] transition-colors shrink-0 cursor-pointer"
                          title="Copy endpoint"
                        >
                          {copiedId === dep._id ? (
                            <Check className="w-3.5 h-3.5 text-[#1F5A3A]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      <span className="text-[#DCD8CB] hidden sm:inline">·</span>

                      <span className="text-xs text-[#9A978B] flex items-center gap-1 whitespace-nowrap">
                        <span>Checked</span>
                        <TimeAgo date={dep.lastScannedAt || dep.createdAt} />
                      </span>
                    </div>
                  </div>

                  {/* Action Controls */}
                  {canEditDeps && (
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 shrink-0">
                      {isOAuthEligible && (
                        <>
                          <button
                            type="button"
                            onClick={() => openOAuthModal(dep)}
                            className={`inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                              dep.oauthStatus === 'connected'
                                ? 'border-[#1F5A3A]/30 bg-[#E3EFE7]/60 text-[#1F5A3A] hover:bg-[#E3EFE7]'
                                : dep.authType === 'oauth2'
                                ? 'border-[#0D0D0C] bg-[#C8F031] text-[#0D0D0C] hover:opacity-90'
                                : 'border-[#DCD8CB] bg-white text-[#6B675C] hover:text-[#0D0D0C] hover:bg-[#F3F1EA]'
                            }`}
                          >
                            <KeyRound className="w-3 h-3 shrink-0" />
                            <span>
                              {dep.oauthStatus === 'connected' ? 'Reconnect' : 'Connect OAuth'}
                            </span>
                          </button>

                          {dep.oauthStatus === 'connected' && (
                            <button
                              type="button"
                              disabled={disconnectingOAuthId === dep._id}
                              onClick={() => handleDisconnectOAuth(dep)}
                              className="inline-flex items-center justify-center h-8 w-8 border border-[#DCD8CB] text-[#9A978B] hover:text-[#D8341B] rounded-lg hover:bg-[#FFF5F3] transition-colors shrink-0 cursor-pointer"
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
                          className={`inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            dep.canaryEnabled
                              ? 'border-[#1F5A3A]/30 bg-[#E3EFE7]/60 text-[#1F5A3A] hover:bg-[#E3EFE7]'
                              : 'border-[#DCD8CB] bg-white text-[#6B675C] hover:text-[#0D0D0C] hover:bg-[#F3F1EA]'
                          }`}
                        >
                          <Activity className="w-3 h-3 shrink-0" />
                          <span>Probe</span>
                        </button>
                      )}

                      <Button
                        variant="outline"
                        disabled={isScanning}
                        loading={isScanning}
                        onClick={() => handleScanNow(dep)}
                        className="h-8 text-xs px-3 border-[#DCD8CB] hover:bg-[#F3F1EA] whitespace-nowrap font-semibold shrink-0"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${isScanning ? 'animate-spin' : ''}`} />
                        <span>{isStdio ? 'CLI Setup' : 'Scan Now'}</span>
                      </Button>

                      <button
                        type="button"
                        onClick={() => setDeleteTarget(dep)}
                        className="inline-flex items-center justify-center h-8 w-8 border border-[#DCD8CB] text-[#9A978B] hover:text-[#D8341B] rounded-lg hover:bg-[#FFF5F3] transition-colors shrink-0 cursor-pointer"
                        title="Remove endpoint"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Clear Real Error Banner when Scan / OAuth / Probe Fails */}
                {hasError && dep.lastError && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-[#FFF5F3] border border-[#D8341B]/25 text-xs">
                    <div className="flex items-start gap-2 text-[#D8341B] min-w-0">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <span className="font-bold text-[#0D0D0C] mr-1.5">Last scan failed:</span>
                        <span className="break-words font-medium">{dep.lastError}</span>
                      </div>
                    </div>
                    {canEditDeps && !isStdio && (
                      <button
                        type="button"
                        disabled={isScanning}
                        onClick={() => handleScanNow(dep)}
                        className="text-xs font-bold text-[#0D0D0C] underline hover:no-underline self-start sm:self-center shrink-0 cursor-pointer"
                      >
                        Retry
                      </button>
                    )}
                  </div>
                )}

                {dep.oauthLastError && (dep.oauthStatus === 'error' || dep.oauthStatus === 'expired') && (
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-[#FFF8E1] border border-[#A66E00]/25 text-[#7A5200] text-xs">
                    <KeyRound className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="leading-relaxed break-words min-w-0">
                      <strong>OAuth:</strong> {dep.oauthLastError}
                    </span>
                  </div>
                )}

                {dep.lastCanaryError && (
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-[#FFF8E1] border border-[#A66E00]/25 text-[#7A5200] text-xs">
                    <Activity className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="leading-relaxed break-words min-w-0">
                      <strong>Probe ({dep.lastCanaryTool || dep.canaryTool || 'auto'}):</strong>{' '}
                      {dep.lastCanaryError}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Add Endpoint Modal (matches Video Act 2 clarity) */}
      {modalOpen &&
        createPortal(
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#0D0D0C]/55 backdrop-blur-xs">
            <div className="bg-white border border-[#DCD8CB] rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 sm:p-7 shadow-2xl space-y-5 my-auto">
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#DCD8CB]">
                <div>
                  <h3 className="text-lg font-extrabold font-sans text-[#0D0D0C]">
                    Add Endpoint
                  </h3>
                  <p className="text-xs text-[#6B675C] mt-0.5">
                    Choose your protocol to run the initial scan and lock a baseline.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="p-1.5 text-[#6B675C] hover:text-[#0D0D0C] rounded-lg hover:bg-[#F3F1EA] shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {modalError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-[#FFF5F3] border border-[#D8341B]/30 text-xs text-[#D8341B] flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="font-medium leading-relaxed break-words">{modalError}</span>
                </div>
              )}

              <form onSubmit={handleAddDependency} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#0D0D0C]">
                    Endpoint Type
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'mcp' as const, label: 'MCP Server', sub: 'HTTP / SSE', icon: Server },
                      { id: 'api' as const, label: 'OpenAPI / REST', sub: 'JSON Spec', icon: Globe },
                      { id: 'openai' as const, label: 'OpenAI Tools', sub: 'URL or JSON', icon: Code2 }
                    ].map((opt) => {
                      const Icon = opt.icon;
                      const active = depType === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setDepType(opt.id);
                            if (opt.id !== 'mcp' && newAuthType === 'oauth2') {
                              setNewAuthType('none');
                            }
                          }}
                          className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                            active
                              ? 'bg-[#0D0D0C] text-white border-[#0D0D0C]'
                              : 'bg-[#FAF9F5] text-[#0D0D0C] border-[#DCD8CB] hover:border-[#0D0D0C]'
                          }`}
                        >
                          <Icon
                            className={`w-4 h-4 mb-1 ${
                              active ? 'text-[#C8F031]' : 'text-[#6B675C]'
                            }`}
                          />
                          <div className="text-xs font-bold leading-tight">{opt.label}</div>
                          <div
                            className={`text-[10px] mt-0.5 ${
                              active ? 'text-[#A8A59A]' : 'text-[#6B675C]'
                            }`}
                          >
                            {opt.sub}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <Input
                  label="Endpoint Name"
                  placeholder={
                    depType === 'api'
                      ? 'e.g. Stripe Billing REST API'
                      : depType === 'openai'
                      ? 'e.g. Support Agent Functions'
                      : 'e.g. GitHub MCP Server'
                  }
                  required
                  value={depName}
                  onChange={(e) => setDepName(e.target.value)}
                />

                {depType === 'openai' ? (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-[#0D0D0C]">
                      Tools URL or Inline JSON
                    </label>
                    <textarea
                      rows={4}
                      required
                      value={depUrl}
                      onChange={(e) => setDepUrl(e.target.value)}
                      placeholder='https://api.example.com/tools.json or [{"type":"function","function":{"name":"lookup_user"}}]'
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCD8CB] bg-white font-mono text-xs text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C] resize-y"
                    />
                  </div>
                ) : (
                  <Input
                    label={depType === 'api' ? 'OpenAPI / Swagger JSON URL' : 'MCP Endpoint URL'}
                    type="url"
                    placeholder={
                      depType === 'api'
                        ? 'https://petstore3.swagger.io/api/v3/openapi.json'
                        : 'https://mcp.your-domain.com/mcp'
                    }
                    required
                    value={depUrl}
                    onChange={(e) => setDepUrl(e.target.value)}
                    hint={
                      depType === 'api'
                        ? 'Enter a public HTTPS URL returning an OpenAPI 3.0 or Swagger JSON spec.'
                        : 'Supports Streamable HTTP and SSE MCP endpoints.'
                    }
                  />
                )}

                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-[#0D0D0C]">
                    Authentication
                  </label>
                  <div className={`grid ${depType === 'mcp' ? 'grid-cols-3' : 'grid-cols-2'} gap-2`}>
                    <button
                      type="button"
                      onClick={() => setNewAuthType('none')}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                        newAuthType === 'none'
                          ? 'bg-[#0D0D0C] text-white border-[#0D0D0C]'
                          : 'bg-white text-[#6B675C] border-[#DCD8CB]'
                      }`}
                    >
                      Public / None
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewAuthType('bearer')}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                        newAuthType === 'bearer'
                          ? 'bg-[#0D0D0C] text-white border-[#0D0D0C]'
                          : 'bg-white text-[#6B675C] border-[#DCD8CB]'
                      }`}
                    >
                      Bearer Token
                    </button>
                    {depType === 'mcp' && (
                      <button
                        type="button"
                        onClick={() => setNewAuthType('oauth2')}
                        className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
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
                        label="Bearer Token / API Key"
                        type="password"
                        placeholder="Paste token or API key"
                        value={authToken}
                        onChange={(e) => setAuthToken(e.target.value)}
                      />
                      <p className="text-[11px] text-[#6B675C] flex items-center gap-1">
                        <Lock className="w-3 h-3 text-[#1F5A3A]" />
                        <span>Stored encrypted at rest.</span>
                      </p>
                    </div>
                  )}

                  {newAuthType === 'oauth2' && depType === 'mcp' && (
                    <div className="p-3.5 rounded-xl border border-[#DCD8CB] bg-[#FAF9F5] space-y-2.5">
                      <p className="text-xs text-[#6B675C] leading-relaxed">
                        Save this endpoint first, then click <strong>Connect OAuth</strong> on its row to sign in.
                      </p>
                      <Input
                        label="OAuth Client ID (Optional)"
                        type="text"
                        placeholder="Leave blank for auto-discovery"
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

                {/* Collapsible Advanced Health Probe */}
                {depType === 'mcp' && (
                  <div className="border-t border-[#DCD8CB]/70 pt-3">
                    <button
                      type="button"
                      onClick={() => setShowAdvancedNew((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6B675C] hover:text-[#0D0D0C] cursor-pointer"
                    >
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${
                          showAdvancedNew ? 'rotate-180' : ''
                        }`}
                      />
                      <span>Advanced: Read-only health probe</span>
                    </button>

                    {showAdvancedNew && (
                      <div className="mt-3 p-3.5 rounded-xl border border-[#DCD8CB] bg-[#FAF9F5] space-y-3">
                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={newCanaryEnabled}
                            onChange={(e) => setNewCanaryEnabled(e.target.checked)}
                            className="mt-0.5 rounded border-[#DCD8CB] accent-[#0D0D0C]"
                          />
                          <span className="space-y-0.5">
                            <span className="block text-xs font-bold text-[#0D0D0C]">
                              Enable safe read-only tool test
                            </span>
                            <span className="block text-[11px] text-[#6B675C]">
                              Calls one safe read-only tool after security checks pass.
                            </span>
                          </span>
                        </label>

                        {newCanaryEnabled && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                            <div>
                              <label className="block text-[11px] font-semibold text-[#6B675C] mb-1">
                                Tool Name (Optional)
                              </label>
                              <input
                                type="text"
                                value={newCanaryTool}
                                onChange={(e) => setNewCanaryTool(e.target.value)}
                                placeholder="Auto-pick read-only tool"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-[#DCD8CB] bg-white font-mono text-xs text-[#0D0D0C]"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-[#6B675C] mb-1">
                                Test JSON Args
                              </label>
                              <input
                                type="text"
                                value={newCanaryArgsJson}
                                onChange={(e) => setNewCanaryArgsJson(e.target.value)}
                                placeholder="{}"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-[#DCD8CB] bg-white font-mono text-xs text-[#0D0D0C]"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {submitting && (
                  <div className="p-3 rounded-xl bg-[#F3F1EA] border border-[#DCD8CB] text-xs text-[#1F5A3A] flex items-center gap-2 font-medium">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span>Scanning endpoint and saving baseline snapshot...</span>
                  </div>
                )}

                <div className="pt-2 flex items-center justify-end gap-2.5">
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
                    className="text-xs py-2 px-5 font-bold"
                  >
                    Add &amp; Scan Baseline
                  </Button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Read-Only Health Probe Config Modal */}
      {editingCanaryDep &&
        createPortal(
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#0D0D0C]/55 backdrop-blur-xs">
            <div className="bg-white border border-[#DCD8CB] rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-4 my-auto">
              <div className="flex items-center justify-between gap-3 border-b border-[#DCD8CB] pb-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Activity className="w-4 h-4 text-[#1F5A3A] shrink-0" />
                  <h3 className="text-base font-bold text-[#0D0D0C] truncate">
                    Health Probe · {editingCanaryDep.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingCanaryDep(null)}
                  className="p-1.5 text-[#6B675C] hover:text-[#0D0D0C] rounded-lg hover:bg-[#F3F1EA] shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3.5 rounded-xl bg-[#E3EFE7]/60 border border-[#1F5A3A]/20 flex items-start gap-2.5 text-xs text-[#1F5A3A]">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Only read-only tools are ever tested. Mutating tools are skipped, and probes stop automatically if security risks appear.
                </span>
              </div>

              {canaryError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-[#FFF5F3] border border-[#D8341B]/30 text-xs text-[#D8341B]"
                >
                  {canaryError}
                </div>
              )}

              <form onSubmit={handleSaveCanary} className="space-y-4">
                <label className="flex items-center gap-2.5 p-3 rounded-xl border border-[#DCD8CB] bg-[#FAF9F5] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={canaryEnabledDraft}
                    onChange={(e) => setCanaryEnabledDraft(e.target.checked)}
                    className="rounded border-[#DCD8CB] accent-[#0D0D0C]"
                  />
                  <span className="text-xs font-bold text-[#0D0D0C]">
                    Run read-only probe during scans
                  </span>
                </label>

                <div>
                  <label className="block text-xs font-semibold text-[#0D0D0C] mb-1">
                    Read-Only Tool Name (Optional)
                  </label>
                  <input
                    type="text"
                    value={canaryToolDraft}
                    onChange={(e) => setCanaryToolDraft(e.target.value)}
                    placeholder="Leave blank to pick a safe tool automatically"
                    className="w-full px-3.5 py-2 rounded-xl border border-[#DCD8CB] bg-white font-mono text-xs text-[#0D0D0C]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0D0D0C] mb-1">
                    Test Arguments (JSON Object)
                  </label>
                  <textarea
                    rows={3}
                    value={canaryArgsDraft}
                    onChange={(e) => setCanaryArgsDraft(e.target.value)}
                    placeholder="{}"
                    className="w-full px-3.5 py-2 rounded-xl border border-[#DCD8CB] bg-white font-mono text-xs text-[#0D0D0C]"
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
                    className="text-xs py-2 px-4 font-bold"
                  >
                    Save Probe
                  </Button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* OAuth Modal */}
      {oauthModalDep &&
        createPortal(
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#0D0D0C]/55 backdrop-blur-xs">
            <div className="bg-white border border-[#DCD8CB] rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-4 my-auto">
              <div className="flex items-center justify-between gap-3 border-b border-[#DCD8CB] pb-3">
                <div className="flex items-center gap-2 min-w-0">
                  <KeyRound className="w-4 h-4 text-[#1F5A3A] shrink-0" />
                  <h3 className="text-base font-bold text-[#0D0D0C] truncate">
                    Connect OAuth · {oauthModalDep.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setOauthModalDep(null)}
                  className="p-1.5 text-[#6B675C] hover:text-[#0D0D0C] rounded-lg hover:bg-[#F3F1EA] cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3.5 rounded-xl bg-[#FAF9F5] border border-[#DCD8CB] text-xs text-[#6B675C] leading-relaxed">
                {siteConfig.name} discovers your server&apos;s OAuth endpoints, stores encrypted tokens, and refreshes them before they expire.
              </div>

              {oauthFormError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-[#FFF5F3] border border-[#D8341B]/30 text-xs text-[#D8341B]"
                >
                  {oauthFormError}
                </div>
              )}

              <form onSubmit={handleStartMcpOAuth} className="space-y-3.5">
                <Input
                  label="OAuth Client ID (Optional)"
                  type="text"
                  placeholder="Leave blank if auto-registration is enabled"
                  value={oauthClientIdDraft}
                  onChange={(e) => setOauthClientIdDraft(e.target.value)}
                />

                <Input
                  label="OAuth Client Secret (Optional)"
                  type="password"
                  placeholder={oauthModalDep.oauthConfig?.hasClientSecret ? 'Saved secret kept' : 'Optional client secret'}
                  value={oauthClientSecretDraft}
                  onChange={(e) => setOauthClientSecretDraft(e.target.value)}
                />

                <Input
                  label="Scopes (Optional)"
                  type="text"
                  placeholder="e.g. mcp:tools:read offline_access"
                  value={oauthScopesDraft}
                  onChange={(e) => setOauthScopesDraft(e.target.value)}
                />

                <div>
                  <button
                    type="button"
                    onClick={() => setOauthShowManualUrls((v) => !v)}
                    className="text-xs font-semibold text-[#1F5A3A] underline cursor-pointer"
                  >
                    {oauthShowManualUrls ? 'Hide manual OAuth URLs' : 'Enter OAuth URLs manually'}
                  </button>
                </div>

                {oauthShowManualUrls && (
                  <div className="space-y-3 pt-1">
                    <Input
                      label="Authorization URL"
                      type="url"
                      placeholder="https://auth.example.com/authorize"
                      value={oauthAuthUrlDraft}
                      onChange={(e) => setOauthAuthUrlDraft(e.target.value)}
                    />
                    <Input
                      label="Token URL"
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
                    className="text-xs py-2 px-4 font-bold"
                  >
                    Continue to Sign In →
                  </Button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Delete Confirmation Modal */}
      <ConfirmDialog
        isOpen={!!deleteTarget}
        title="Remove Endpoint?"
        message={`Stop monitoring "${deleteTarget?.name}" and remove it from this project?`}
        confirmLabel="Remove"
        confirmVariant="danger"
        loading={deleting}
        onConfirm={handleDeleteDependency}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
