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
import { ErrorBox } from './components/ErrorBox';
import { Spinner } from './components/Spinner';
import { ConfirmDialog } from './components/ConfirmDialog';
import { ArrowLeft, Server, GitCompare, Bot, Layers, Sliders, Trash2 } from 'lucide-react';

export default function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const activeTab = searchParams.get('tab') || 'dependencies';

  const setTab = (tabName: string) => {
    setSearchParams({ tab: tabName });
  };

  const { data: project, error, loading, reload } = useApi<ProjectData>(
    id ? `/projects/${id}` : null
  );

  const tabs = useMemo(
    () => [
      { id: 'dependencies', label: 'Dependencies', icon: Server },
      { id: 'changes', label: 'Changes & Drift', icon: GitCompare },
      { id: 'agents', label: 'Agents Mapping', icon: Bot },
      { id: 'graph', label: 'Impact Graph', icon: Layers },
      { id: 'integrations', label: 'Integrations & PRs', icon: Sliders }
    ],
    []
  );

  const handleConfirmDelete = async () => {
    if (!project?._id) return;
    try {
      setDeleting(true);
      await api(`/projects/${project._id}`, { method: 'DELETE' });
      triggerSync();
      navigate('/app/projects');
    } catch (err: any) {
      alert(err.message || 'Failed to delete project');
      setDeleting(false);
      setShowDeleteConfirm(false);
    }
  };

  if (loading && !project) {
    return <Spinner label="Loading project..." />;
  }

  if (error || !project) {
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
    <div className="space-y-8 animate-in fade-in duration-200">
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
          <h1 className="text-xl sm:text-2xl lg:text-3xl font-extrabold uppercase tracking-tight text-[#0D0D0C] font-sans truncate">
            {project.name}
          </h1>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <div className="font-mono text-xs text-[#6B675C] bg-white px-2.5 py-1.5 rounded-lg border border-[#DCD8CB] flex items-center gap-1.5 shadow-2xs">
              <span className="text-[#9A978B]">ID:</span>
              <span className="text-[#0D0D0C] font-bold truncate max-w-[90px] sm:max-w-[140px] md:max-w-none" title={project._id}>
                {project._id}
              </span>
            </div>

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
        </div>
      </div>

      {/* Tabs Navigation */}
      <div className="relative border-b border-[#DCD8CB]">
        <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto pb-px scroll-smooth">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;

            return (
              <button
                key={tab.id}
                onClick={() => setTab(tab.id)}
                className={`flex items-center gap-2 px-3 py-2 sm:px-3.5 sm:py-2.5 font-mono text-xs font-bold uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer border-b-2 -mb-px shrink-0 ${
                  isActive
                    ? 'border-[#0D0D0C] text-[#0D0D0C] bg-white rounded-t-lg border-t border-x border-[#DCD8CB]'
                    : 'border-transparent text-[#6B675C] hover:text-[#0D0D0C] hover:bg-white/50 rounded-t-lg'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Panels */}
      <div>
        {activeTab === 'dependencies' && (
          <DependenciesTab
            projectId={project._id}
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
            onUpdate={reload}
          />
        )}
      </div>

      <ConfirmDialog
        isOpen={showDeleteConfirm}
        title="Delete Project"
        message={`Are you sure you want to delete "${project.name}"? All registered dependencies, historical schema snapshots, and drift change records will be permanently purged.`}
        confirmLabel="Delete Project"
        confirmVariant="danger"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setShowDeleteConfirm(false)}
      />
    </div>
  );
}
