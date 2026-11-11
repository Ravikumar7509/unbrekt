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
import { UpgradeModal } from './components/UpgradeModal';
import { 
  Plus, 
  Box, 
  Sparkles, 
  X, 
  AlertCircle, 
  ShieldCheck, 
  Search, 
  ArrowRight,
  Database,
  Cpu,
  Globe,
  CreditCard,
  Bot,
  Zap,
  Users,
  CheckCircle2
} from 'lucide-react';

const PLAN_LIMITS: Record<string, { maxProjects: number; maxDeps: number; interval: string }> = {
  free: { maxProjects: 1, maxDeps: 3, interval: 'Every 24h' },
  developer: { maxProjects: 5, maxDeps: 20, interval: 'Every 60m' },
  team: { maxProjects: 20, maxDeps: 100, interval: 'Every 15m' },
  pro: { maxProjects: 100, maxDeps: 500, interval: 'Every 5m' },
  enterprise: { maxProjects: 10000, maxDeps: 10000, interval: 'Every 5m' }
};

interface StarterTemplate {
  name: string;
  desc: string;
  icon: any;
  tag: string;
  agents: Array<{ name: string; tools: string[] }>;
  server?: {
    name: string;
    url: string;
    type: 'mcp' | 'openai' | 'api';
  };
}

interface PendingInviteSummary {
  _id: string;
  projectId: { _id: string; name: string } | string;
  invitedByEmail: string;
  role: 'admin' | 'editor' | 'viewer';
  expiresAt: string;
}

