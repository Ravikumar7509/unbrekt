import type { FC } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Menu, ChevronDown, FolderGit2, Plus } from 'lucide-react';
import { UserMenu } from './UserMenu';
import { useApi } from '../hooks/useApi';
import type { ProjectData } from './ProjectCard';

interface TopbarProps {
  onOpenMobileMenu: () => void;
  title?: string;
}

interface OverviewQuick {
  openRisks: number;
}

export const Topbar: FC<TopbarProps> = ({ onOpenMobileMenu, title = 'Overview' }) => {
  const navigate = useNavigate();
  const location = useLocation();

  const { data: projects } = useApi<ProjectData[]>('/projects');
  const { data: overview } = useApi<OverviewQuick>('/overview');

  const openRisks = overview?.openRisks ?? 0;

  const activeProjectId = location.pathname.startsWith('/app/projects/')
    ? location.pathname.split('/app/projects/')[1]?.split('?')[0]?.split('/')[0]
    : location.pathname.startsWith('/app/impact/')
    ? location.pathname.split('/app/impact/')[1]?.split('?')[0]?.split('/')[0]
    : 'all';

  const currentSelectValue = (projects || []).some((p) => p._id === activeProjectId)
    ? activeProjectId
    : 'all';

  const isOnProjectsPage = location.pathname === '/app/projects';

  return (
    <header className="sticky top-0 z-30 h-[65px] bg-white border-b border-[#DCD8CB] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
      {/* Left: Mobile Menu Trigger + Crisp Breadcrumb */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="lg:hidden p-2 text-[#6B675C] hover:text-[#0D0D0C] rounded-lg hover:bg-[#F3F1EA] transition-colors shrink-0 cursor-pointer"
          aria-label="Open navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2 min-w-0 text-sm">
          <Link
            to="/app"
            className="hidden sm:inline text-[#6B675C] hover:text-[#0D0D0C] font-medium transition-colors shrink-0"
          >
            Workspace
          </Link>
          <span className="hidden sm:inline text-[#DCD8CB] shrink-0">/</span>
          <span className="font-bold text-[#0D0D0C] whitespace-nowrap truncate">
            {title}
          </span>
        </div>
      </div>

      {/* Right: Project Quick Switch + Quick Action + Profile */}
      <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
        {projects && projects.length > 0 && (
          <div className="relative hidden md:block">
            <select
              aria-label="Switch project"
              value={currentSelectValue}
              onChange={(e) => {
                const val = e.target.value;
                if (val === 'all') {
                  navigate('/app/projects');
                } else {
                  navigate(`/app/projects/${val}`);
                }
              }}
              className="text-xs font-medium bg-[#F3F1EA]/80 hover:bg-[#F3F1EA] text-[#0D0D0C] pl-8 pr-8 py-2 rounded-lg border border-[#DCD8CB] focus:outline-hidden cursor-pointer appearance-none transition-colors max-w-[170px] lg:max-w-[210px] truncate"
            >
              <option value="all">All Projects ({projects.length})</option>
              {projects.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.name}
                </option>
              ))}
            </select>
            <FolderGit2 className="w-3.5 h-3.5 text-[#6B675C] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <ChevronDown className="w-3.5 h-3.5 text-[#6B675C] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        )}

        {!isOnProjectsPage && (
          <Link
            to="/app/projects?new=1"
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] text-xs font-bold transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Project</span>
          </Link>
        )}

        <UserMenu hasAlerts={openRisks > 0} />
      </div>
    </header>
  );
};
