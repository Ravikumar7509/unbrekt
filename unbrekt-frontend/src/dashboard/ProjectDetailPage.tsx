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
import { HeadingBackButton } from '../shared/ui/HeadingBackButton';
import {
  Trash2,
  ShieldAlert,
  Server,
  GitCompare,
  Bot,
  GitFork,
  Plug,
  Users
} from 'lucide-react';

export default function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const tabs = useMemo(
    () => [
      { id: 'dependencies', label: 'Endpoints', icon: Server },
      { id: 'changes', label: 'Changes', icon: GitCompare },
      { id: 'agents', label: 'Agents', icon: Bot },
      { id: 'graph', label: 'Blast Radius', icon: GitFork },
      { id: 'integrations', label: 'Integrations', icon: Plug },
      { id: 'team', label: 'Team', icon: Users }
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
      toast.error(err?.message || 'Could not delete project.');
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
          <HeadingBackButton fallback="/app/projects" label="Back to Projects" />
          <div className="rounded-2xl border border-[#DCD8CB] bg-white p-8 text-center shadow-xs space-y-3">
            <div className="w-11 h-11 rounded-xl bg-[#FDE7E2] text-[#D8341B] flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h2 className="font-sans font-bold text-lg text-[#0D0D0C]">
              {errorStatus === 403 ? 'Access Restricted' : 'Project Not Found'}
            </h2>
            <p className="text-sm text-[#6B675C] max-w-md mx-auto">
              {error || 'You do not have permission to view this project.'}
            </p>
            <div className="pt-2">
              <Link
                to="/app/projects"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0D0D0C] text-[#C8F031] text-xs font-bold hover:bg-[#2A2B31] transition-colors"
              >
                Back to Projects
              </Link>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <HeadingBackButton fallback="/app/projects" label="Back to Projects" />
        <ErrorBox message={error || 'Could not load project.'} onRetry={reload} />
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-4">
        <div className="space-y-2 min-w-0">
          <HeadingBackButton fallback="/app/projects" label="Back to Projects" />
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0D0D0C] font-sans truncate">
              {project.name}
            </h1>
            {project.callerRole && project.callerRole !== 'owner' && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize bg-[#ECE9DF] text-[#0D0D0C] shrink-0">
                {project.callerRole}
              </span>
            )}
          </div>
        </div>

        {(!project.callerRole || project.callerRole === 'owner') && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCD8CB] bg-white hover:border-[#D8341B]/40 hover:bg-[#FFF5F3] text-xs font-semibold text-[#6B675C] hover:text-[#D8341B] transition-colors cursor-pointer shrink-0"
              title="Delete Project"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>
        )}
      </div>

      {/* Clean Pill Section Switcher */}
      <nav aria-label="Project sections" className="overflow-x-auto pb-1">
        <div className="inline-flex items-center gap-1.5 p-1.5 rounded-2xl bg-[#EAE6DA]/80 border border-[#DCD8CB] min-w-full sm:min-w-0">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTab(tab.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                  isActive
                    ? 'bg-[#0D0D0C] text-[#C8F031] shadow-xs'
                    : 'text-[#6B675C] hover:text-[#0D0D0C] hover:bg-white/60'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Main Workspace Surface */}
      <div className="rounded-2xl border border-[#DCD8CB] bg-white p-4 sm:p-6 shadow-xs">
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

        {activeTab === 'graph' && <GraphTab projectId={project._id} />}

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

        {activeTab === 'team' && <TeamTab projectId={project._id} onUpdated={reload} />}
      </div>

      <ConfirmDialog
        isOpen={showDeleteConfirm}
        title="Delete Project?"
        message={`Delete "${project.name}" and all of its endpoints and change history?`}
        confirmLabel="Delete Project"
        confirmVariant="danger"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setShowDeleteConfirm(false)}
      />
    </div>
  );
}