export default function ProjectsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: projects, error, loading, reload } = useApi<ProjectData[]>('/projects');
  const { data: pendingInvites, reload: reloadInvites } =
    useApi<PendingInviteSummary[]>('/projects/invites/pending');

  const [inviteBanner, setInviteBanner] = useState<{
    type: 'success' | 'error';
    message: string;
    projectId?: string;
  } | null>(null);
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
        setInviteBanner({
          type: 'success',
          message: `Joined team workspace "${res.projectName}" as ${res.role.toUpperCase()}.`,
          projectId: res.projectId
        });
        setSearchParams({}, { replace: true });
        triggerSync();
        await Promise.all([reload(), reloadInvites()]);
      } catch (err: any) {
        if (!active) return;
        setInviteBanner({
          type: 'error',
          message: err?.message || 'Unable to accept team invitation.'
        });
        setSearchParams({}, { replace: true });
      }
    });
    return () => {
      active = false;
    };
  }, [searchParams, setSearchParams, reload, reloadInvites]);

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
      setInviteBanner({
        type: 'success',
        message: `Joined team workspace "${res.projectName}" as ${res.role.toUpperCase()}.`,
        projectId: res.projectId
      });
      triggerSync();
      await Promise.all([reload(), reloadInvites()]);
    } catch (err: any) {
      setInviteBanner({
        type: 'error',
        message: err?.message || 'Unable to accept team invitation.'
      });
    } finally {
      setAcceptingInviteId(null);
    }
  };

  const [modalOpen, setModalOpen] = useState(false);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState<StarterTemplate | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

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

  // 5 World-Class Pre-configured Starter Templates
  const starterTemplates: StarterTemplate[] = [
    {
      name: 'Stripe Billing Sentinel',
      desc: 'Detect breaking changes in Stripe OpenAPI REST schemas, payment parameters, and checkout endpoints.',
      icon: CreditCard,
      tag: 'FinTech / SaaS API',
      agents: [
        {
          name: 'billing-agent',
          tools: ['stripe_charge', 'create_subscription', 'create_customer', 'refund']
        }
      ],
      server: {
        name: 'Stripe SaaS API Contract',
        url: 'https://api.stripe.com/v1/schemas/openapi',
        type: 'api'
      }
    },
    {
      name: 'GitHub Agent MCP',
      desc: 'Monitor schema drift and tool-poisoning risks across GitHub issue, PR creation, commit history, and review tools.',
      icon: Cpu,
      tag: 'Developer MCP',
      agents: [
        {
          name: 'dev-agent',
          tools: ['create_issue', 'create_pull_request', 'get_commit_history']
        }
      ],
      server: {
        name: 'GitHub MCP Server',
        url: 'https://mcp.github.com/v1',
        type: 'mcp'
      }
    },
    {
      name: 'OpenAI Function Calling',
      desc: 'Enforce strict JSON schema validation and track prompt tool signature drift across LLM deployments.',
      icon: Sparkles,
      tag: 'LLM Provider',
      agents: [
        {
          name: 'support-agent',
          tools: ['lookup_user', 'fetch_order_status', 'submit_ticket']
        }
      ],
      server: {
        name: 'OpenAI Strict Tools Contract',
        url: JSON.stringify([
          {
            type: 'function',
            function: {
              name: 'lookup_user',
              description: 'Look up a verified customer profile by email or customer ID.',
              strict: true,
              parameters: {
                type: 'object',
                properties: {
                  customer_id: { type: 'string', description: 'Unique customer identifier' }
                },
                required: ['customer_id'],
                additionalProperties: false
              }
            }
          },
          {
            type: 'function',
            function: {
              name: 'fetch_order_status',
              description: 'Retrieve read-only shipping and invoice state for an order.',
              strict: true,
              parameters: {
                type: 'object',
                properties: {
                  order_id: { type: 'string' }
                },
                required: ['order_id'],
                additionalProperties: false
              }
            }
          },
          {
            type: 'function',
            function: {
              name: 'submit_ticket',
              description: 'Create a customer support escalation ticket.',
              strict: true,
              parameters: {
                type: 'object',
                properties: {
                  customer_id: { type: 'string' },
                  summary: { type: 'string' }
                },
                required: ['customer_id', 'summary'],
                additionalProperties: false
              }
            }
          }
        ]),
        type: 'openai'
      }
    },
    {
      name: 'PostgreSQL DB Sentinel',
      desc: 'Track automated schema drift, SQL agent table queries, and column type mutations.',
      icon: Database,
      tag: 'Database MCP',
      agents: [
        {
          name: 'sql-analyst-agent',
          tools: ['execute_query', 'describe_table', 'export_schema']
        }
      ],
      server: {
        name: 'Postgres MCP Bridge',
        url: 'https://mcp.supabase.co/v1/postgres',
        type: 'mcp'
      }
    },
    {
      name: 'Brave Search & Tools MCP',
      desc: 'Web browsing, search tool schemas, and rate-limit contracts for research bots.',
      icon: Globe,
      tag: 'Web Tool MCP',
      agents: [
        {
          name: 'research-agent',
          tools: ['brave_web_search', 'fetch_webpage_content', 'summarize_sources']
        }
      ],
      server: {
        name: 'Brave Search MCP Endpoint',
        url: 'https://api.search.brave.com/mcp/v1',
        type: 'mcp'
      }
    }
  ];

  const filteredProjects = useMemo(() => {
    if (!projects) return [];
    if (!searchQuery.trim()) return projects;
    return projects.filter((p) =>
      p.name.toLowerCase().includes(searchQuery.toLowerCase().trim())
    );
  }, [projects, searchQuery]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectName.trim()) return;

    try {
      setSubmitting(true);
      setFormError('');

      // Create project with pre-configured agent mappings if template selected
      const newProj = await api<ProjectData>('/projects', {
        method: 'POST',
        body: {
          name: projectName.trim(),
          agents: selectedTemplate ? selectedTemplate.agents : []
        }
      });

      // If template includes server, provision dependency
      if (selectedTemplate?.server && newProj?._id) {
        try {
          await api(`/projects/${newProj._id}/dependencies`, {
            method: 'POST',
            body: {
              name: selectedTemplate.server.name,
              url: selectedTemplate.server.url,
              type: selectedTemplate.server.type
            }
          });
        } catch {
          // If public demo URL times out during initial network fetch, gracefully continue
        }
      }

      setProjectName('');
      setSelectedTemplate(null);
      setModalOpen(false);
      triggerSync();
      await reload();

      // Navigate directly into newly provisioned project
      if (newProj?._id) {
        navigate(`/app/projects/${newProj._id}`);
      }
    } catch (err: any) {
      setFormError(err.message || 'Failed to create project.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelectTemplate = (template: StarterTemplate) => {
    setSelectedTemplate(template);
    setProjectName(template.name);
    setFormError('');
    setModalOpen(true);
  };

  const handleOpenBlankModal = () => {
    setSelectedTemplate(null);
    setProjectName('');
    setFormError('');
    setModalOpen(true);
  };

  const handleDeleteProject = async (id: string) => {
    await api(`/projects/${id}`, { method: 'DELETE' });
    triggerSync();
    await reload();
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-200">
      {/* 1. Modern 2026 Hero Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#DCD8CB]/70">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 mb-1.5">
            <span className="w-2 h-2 rounded-full bg-[#1F5A3A]" />
            <span className="font-mono text-xs uppercase tracking-wider text-[#1F5A3A] font-bold">
              Autonomous Sentinel Workspace
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0D0D0C] font-sans uppercase">
            Workspace Projects
          </h1>
          <p className="text-xs sm:text-sm text-[#6B675C] mt-1 font-mono max-w-xl leading-relaxed">
            Automated monitoring of MCP Streamable HTTP / SSE servers, local CLI <code className="text-[#0D0D0C]">stdio</code> snapshots, OpenAPI contracts, and OpenAI tools against schema drift and tool poisoning.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 self-start sm:self-auto">
          <Button
            variant="outline"
            onClick={() => setUpgradeModalOpen(true)}
            className="font-mono text-xs uppercase tracking-wider py-2.5 px-3.5 border-[#DCD8CB] hover:bg-white flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#1F5A3A]" />
            <span>Manage Plan</span>
          </Button>

          <Button
            variant="primary"
            onClick={handleOpenBlankModal}
            className="font-mono text-xs uppercase tracking-wider py-2.5 px-4 flex items-center gap-2 shadow-xs whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>New Project</span>
          </Button>
        </div>
      </div>

      {/* Pending Workspace Invitations */}
      {inviteBanner && (
        <div
          className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 text-xs font-mono ${
            inviteBanner.type === 'success'
              ? 'bg-[#E3EFE7] border-[#1F5A3A]/30 text-[#1F5A3A]'
              : 'bg-[#FDE7E2] border-[#D8341B]/30 text-[#D8341B]'
          }`}
        >
          <div className="flex items-center gap-2">
            {inviteBanner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span className="font-semibold">{inviteBanner.message}</span>
            {inviteBanner.projectId && (
              <button
                type="button"
                onClick={() => navigate(`/app/projects/${inviteBanner.projectId}`)}
                className="underline font-bold ml-1 cursor-pointer"
              >
                Open Workspace →
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setInviteBanner(null)}
            className="p-0.5 hover:opacity-75 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {pendingInvites && pendingInvites.length > 0 && (
        <div className="rounded-2xl border border-[#1F5A3A]/30 bg-white p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-[#1F5A3A]">
            <Users className="w-4 h-4" />
            <span>Pending Team Workspace Invitations ({pendingInvites.length})</span>
          </div>
          <div className="divide-y divide-[#DCD8CB]">
            {pendingInvites.map((inv) => {
              const projName =
                typeof inv.projectId === 'object' && inv.projectId?.name
                  ? inv.projectId.name
                  : 'Shared Workspace';
              return (
                <div
                  key={inv._id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 font-mono text-xs"
                >
                  <div>
                    <span className="font-bold text-[#0D0D0C]">{projName}</span>{' '}
                    <span className="text-[#6B675C]">
                      · Invited by {inv.invitedByEmail} as{' '}
                      <strong className="uppercase text-[#0D0D0C]">{inv.role}</strong>
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="primary"
                    loading={acceptingInviteId === inv._id}
                    onClick={() => handleAcceptPendingInvite(inv._id)}
                    className="text-xs py-1.5 px-4 font-mono uppercase tracking-wider self-start sm:self-auto"
                  >
                    Accept Invite
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. Quota Capacity Bar */}
      <div className="bg-white border border-[#DCD8CB] rounded-xl p-4 sm:p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0D0D0C]" />
            <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#0D0D0C]">
              Workspace Quota Meter ({userPlan.toUpperCase()} TIER)
            </span>
          </div>
          <p className="font-mono text-xs text-[#6B675C]">
            Using <strong>{projectCount}</strong> of <strong>{limits.maxProjects}</strong> allowed active projects. Scan cadence: {limits.interval}.
          </p>
        </div>

        <div className="flex items-center gap-4 w-full md:w-64">
          <div className="flex-1 bg-[#F3F1EA] h-2 rounded-full overflow-hidden border border-[#DCD8CB]">
            <div
              className={`h-full transition-all duration-300 ${
                projectCapacityPct >= 100
                  ? 'bg-[#D8341B]'
                  : projectCapacityPct >= 70
                  ? 'bg-[#E56D00]'
                  : 'bg-[#0D0D0C]'
              }`}
              style={{ width: `${projectCapacityPct}%` }}
            />
          </div>
          <span className="font-mono text-xs font-bold text-[#0D0D0C] shrink-0">
            {projectCount}/{limits.maxProjects}
          </span>
        </div>
      </div>

      {/* 3. Projects Grid or Empty State with Templates */}
      {loading && !projects ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : projects && projects.length === 0 ? (
        /* Empty State with Pre-configured Starter Templates */
        <div className="space-y-8">
          <div className="rounded-2xl border border-[#DCD8CB] bg-white p-8 sm:p-12 text-center shadow-xs space-y-6">
            <div className="w-16 h-16 rounded-2xl bg-[#F3F1EA] border border-[#DCD8CB] flex items-center justify-center mx-auto text-[#0D0D0C]">
              <Box className="w-8 h-8" />
            </div>

            <div className="max-w-md mx-auto space-y-2">
              <h3 className="text-xl font-bold font-sans uppercase tracking-tight text-[#0D0D0C]">
                No Projects Yet
              </h3>
              <p className="text-xs sm:text-sm text-[#6B675C] font-mono leading-relaxed">
                Create a project to start tracking breaking changes across your AI agents and MCP dependencies.
              </p>
            </div>

            <div className="pt-2">
              <Button onClick={handleOpenBlankModal} className="font-mono text-xs uppercase font-bold tracking-wider">
                <Plus className="w-4 h-4 mr-1.5" />
                Create Blank Project
              </Button>
            </div>
          </div>

          {/* Quick-Start Template Cards */}
          <div className="space-y-4">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-[#1F5A3A]" />
                <span className="text-xs font-mono uppercase tracking-wider font-bold text-[#0D0D0C]">
                  Launch with a Pre-configured Template
                </span>
              </div>
              <span className="text-xs font-mono text-[#6B675C] font-semibold">1-Click Auto-Setup</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {starterTemplates.map((t, idx) => {
                const Icon = t.icon;
                const agent = t.agents[0];
                return (
                  <div
                    key={idx}
                    onClick={() => handleSelectTemplate(t)}
                    className="group rounded-xl border border-[#DCD8CB] bg-white p-5 hover:border-[#0D0D0C] hover:shadow-md transition-all cursor-pointer flex flex-col justify-between"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="w-9 h-9 rounded-lg bg-[#F3F1EA] text-[#0D0D0C] group-hover:bg-[#0D0D0C] group-hover:text-[#C8F031] transition-colors flex items-center justify-center">
                          <Icon className="w-5 h-5" />
                        </div>
                        <span className="text-[10px] font-mono uppercase font-bold text-[#6B675C] bg-[#F3F1EA] px-2 py-0.5 rounded border border-[#DCD8CB]/50">
                          {t.tag}
                        </span>
                      </div>

                      <div>
                        <h4 className="text-sm font-bold font-sans text-[#0D0D0C] group-hover:text-[#1F5A3A] transition-colors">
                          {t.name}
                        </h4>
                        <p className="text-xs text-[#6B675C] font-mono mt-1 leading-relaxed">
                          {t.desc}
                        </p>
                      </div>

                      {/* Pre-mapped Agent Pill */}
                      {agent && (
                        <div className="pt-2 border-t border-[#DCD8CB]/40 flex items-center gap-2">
                          <Bot className="w-3.5 h-3.5 text-[#1F5A3A]" />
                          <span className="text-[11px] font-mono text-[#0D0D0C] font-semibold">
                            {agent.name}
                          </span>
                          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-[#C8F031]/30 text-[#0D0D0C] font-bold">
                            {agent.tools.length} tools
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="pt-4 mt-3 border-t border-[#DCD8CB]/50 flex items-center justify-between text-xs font-mono text-[#0D0D0C] font-bold group-hover:text-[#1F5A3A]">
                      <span>Use Template</span>
                      <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* Projects List Grid with Search Bar */
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            {/* Search Input */}
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-[#9A978B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search projects by name..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3.5 py-2 text-xs font-mono bg-white border border-[#DCD8CB] rounded-lg text-[#0D0D0C] placeholder-[#9A978B] focus:outline-hidden focus:border-[#1F5A3A]"
              />
            </div>

            <div className="text-xs font-mono text-[#6B675C] self-end sm:self-center">
              Showing <strong>{filteredProjects.length}</strong> of{' '}
              <strong>{projects?.length || 0}</strong> projects
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 sm:gap-6">
            {filteredProjects.map((proj) => (
              <ProjectCard
                key={proj._id}
                project={proj}
                onDelete={handleDeleteProject}
              />
            ))}
          </div>

          {/* Quick-Launch Templates Banner for Existing Users */}
          <div className="pt-6 border-t border-[#DCD8CB]/70 space-y-4">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-mono uppercase tracking-wider font-bold text-[#6B675C]">
                Add Another Project from Pre-configured Template
              </span>
              <span className="text-xs font-mono text-[#9A978B]">5 Ready Stacks</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {starterTemplates.map((t, idx) => {
                const Icon = t.icon;
                const agent = t.agents[0];
                return (
                  <div
                    key={idx}
                    onClick={() => handleSelectTemplate(t)}
                    className="group rounded-xl border border-[#DCD8CB] bg-white p-4 hover:border-[#0D0D0C] transition-all cursor-pointer flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Icon className="w-4 h-4 text-[#0D0D0C]" />
                          <h4 className="text-xs font-bold font-sans text-[#0D0D0C] group-hover:text-[#1F5A3A] transition-colors">
                            {t.name}
                          </h4>
                        </div>
                        <span className="text-[9px] font-mono uppercase font-bold text-[#6B675C] bg-[#F3F1EA] px-1.5 py-0.5 rounded">
                          {t.tag}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#6B675C] font-mono leading-relaxed line-clamp-2">
                        {t.desc}
                      </p>
                      {agent && (
                        <div className="text-[10px] font-mono text-[#1F5A3A] font-semibold flex items-center gap-1">
                          <Bot className="w-3 h-3" />
                          <span>Auto-maps: {agent.name} ({agent.tools.length} tools)</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 4. New Project Creation Modal */}
      {modalOpen && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#0D0D0C]/50 backdrop-blur-xs">
          <div className="bg-white border border-[#DCD8CB] rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-5 animate-in fade-in zoom-in-95 duration-150 my-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#DCD8CB]">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-[#0D0D0C] text-[#C8F031] flex items-center justify-center">
                  <Sparkles className="w-3.5 h-3.5" />
                </div>
                <h3 className="text-base font-bold font-sans uppercase tracking-tight text-[#0D0D0C]">
                  {selectedTemplate ? `Launch ${selectedTemplate.name}` : 'Create New Project'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-[#6B675C] hover:text-[#0D0D0C] rounded-lg hover:bg-[#F3F1EA] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-lg bg-[#FDE7E2] border border-[#D8341B]/30 flex items-start gap-2 text-xs text-[#D8341B] font-mono">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            {/* Template Auto-Provisioning Preview Banner */}
            {selectedTemplate && (
              <div className="p-3.5 rounded-xl border border-[#C8F031]/60 bg-[#F3F1EA] space-y-2 font-mono text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#0D0D0C] flex items-center gap-1.5 uppercase text-[11px]">
                    <Zap className="w-3.5 h-3.5 text-[#1F5A3A]" />
                    Auto-Provisioning Blueprint:
                  </span>
                  <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-[#C8F031] text-[#0D0D0C]">
                    Ready to Deploy
                  </span>
                </div>

                <div className="text-[11px] text-[#44423C] space-y-1">
                  <div>
                    Agent: <strong className="text-[#0D0D0C]">{selectedTemplate.agents[0].name}</strong>
                  </div>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {selectedTemplate.agents[0].tools.map((t) => (
                      <span key={t} className="px-1.5 py-0.2 rounded text-[10px] bg-white border border-[#DCD8CB] text-[#0D0D0C]">
                        {t}
                      </span>
                    ))}
                  </div>
                  {selectedTemplate.server && (
                    <div className="pt-1 text-[#6B675C] space-y-0.5">
                      <div>
                        Contract: <strong className="text-[#0D0D0C]">{selectedTemplate.server.name}</strong>
                      </div>
                      <p className="text-[10px] text-[#6B675C]">
                        {selectedTemplate.server.type === 'openai'
                          ? 'Includes valid inline OpenAI strict tool JSON ready for immediate scanning.'
                          : 'Template blueprint URL — update in Dependencies tab to point at your live MCP/OpenAPI server if needed.'}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            <form onSubmit={handleCreateProject} className="space-y-4">
              <Input
                label="Project Name"
                placeholder="e.g. Stripe Billing Sentinel, Production Agents"
                required
                autoFocus
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                hint="You can keep the template name or customize it for your team."
              />

              <div className="pt-2 flex items-center justify-end gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setModalOpen(false)}
                  className="text-xs py-2 px-4 font-mono"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  loading={submitting}
                  className="text-xs py-2 px-5 font-mono uppercase tracking-wider font-bold shadow-xs"
                >
                  {selectedTemplate ? 'Deploy Project & Map Agents' : 'Create Project'}
                </Button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* 5. Subscription Upgrade Modal */}
      <UpgradeModal
        isOpen={upgradeModalOpen}
        onClose={() => setUpgradeModalOpen(false)}
      />
    </div>
  );
}
