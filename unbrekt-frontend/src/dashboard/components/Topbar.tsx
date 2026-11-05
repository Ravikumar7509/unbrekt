import type { FC } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Menu, Bell, ChevronDown, FolderGit2 } from 'lucide-react';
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

  // Determine currently selected project from URL pathname
  const activeProjectId = location.pathname.startsWith('/app/projects/')
    ? location.pathname.split('/app/projects/')[1]?.split('?')[0]?.split('/')[0]
    : 'all';

  // If the active project is not in the list (e.g. deleted), revert selection to 'all'
  const currentSelectValue = (projects || []).some((p) => p._id === activeProjectId)
    ? activeProjectId
    : 'all';

  return (
    <header className="sticky top-0 z-30 h-[65px] bg-white border-b border-[#DCD8CB] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
      {/* Left: Mobile Toggle & Page Title & Breadcrumbs */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="md:hidden p-2 text-[#6B675C] hover:text-[#0D0D0C] rounded-lg hover:bg-[#F3F1EA] transition-colors shrink-0"
          aria-label="Open navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2 min-w-0">
          <span className="font-extrabold text-sm sm:text-base lg:text-lg tracking-tight uppercase font-sans text-[#0D0D0C] whitespace-nowrap truncate">
            {title}
          </span>
          <span className="text-xs text-[#DCD8CB] font-mono hidden md:inline shrink-0">/</span>
          <span className="text-xs text-[#6B675C] font-mono uppercase tracking-wider hidden md:inline shrink-0">
            Console
          </span>
        </div>
      </div>

      {/* Right: Project Switcher, Notification Bell, User Menu */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {/* Project Switcher Dropdown (Controlled with real-time sync) */}
        {projects && projects.length > 0 && (
          <div className="relative hidden md:block">
            <select
              aria-label="Filter by project"
              value={currentSelectValue}
              onChange={(e) => {
                const val = e.target.value;
                if (val === 'all') {
                  navigate('/app/projects');
                } else {
                  navigate(`/app/projects/${val}`);
                }
              }}
              className="text-xs font-mono font-bold bg-[#F3F1EA]/80 hover:bg-[#F3F1EA] text-[#0D0D0C] pl-7 pr-7 py-1.5 rounded-lg border border-[#DCD8CB] focus:outline-hidden cursor-pointer appearance-none transition-colors max-w-[140px] lg:max-w-[200px] truncate"
            >
              <option value="all">All Projects ({projects.length})</option>
              {projects.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.name}
                </option>
              ))}
            </select>
            <FolderGit2 className="w-3.5 h-3.5 text-[#6B675C] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <ChevronDown className="w-3.5 h-3.5 text-[#6B675C] absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        )}

        {/* Notification Bell */}
        <Link
          to="/app/alerts"
          className="relative p-2 rounded-lg text-[#6B675C] hover:text-[#0D0D0C] hover:bg-[#F3F1EA] transition-colors"
          title="Alert Channels & Settings"
        >
          <Bell className="w-4 h-4" />
          {openRisks > 0 && (
            <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#D8341B] animate-pulse" />
          )}
        </Link>

        {/* Polished User Profile Menu */}
        <UserMenu />
      </div>
    </header>
  );
};
