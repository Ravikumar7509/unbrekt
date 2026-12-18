import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useApi, triggerSync } from './hooks/useApi';
import { ProjectCard, type ProjectData } from './components/ProjectCard';
import { ErrorBox } from './components/ErrorBox';
import { SkeletonCard } from './components/Spinner';
import { Button } from '../shared/ui/Button';
import { Input } from '../shared/ui/Input';
import { api } from '../shared/lib/api';
import { useToast } from '../shared/ui/useToast';
import {
  Plus,
  FolderGit2,
  Sparkles,
  X,
  Search,
  Server,
  Globe,
  Code2,
  Users,
  AlertCircle,
  Lock
} from 'lucide-react';

const PLAN_LIMITS: Record<string, { maxProjects: number; maxDeps: number; interval: string }> = {
  free: { maxProjects: 1, maxDeps: 3, interval: 'Every 24h' },
  developer: { maxProjects: 5, maxDeps: 20, interval: 'Every 60m' },
  team: { maxProjects: 20, maxDeps: 100, interval: 'Every 15m' },
  pro: { maxProjects: 100, maxDeps: 500, interval: 'Every 5m' },
  enterprise: { maxProjects: 10000, maxDeps: 10000, interval: 'Every 5m' }
};

interface PendingInviteSummary {
  _id: string;
  projectId: { _id: string; name: string } | string;
  invitedByEmail: string;
  role: 'admin' | 'editor' | 'viewer';
  expiresAt: string;
}

type EndpointProtocol = 'mcp' | 'api' | 'openai';

