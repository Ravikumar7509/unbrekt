import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useApi } from './hooks/useApi';
import type { ProjectData } from './components/ProjectCard';
import GraphTab from './tabs/GraphTab';
import { Spinner } from './components/Spinner';
import { ErrorBox } from './components/ErrorBox';
import { Button } from '../shared/ui/Button';
import { GitFork, Plus, FolderGit2, ChevronDown } from 'lucide-react';

export default function ImpactPage() {
  const { id } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const { data: projects, error, loading, reload } = useApi<ProjectData[]>('/projects');
  const [selectedIdDraft, setSelectedIdDraft] = useState<string>('');

  const selectedProject = useMemo(() => {
    if (!projects || projects.length === 0) return null;
    const requested = id || selectedIdDraft;
    return projects.find((p) => p._id === requested) || projects[0];
  }, [projects, id, selectedIdDraft]);

  if (loading && !projects) {
    return <Spinner label="Loading blast radius..." />;
  }

  if (error) {
    return <ErrorBox message={error} onRetry={reload} />;
  }

  if (!projects || projects.length === 0 || !selectedProject) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0D0D0C] font-sans">
            Blast Radius
          </h1>
          <p className="text-sm text-[#6B675C] mt-1">
            See which AI agents and workflows depend on each MCP server or API tool.
          </p>
        </div>

        <div className="rounded-2xl border border-[#DCD8CB] bg-white p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#F3F1EA] flex items-center justify-center mx-auto text-[#0D0D0C]">
            <GitFork className="w-6 h-6" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="text-lg font-bold text-[#0D0D0C]">No projects yet</h2>
            <p className="text-xs text-[#6B675C]">
              Create a project and add endpoints to visualize how changes impact your agents.
            </p>
          </div>
          <Button onClick={() => navigate('/app/projects?new=1')} className="text-xs font-bold">
            <Plus className="w-4 h-4 mr-1.5" />
            Create Project
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0D0D0C] font-sans">
            Blast Radius
          </h1>
          <p className="text-sm text-[#6B675C] mt-1">
            Trace upstream MCP servers and REST endpoints to the AI agents that rely on them.
          </p>
        </div>

        {projects.length > 1 && (
          <div className="relative self-start sm:self-auto">
            <select
              aria-label="Select project"
              value={selectedProject._id}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedIdDraft(nextId);
                navigate(`/app/impact/${nextId}`, { replace: true });
              }}
              className="text-xs font-semibold bg-white text-[#0D0D0C] pl-9 pr-8 py-2.5 rounded-xl border border-[#DCD8CB] focus:outline-hidden focus:border-[#0D0D0C] cursor-pointer appearance-none"
            >
              {projects.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.name}
                </option>
              ))}
            </select>
            <FolderGit2 className="w-3.5 h-3.5 text-[#6B675C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <ChevronDown className="w-3.5 h-3.5 text-[#6B675C] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-[#DCD8CB] bg-white p-4 sm:p-6 shadow-xs">
        <GraphTab projectId={selectedProject._id} />
      </div>
    </div>
  );
}
