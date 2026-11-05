import type { FC } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Menu, ChevronDown, FolderGit2, PanelLeftOpen } from 'lucide-react';
import { UserMenu } from './UserMenu';
import { useApi } from '../hooks/useApi';
import type { ProjectData } from './ProjectCard';
import { BrandLogo } from '../../shared/ui/BrandLogo';

interface TopbarProps {
  onOpenMobileMenu: () => void;
  title?: string;
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
}

interface OverviewQuick {
  openRisks: number;
}

export const Topbar: FC<TopbarProps> = ({
  onOpenMobileMenu,
  title = 'Overview',
  sidebarCollapsed = false,
  onToggleSidebar
}) => {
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
      {/* Left: Mobile Toggle, Desktop Unhide & Page Title & Breadcrumbs */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        {/* Mobile menu button */}
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="md:hidden p-2 text-[#6B675C] hover:text-[#0D0D0C] rounded-lg hover:bg-[#F3F1EA] transition-colors shrink-0 cursor-pointer"
          aria-label="Open navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Desktop Unhide Sidebar Button (Visible when sidebar is hidden) */}
        {sidebarCollapsed && (
          <button
            type="button"
            onClick={onToggleSidebar}
            className="hidden md:flex items-center gap-1.5 p-2 text-[#6B675C] hover:text-[#0D0D0C] rounded-lg hover:bg-[#F3F1EA] transition-colors shrink-0 cursor-pointer"
            title="Unhide sidebar (Ctrl+B)"
            aria-label="Unhide sidebar"
          >
            <PanelLeftOpen className="w-5 h-5" />
          </button>
        )}

        {/* Show mini Brand Logo when sidebar is hidden on desktop */}
        {sidebarCollapsed && (
          <Link to="/app" className="hidden md:flex items-center shrink-0 mr-1 group">
            <BrandLogo size="sm" />
          </Link>
        )}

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

        {/* Polished User Profile Menu */}
        <UserMenu hasAlerts={openRisks > 0} />
      </div>
    </header>
  );
};