export default function ProjectsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: projects, error, loading, reload } = useApi<ProjectData[]>('/projects');
  const { data: pendingInvites, reload: reloadInvites } =
    useApi<PendingInviteSummary[]>('/projects/invites/pending');

  const [acceptingInviteId, setAcceptingInviteId] = useState<string | null>(null);
  const processedInviteRef = useRef<string | null>(null);

  useEffect(() => {
    const token = searchParams.get('invite');
    if (!token || processedInviteRef.current === token) return;
    processedInviteRef.current = token;
    let active = true;
    Promise.resolve().then(async () => {
      try {
        const res = await api<{
          success: boolean;
          projectId: string;
          projectName: string;
          role: string;
        }>('/projects/invites/accept', {
          method: 'POST',
          body: { token }
        });
        if (!active) return;
        toast.success(`Joined "${res.projectName}" as ${res.role}.`, {
          action: res.projectId
            ? { label: 'Open Project', onClick: () => navigate(`/app/projects/${res.projectId}`) }
            : undefined
        });
        setSearchParams({}, { replace: true });
        triggerSync();
        await Promise.all([reload(), reloadInvites()]);
      } catch (err: any) {
        if (!active) return;
        toast.error(err?.message || 'Could not accept invitation.');
        setSearchParams({}, { replace: true });
      }
    });
    return () => {
      active = false;
    };
  }, [searchParams, setSearchParams, reload, reloadInvites, toast, navigate]);

  const handleAcceptPendingInvite = async (inviteId: string) => {
    try {
      setAcceptingInviteId(inviteId);
      const res = await api<{
        success: boolean;
        projectId: string;
        projectName: string;
        role: string;
      }>('/projects/invites/accept', {
        method: 'POST',
        body: { inviteId }
      });
      toast.success(`Joined "${res.projectName}" as ${res.role}.`, {
        action: res.projectId
          ? { label: 'Open Project', onClick: () => navigate(`/app/projects/${res.projectId}`) }
          : undefined
      });
      triggerSync();
      await Promise.all([reload(), reloadInvites()]);
    } catch (err: any) {
      toast.error(err?.message || 'Could not accept invitation.');
    } finally {
      setAcceptingInviteId(null);
    }
  };

  // Unified Create Project + Optional Endpoint modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [connectNow, setConnectNow] = useState(true);
  const [endpointType, setEndpointType] = useState<EndpointProtocol>('mcp');
  const [endpointName, setEndpointName] = useState('');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [authToken, setAuthToken] = useState('');
  const [formError, setFormError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isCreateModalOpen = modalOpen || searchParams.get('new') === '1';

  const closeCreateModal = () => {
    setModalOpen(false);
    if (searchParams.get('new') === '1') {
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  };

  const userPlan = (user?.plan || 'free').toLowerCase();
  const { data: livePlan } = useApi<{
    plan: string;
    limits: { maxProjects: number; maxDependencies: number; scanIntervalMinutes: number };
  }>('/plan');
  const fallbackLimits = PLAN_LIMITS[userPlan] || PLAN_LIMITS.free;
  const liveIntervalMin = livePlan?.limits?.scanIntervalMinutes;
  const limits = {
    maxProjects: livePlan?.limits?.maxProjects ?? fallbackLimits.maxProjects,
    maxDeps: livePlan?.limits?.maxDependencies ?? fallbackLimits.maxDeps,
    interval: !liveIntervalMin
      ? fallbackLimits.interval
      : liveIntervalMin >= 60 && liveIntervalMin % 60 === 0
      ? `Every ${liveIntervalMin / 60}h`
      : `Every ${liveIntervalMin}m`
  };

  const projectCount = projects?.length || 0;
  const projectCapacityPct = Math.min(100, Math.round((projectCount / limits.maxProjects) * 100));

  const filteredProjects = useMemo(() => {
    if (!projects) return [];
    if (!searchQuery.trim()) return projects;
    return projects.filter((p) =>
      p.name.toLowerCase().includes(searchQuery.toLowerCase().trim())
    );
  }, [projects, searchQuery]);

  const openCreateModal = (presetType?: EndpointProtocol) => {
    setFormError('');
    setProjectName('');
    setEndpointName('');
    setEndpointUrl('');
    setAuthToken('');
    if (presetType) {
      setConnectNow(true);
      setEndpointType(presetType);
    } else {
      setConnectNow(true);
      setEndpointType('mcp');
    }
    setModalOpen(true);
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanProjectName = projectName.trim();
    if (!cleanProjectName) {
      setFormError('Enter a project name to continue.');
      return;
    }

    const wantsEndpoint = connectNow && endpointUrl.trim().length > 0;
    if (connectNow && !endpointUrl.trim()) {
      setFormError(
        'Enter an endpoint URL or JSON schema, or toggle off "Connect first endpoint now" to start with an empty project.'
      );
      return;
    }

    try {
      setSubmitting(true);

      const newProj = await api<ProjectData>('/projects', {
        method: 'POST',
        body: { name: cleanProjectName, agents: [] }
      });

      if (wantsEndpoint && newProj?._id) {
        const defaultDepName =
          endpointName.trim() ||
          (endpointType === 'api'
            ? 'OpenAPI REST Contract'
            : endpointType === 'openai'
            ? 'OpenAI Tools Contract'
            : 'MCP Server');

        try {
          const depRes = await api<{
            firstScan?: string;
            error?: string;
            changesCount?: number;
          }>(`/projects/${newProj._id}/dependencies`, {
            method: 'POST',
            body: {
              name: defaultDepName,
              url: endpointUrl.trim(),
              type: endpointType,
              ...(authToken.trim()
                ? { authType: 'bearer', authToken: authToken.trim() }
                : { authType: 'none' })
            }
          });

          triggerSync();
          closeCreateModal();

          if (depRes.firstScan === 'error') {
            toast.warning(
              `Project "${cleanProjectName}" created, but the initial scan failed: ${depRes.error || 'Could not reach the endpoint.'}`
            );
          } else if ((depRes.changesCount ?? 0) > 0) {
            toast.warning(
              `Project "${cleanProjectName}" created with ${depRes.changesCount} initial security finding(s).`
            );
          } else {
            toast.success(`Project "${cleanProjectName}" created and baseline snapshot saved.`);
          }

          navigate(`/app/projects/${newProj._id}`);
          return;
        } catch (depErr: any) {
          // Project already exists; surface the REAL endpoint error directly and reload projects list
          triggerSync();
          await reload();
          toast.warning(
            `Project "${cleanProjectName}" was created, but adding the endpoint failed: ${depErr?.message || 'Invalid endpoint URL.'}`
          );
          closeCreateModal();
          navigate(`/app/projects/${newProj._id}`);
          return;
        }
      }

      toast.success(`Project "${cleanProjectName}" created.`);
      closeCreateModal();
      triggerSync();
      await reload();

      if (newProj?._id) {
        navigate(`/app/projects/${newProj._id}`);
      }
    } catch (err: any) {
      setFormError(err?.message || 'Could not create project. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteProject = async (id: string) => {
    try {
      await api(`/projects/${id}`, { method: 'DELETE' });
      triggerSync();
      await reload();
      toast.success('Project deleted.');
    } catch (err: any) {
      toast.error(err?.message || 'Could not delete project.');
    }
  };

  const quickStarters: Array<{
    type: EndpointProtocol;
    title: string;
    subtitle: string;
    icon: typeof Server;
    badge: string;
  }> = [
    {
      type: 'mcp',
      title: 'Monitor an MCP Server',
      subtitle: 'Connect any HTTP or SSE MCP endpoint to watch tool schemas and catch prompt poisoning.',
      icon: Server,
      badge: 'MCP'
    },
    {
      type: 'api',
      title: 'Monitor an OpenAPI / REST API',
      subtitle: 'Point to any OpenAPI 3.0 or Swagger JSON spec to catch breaking field or enum changes.',
      icon: Globe,
      badge: 'REST'
    },
    {
      type: 'openai',
      title: 'Check OpenAI Tool Schemas',
      subtitle: 'Paste a JSON tool array or enter a URL returning OpenAI function definitions.',
      icon: Code2,
      badge: 'OpenAI'
    }
  ];

  return (
    <div className="space-y-8 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0D0D0C] font-sans">
            Projects
          </h1>
          <p className="text-sm text-[#6B675C] mt-1">
            Each project groups your monitored MCP servers, OpenAPI / REST endpoints, agents, and alerts.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 self-start sm:self-auto">
          <Button
            variant="outline"
            onClick={() => navigate('/app/billing')}
            className="text-xs font-semibold py-2 px-3.5 border-[#DCD8CB] bg-white hover:bg-[#FAF9F5] flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#1F5A3A]" />
            <span>Plan Limits</span>
          </Button>

          <Button
            variant="primary"
            onClick={() => openCreateModal()}
            className="text-xs font-bold py-2 px-4 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>New Project</span>
          </Button>
        </div>
      </div>

      {/* Pending Team Invitations */}
      {pendingInvites && pendingInvites.length > 0 && (
        <div className="rounded-2xl border border-[#1F5A3A]/30 bg-white p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[#1F5A3A]">
            <Users className="w-4 h-4 shrink-0" />
            <span>Pending Team Invitations ({pendingInvites.length})</span>
          </div>
          <div className="divide-y divide-[#DCD8CB]">
            {pendingInvites.map((inv) => {
              const projName =
                typeof inv.projectId === 'object' && inv.projectId?.name
                  ? inv.projectId.name
                  : 'Shared Project';
              return (
                <div
                  key={inv._id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-bold text-[#0D0D0C]">{projName}</span>{' '}
                    <span className="text-[#6B675C]">
                      · Invited by {inv.invitedByEmail} as{' '}
                      <strong className="capitalize text-[#0D0D0C]">{inv.role}</strong>
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="primary"
                    loading={acceptingInviteId === inv._id}
                    onClick={() => handleAcceptPendingInvite(inv._id)}
                    className="text-xs py-1.5 px-4 self-start sm:self-auto whitespace-nowrap shrink-0"
                  >
                    Accept Invite
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Clean Plan Usage Strip */}
      <div className="bg-white border border-[#DCD8CB] rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-0.5">
          <div className="text-sm font-bold text-[#0D0D0C] capitalize">
            {userPlan} Plan · {limits.interval} scans
          </div>
          <p className="text-xs text-[#6B675C]">
            Using <strong>{projectCount}</strong> of{' '}
            <strong>{limits.maxProjects >= 5000 ? 'Unlimited' : limits.maxProjects}</strong> projects
          </p>
        </div>

        <div className="flex items-center gap-3 w-full md:w-64">
          <div className="flex-1 bg-[#F3F1EA] h-2 rounded-full overflow-hidden border border-[#DCD8CB]/60">
            <div
              className={`h-full transition-all duration-300 ${
                projectCapacityPct >= 100
                  ? 'bg-[#D8341B]'
                  : projectCapacityPct >= 75
                  ? 'bg-[#E56D00]'
                  : 'bg-[#0D0D0C]'
              }`}
              style={{ width: `${projectCapacityPct}%` }}
            />
          </div>
          <span className="font-mono text-xs font-bold text-[#0D0D0C] shrink-0">
            {projectCount}/{limits.maxProjects >= 5000 ? '∞' : limits.maxProjects}
          </span>
        </div>
      </div>

      {/* Main Content */}
      {loading && !projects ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : projects && projects.length === 0 ? (
        <div className="space-y-6">
          <div className="rounded-2xl border border-[#DCD8CB] bg-white p-8 sm:p-10 text-center space-y-5">
            <div className="w-14 h-14 rounded-2xl bg-[#F3F1EA] border border-[#DCD8CB] flex items-center justify-center mx-auto text-[#0D0D0C]">
              <FolderGit2 className="w-7 h-7" />
            </div>
            <div className="max-w-md mx-auto space-y-1.5">
              <h2 className="text-xl font-extrabold font-sans text-[#0D0D0C]">
                Create your first project
              </h2>
              <p className="text-sm text-[#6B675C]">
                Pick what you want to monitor below — MCP server, OpenAPI / REST API, or OpenAI tools.
              </p>
            </div>
            <div>
              <Button onClick={() => openCreateModal()} className="text-xs font-bold px-5 py-2.5">
                <Plus className="w-4 h-4 mr-1.5" />
                Create Project
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {quickStarters.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.type}
                  type="button"
                  onClick={() => openCreateModal(item.type)}
                  className="text-left rounded-2xl border border-[#DCD8CB] bg-white p-5 hover:border-[#0D0D0C] hover:shadow-md transition-all cursor-pointer flex flex-col justify-between gap-4 group"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="w-10 h-10 rounded-xl bg-[#F3F1EA] group-hover:bg-[#0D0D0C] group-hover:text-[#C8F031] transition-colors flex items-center justify-center text-[#0D0D0C]">
                        <Icon className="w-5 h-5" />
                      </div>
                      <span className="font-mono text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#F3F1EA] text-[#6B675C]">
                        {item.badge}
                      </span>
                    </div>
                    <div>
                      <h3 className="font-bold text-sm text-[#0D0D0C]">{item.title}</h3>
                      <p className="text-xs text-[#6B675C] mt-1 leading-relaxed">{item.subtitle}</p>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-[#0D0D0C] group-hover:text-[#1F5A3A]">
                    Start with {item.badge} →
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-[#9A978B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search projects..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3.5 py-2 text-xs bg-white border border-[#DCD8CB] rounded-xl text-[#0D0D0C] placeholder-[#9A978B] focus:outline-hidden focus:border-[#0D0D0C]"
              />
            </div>

            <div className="text-xs text-[#6B675C] self-end sm:self-center">
              Showing <strong>{filteredProjects.length}</strong> of{' '}
              <strong>{projects?.length || 0}</strong> projects
            </div>
          </div>

          {filteredProjects.length === 0 ? (
            <div className="rounded-2xl border border-[#DCD8CB] bg-white p-8 text-center text-sm text-[#6B675C]">
              No projects match &ldquo;{searchQuery}&rdquo;.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {filteredProjects.map((proj) => (
                <ProjectCard
                  key={proj._id}
                  project={proj}
                  onDelete={handleDeleteProject}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Unified Create Project + Connect Endpoint Modal */}
      {isCreateModalOpen &&
        createPortal(
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#0D0D0C]/55 backdrop-blur-xs">
            <div className="bg-white border border-[#DCD8CB] rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 sm:p-7 shadow-2xl space-y-5 my-auto">
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#DCD8CB]">
                <div>
                  <h2 className="text-lg font-extrabold font-sans text-[#0D0D0C]">
                    Create New Project
                  </h2>
                  <p className="text-xs text-[#6B675C] mt-0.5">
                    Name your workspace and optionally connect your first endpoint right away.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeCreateModal}
                  aria-label="Close modal"
                  className="p-1.5 text-[#6B675C] hover:text-[#0D0D0C] rounded-lg hover:bg-[#F3F1EA] transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-[#FFF5F3] border border-[#D8341B]/30 text-xs text-[#D8341B] flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="font-medium leading-relaxed">{formError}</span>
                </div>
              )}

              <form onSubmit={handleCreateProject} className="space-y-5">
                <Input
                  label="Project Name"
                  placeholder="e.g. Checkout Agent, Billing API Monitor"
                  required
                  autoFocus
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                />

                {/* Toggle: Connect endpoint now vs empty project */}
                <div className="rounded-xl border border-[#DCD8CB] bg-[#FAF9F5] p-4 space-y-4">
                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <div>
                      <span className="text-xs font-bold text-[#0D0D0C] block">
                        Connect your first endpoint now
                      </span>
                      <span className="text-[11px] text-[#6B675C] block">
                        We will scan it right away and lock your first baseline.
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={connectNow}
                      onChange={(e) => {
                        setConnectNow(e.target.checked);
                        setFormError('');
                      }}
                      className="w-4 h-4 rounded accent-[#0D0D0C] cursor-pointer shrink-0"
                    />
                  </label>

                  {connectNow && (
                    <div className="space-y-4 pt-3 border-t border-[#DCD8CB]">
                      {/* Protocol Selector Cards */}
                      <div className="space-y-1.5">
                        <label className="block text-xs font-semibold text-[#0D0D0C]">
                          What are you connecting?
                        </label>
                        <div className="grid grid-cols-3 gap-2">
                          {[
                            { id: 'mcp' as const, label: 'MCP Server', sub: 'HTTP / SSE', icon: Server },
                            { id: 'api' as const, label: 'OpenAPI / REST', sub: 'JSON Spec', icon: Globe },
                            { id: 'openai' as const, label: 'OpenAI Tools', sub: 'URL or JSON', icon: Code2 }
                          ].map((opt) => {
                            const Icon = opt.icon;
                            const active = endpointType === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => setEndpointType(opt.id)}
                                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                                  active
                                    ? 'bg-[#0D0D0C] text-white border-[#0D0D0C]'
                                    : 'bg-white text-[#0D0D0C] border-[#DCD8CB] hover:border-[#0D0D0C]'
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
                        label="Endpoint Name (Optional)"
                        placeholder={
                          endpointType === 'api'
                            ? 'e.g. Stripe REST API'
                            : endpointType === 'openai'
                            ? 'e.g. Support Functions'
                            : 'e.g. GitHub MCP'
                        }
                        value={endpointName}
                        onChange={(e) => setEndpointName(e.target.value)}
                      />

                      {endpointType === 'openai' ? (
                        <div className="space-y-1.5">
                          <label className="block text-xs font-semibold text-[#0D0D0C]">
                            Tools URL or JSON Array
                          </label>
                          <textarea
                            rows={3}
                            value={endpointUrl}
                            onChange={(e) => setEndpointUrl(e.target.value)}
                            placeholder='https://api.example.com/tools.json or [{"type":"function","function":{"name":"lookup_user"}}]'
                            className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD8CB] bg-white font-mono text-xs text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C] resize-y"
                          />
                        </div>
                      ) : (
                        <Input
                          label={endpointType === 'api' ? 'OpenAPI / REST JSON URL' : 'MCP Endpoint URL'}
                          type="url"
                          placeholder={
                            endpointType === 'api'
                              ? 'https://petstore3.swagger.io/api/v3/openapi.json'
                              : 'https://mcp.your-domain.com/mcp'
                          }
                          value={endpointUrl}
                          onChange={(e) => setEndpointUrl(e.target.value)}
                        />
                      )}

                      <div className="space-y-1">
                        <Input
                          label="Bearer Token / API Key (Optional)"
                          type="password"
                          placeholder="Leave blank if endpoint is public"
                          value={authToken}
                          onChange={(e) => setAuthToken(e.target.value)}
                        />
                        <p className="text-[11px] text-[#6B675C] flex items-center gap-1">
                          <Lock className="w-3 h-3 text-[#1F5A3A]" />
                          <span>Tokens are encrypted at rest.</span>
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="pt-1 flex items-center justify-end gap-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={submitting}
                    onClick={closeCreateModal}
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
                    {connectNow ? 'Create & Scan Baseline' : 'Create Project'}
                  </Button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
