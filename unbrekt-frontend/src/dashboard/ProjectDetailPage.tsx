import { useMemo, useState } from 'react';
import { useParams, useSearchParams, Link, useNavigate } from 'react-router-dom';
import { useApi, triggerSync } from './hooks/useApi';
import { api } from '../shared/lib/api';
import type { ProjectData } from './components/ProjectCard';
import DependenciesTab from './tabs/DependenciesTab';
import ChangesTab from './tabs/ChangesTab';
import AgentsTab from './tabs/AgentsTab';
import GraphTab from './tabs/GraphTab';
import IntegrationsTab from './tabs/IntegrationsTab';
import TeamTab from './tabs/TeamTab';
import { ErrorBox } from './components/ErrorBox';
import { Spinner } from './components/Spinner';
import { ConfirmDialog } from './components/ConfirmDialog';
import { useToast } from '../shared/ui/useToast';
import { ArrowLeft, Trash2, ShieldAlert } from 'lucide-react';

export default function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const tabs = useMemo(
    () => [
      { id: 'dependencies', label: 'Dependencies', fullLabel: 'MCP Servers & Dependencies' },
      { id: 'changes', label: 'Changes', fullLabel: 'Changes & Drift' },
      { id: 'agents', label: 'Agents', fullLabel: 'Agents Mapping' },
      { id: 'graph', label: 'Impact Graph', fullLabel: 'Impact Graph' },
      { id: 'integrations', label: 'Integrations', fullLabel: 'Integrations & PRs' },
      { id: 'team', label: 'Team', fullLabel: 'Team Access' }
    ],
    []
  );

  const requestedTab = searchParams.get('tab') || 'dependencies';
  const activeTab = tabs.some((t) => t.id === requestedTab) ? requestedTab : 'dependencies';

  const setTab = (tabName: string) => {
    setSearchParams({ tab: tabName });
  };

  const { data: project, error, errorStatus, loading, reload } = useApi<ProjectData>(
    id ? `/projects/${id}` : null
  );

  const handleConfirmDelete = async () => {
    if (!project?._id) return;
    try {
      setDeleting(true);
      await api(`/projects/${project._id}`, { method: 'DELETE' });
      triggerSync();
      toast.success(`Project "${project.name}" deleted.`);
      navigate('/app/projects');
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete project');
      setDeleting(false);
      setShowDeleteConfirm(false);
    }
  };

  if (loading && !project) {
    return <Spinner label="Loading project..." />;
  }

  if (error || !project) {
    if (errorStatus === 403 || errorStatus === 404 || errorStatus === 400) {
      return (
        <div className="space-y-4">
          <Link
            to="/app/projects"
            className="inline-flex items-center gap-1.5 text-xs font-mono text-[#6B675C] hover:text-[#0D0D0C]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to My Projects</span>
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
                : 'HTTP 400 · Invalid Project ID'}
            </div>
            <h2 className="font-sans font-bold text-lg uppercase text-[#0D0D0C]">
              {errorStatus === 403 ? 'Project Access Restricted' : 'Project Not Found'}
            </h2>
            <p className="font-mono text-xs text-[#6B675C] max-w-md mx-auto">
              {error || 'You do not have permission to view this project.'}
            </p>
            <div className="pt-2">
              <Link
                to="/app/projects"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0D0D0C] text-[#C8F031] text-xs font-mono font-bold uppercase tracking-wider hover:bg-[#2A2B31] transition-colors"
              >
                Return to My Projects
              </Link>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <Link
          to="/app/projects"
          className="inline-flex items-center gap-1.5 text-xs font-mono text-[#6B675C] hover:text-[#0D0D0C]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Projects</span>
        </Link>
        <ErrorBox message={error || 'Project not found.'} onRetry={reload} />
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Top Breadcrumb & Title */}
      <div>
        <Link
          to="/app/projects"
          className="inline-flex items-center gap-1.5 text-xs font-mono text-[#6B675C] hover:text-[#0D0D0C] mb-3 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Projects</span>
        </Link>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="text-xl sm:text-2xl lg:text-3xl font-extrabold uppercase tracking-tight text-[#0D0D0C] font-sans truncate">
              {project.name}
            </h1>
            {project.callerRole && project.callerRole !== 'owner' && (
              <span className="px-2.5 py-0.5 rounded font-mono text-[11px] font-bold uppercase tracking-wider bg-[#ECE9DF] text-[#0D0D0C] shrink-0">
                {project.callerRole}
              </span>
            )}
          </div>

          {(!project.callerRole || project.callerRole === 'owner') && (
            <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCD8CB] hover:border-[#D8341B]/40 hover:bg-[#FDE7E2]/50 text-xs font-mono font-semibold text-[#6B675C] hover:text-[#D8341B] transition-colors cursor-pointer shrink-0"
                title="Delete Project"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Project</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Connected Folder Tabs + Unified Content Card */}
      <div>
        <nav aria-label="Project sections">
          {/* Mobile Switcher Attached to Top of Card */}
          <div className="grid grid-cols-2 sm:hidden gap-1.5 p-1.5 rounded-t-2xl border border-b-0 border-[#DCD8CB] bg-[#EAE6DA]/70">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;

              return (
                <button
                  key={tab.id}
                  type="button"
                  title={tab.fullLabel}
                  onClick={() => setTab(tab.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`px-3 py-2 font-sans text-xs whitespace-nowrap rounded-xl border transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-white text-[#0D0D0C] font-semibold border-[#DCD8CB] shadow-2xs'
                      : 'bg-transparent text-[#6B675C] hover:text-[#0D0D0C] font-medium border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Desktop 1-Row Connected Folder Tabs (Exact Minimal Clone) */}
          <div className="hidden sm:flex items-end gap-1 md:gap-2">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;

              return (
                <button
                  key={tab.id}
                  type="button"
                  title={tab.fullLabel}
                  onClick={() => setTab(tab.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`px-3 md:px-4 py-2.5 font-sans text-xs md:text-sm whitespace-nowrap rounded-t-xl border border-b-0 transition-colors cursor-pointer shrink-0 ${
                    isActive
                      ? 'bg-white text-[#0D0D0C] font-semibold border-[#DCD8CB] -mb-px relative z-10'
                      : 'bg-transparent text-[#6B675C] hover:text-[#0D0D0C] font-medium border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </nav>

        {/* Connected Tab Content Panel */}
        <div
          className={`rounded-b-2xl sm:rounded-tr-2xl border border-[#DCD8CB] bg-white p-4 sm:p-6 shadow-xs ${
            activeTab === 'dependencies' ? 'sm:rounded-tl-none' : 'sm:rounded-tl-2xl'
          }`}
        >
          {activeTab === 'dependencies' && (
            <DependenciesTab
              projectId={project._id}
              callerRole={project.callerRole}
              onNavigateToChanges={() => setTab('changes')}
            />
          )}

          {activeTab === 'changes' && (
            <ChangesTab
              projectId={project._id}
              onNavigateToAgents={() => setTab('agents')}
            />
          )}

          {activeTab === 'agents' && (
            <AgentsTab
              projectId={project._id}
              initialAgents={project.agents || []}
              defaultGithubRepo={project.githubRepo}
              callerRole={project.callerRole}
              onSaved={reload}
            />
          )}

          {activeTab === 'graph' && (
            <GraphTab projectId={project._id} />
          )}

          {activeTab === 'integrations' && (
            <IntegrationsTab
              projectId={project._id}
              initialSlackWebhook={project.slackWebhookUrl}
              initialGithubRepo={project.githubRepo}
              initialGithubToken={project.githubToken}
              hasGithubToken={project.hasGithubToken}
              initialGithubAuthMode={project.githubAuthMode}
              initialGithubInstallationId={project.githubInstallationId}
              callerRole={project.callerRole}
              onUpdate={reload}
            />
          )}

          {activeTab === 'team' && (
            <TeamTab projectId={project._id} onUpdated={reload} />
          )}
        </div>
      </div>

      <ConfirmDialog
        isOpen={showDeleteConfirm}
        title="Delete Project"
        message={`Delete "${project.name}"? All tools and scan history in this project will be lost.`}
        confirmLabel="Delete Project"
        confirmVariant="danger"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setShowDeleteConfirm(false)}
      />
    </div>
  );
}
