import type { FC } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import type { LucideIcon } from 'lucide-react';
import {
  LayoutDashboard,
  FolderGit2,
  GitCompare,
  GitFork,
  Bell,
  Settings,
  LifeBuoy,
  X,
  Layers,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  ChevronDown
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { useApi } from '../hooks/useApi';
import { BrandLogo } from '../../shared/ui/BrandLogo';
import type { ProjectData } from './ProjectCard';

interface SidebarProps {
  mobileOpen: boolean;
  onClose: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  badge?: number | string | null;
  isActive: boolean;
}

interface OverviewQuick {
  openRisks: number;
  serversMonitored: number;
}

interface PlanQuota {
  plan: string;
  limits: {
    maxProjects: number;
    maxDependencies: number;
    scanIntervalMinutes: number;
  };
}

export const Sidebar: FC<SidebarProps> = ({
  mobileOpen,
  onClose,
  collapsed = false,
  onToggleCollapse
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();

  const { data: overviewData } = useApi<OverviewQuick>('/overview');
  const { data: projects } = useApi<ProjectData[]>('/projects');
  const { data: planData } = useApi<PlanQuota>('/plan');

  const activeProjectId = location.pathname.startsWith('/app/projects/')
    ? location.pathname.split('/app/projects/')[1]?.split('?')[0]?.split('/')[0]
    : 'all';

  const currentSelectValue = (projects || []).some((p) => p._id === activeProjectId)
    ? activeProjectId
    : 'all';

  const plan = (planData?.plan || user?.plan || 'free').toLowerCase();
  const isSuperAdmin = user?.role === 'admin';
  const serversMonitored = overviewData?.serversMonitored ?? 0;
  const fallbackMaxServers =
    plan === 'free' ? 3 : plan === 'developer' ? 20 : plan === 'team' ? 100 : 500;
  const maxServers = planData?.limits?.maxDependencies ?? fallbackMaxServers;
  const openRisks = overviewData?.openRisks ?? 0;

  const navItems: NavItem[] = [
    {
      label: 'Overview',
      to: '/app',
      icon: LayoutDashboard,
      isActive: location.pathname === '/app'
    },
    {
      label: 'Projects',
      to: '/app/projects',
      icon: FolderGit2,
      isActive: location.pathname.startsWith('/app/projects')
    },
    {
      label: 'Changes',
      to: '/app/changes',
      icon: GitCompare,
      badge: openRisks > 0 ? openRisks : null,
      isActive: location.pathname.startsWith('/app/changes')
    },
    {
      label: 'Blast Radius',
      to: '/app/impact',
      icon: GitFork,
      isActive: location.pathname.startsWith('/app/impact')
    },
    {
      label: 'Alerts',
      to: '/app/alerts',
      icon: Bell,
      isActive: location.pathname === '/app/alerts'
    },
    {
      label: 'Settings',
      to: '/app/settings',
      icon: Settings,
      isActive: location.pathname === '/app/settings' || location.pathname === '/app/billing'
    },
    {
      label: 'Help',
      to: '/app/support',
      icon: LifeBuoy,
      isActive: location.pathname === '/app/support'
    }
  ];

  const usagePct = Math.min(100, Math.round((serversMonitored / Math.max(1, maxServers)) * 100));

  const renderSidebar = (isMobileDrawer = false) => {
    const isCollapsed = isMobileDrawer ? false : collapsed;

    return (
      <div
        className={`flex flex-col h-full bg-[#0D0D0C] text-[#F3F1EA] border-r border-[#1F2127] select-none justify-between transition-all duration-300 relative ${
          isCollapsed ? 'w-[72px]' : 'w-[244px]'
        }`}
      >
        {!isMobileDrawer && (
          <button
            type="button"
            onClick={onToggleCollapse}
            className="hidden lg:flex absolute -right-3 top-6 z-40 w-6 h-6 rounded-full bg-white border border-[#DCD8CB] hover:border-[#0D0D0C] shadow-xs items-center justify-center text-[#0D0D0C] transition-all cursor-pointer"
            title={isCollapsed ? 'Expand sidebar (Ctrl+B)' : 'Collapse sidebar (Ctrl+B)'}
            aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {isCollapsed ? (
              <ChevronRight className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
            )}
          </button>
        )}

        <div>
          {/* Brand Header */}
          <div
            className={`h-[65px] border-b border-[#1F2127] flex items-center shrink-0 ${
              isCollapsed ? 'px-3 justify-center' : 'px-5 justify-between'
            }`}
          >
            <Link to="/app" onClick={onClose} className="group flex items-center gap-2.5">
              <BrandLogo
                size="md"
                showText={!isCollapsed}
                textClassName="!text-[#F3F1EA]"
              />
            </Link>

            {isMobileDrawer && (
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-[#9A978B] hover:text-[#F3F1EA] hover:bg-[#1B1D22] rounded-lg transition-colors cursor-pointer"
                aria-label="Close sidebar"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Mobile Drawer Quick Project Switcher */}
          {isMobileDrawer && projects && projects.length > 0 && (
            <div className="px-4 pt-3 pb-3 border-b border-[#1F2127] bg-[#14161A]">
              <div className="text-[11px] font-medium text-[#9A978B] mb-1.5 flex items-center gap-1.5">
                <FolderGit2 className="w-3.5 h-3.5 text-[#9A978B]" />
                <span>Jump to Project</span>
              </div>
              <div className="relative">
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
                    onClose();
                  }}
                  className="w-full text-xs font-medium bg-[#1C1F26] text-[#F3F1EA] pl-3 pr-8 py-2 rounded-lg border border-[#2C303A] focus:outline-hidden cursor-pointer appearance-none truncate"
                >
                  <option value="all">All Projects ({projects.length})</option>
                  {projects.map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-[#9A978B] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          )}

          {/* Primary Navigation */}
          <nav aria-label="Dashboard navigation" className={`space-y-1 ${isCollapsed ? 'p-2.5 pt-4' : 'p-3.5 pt-4'}`}>
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.label}
                  to={item.to}
                  onClick={onClose}
                  title={isCollapsed ? item.label : undefined}
                  className={`relative flex items-center rounded-xl text-sm transition-colors ${
                    isCollapsed ? 'justify-center p-3' : 'justify-between px-3.5 py-2.5'
                  } ${
                    item.isActive
                      ? 'bg-[#C8F031] text-[#0D0D0C] font-bold shadow-xs'
                      : 'text-[#A8A59A] hover:text-[#F3F1EA] hover:bg-[#191B20] font-medium'
                  }`}
                >
                  <div className={`flex items-center ${isCollapsed ? 'justify-center' : 'gap-3'}`}>
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        item.isActive ? 'text-[#0D0D0C]' : 'text-[#8E8B80]'
                      }`}
                    />
                    {!isCollapsed && <span>{item.label}</span>}
                  </div>

                  {item.badge !== null &&
                    item.badge !== undefined &&
                    (isCollapsed ? (
                      <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[#D8341B] ring-2 ring-[#0D0D0C]" />
                    ) : (
                      <span
                        className={`text-[11px] font-mono px-2 py-0.5 rounded-full font-bold ${
                          item.isActive
                            ? 'bg-[#0D0D0C] text-[#C8F031]'
                            : 'bg-[#D8341B] text-white'
                        }`}
                      >
                        {item.badge}
                      </span>
                    ))}
                </Link>
              );
            })}

            {isSuperAdmin && (
              <div className="pt-3 mt-3 border-t border-[#1F2127]">
                <Link
                  to="/admin"
                  onClick={onClose}
                  title={isCollapsed ? 'Admin Console' : undefined}
                  className={`flex items-center rounded-xl text-sm transition-colors ${
                    isCollapsed ? 'justify-center p-3' : 'gap-3 px-3.5 py-2.5'
                  } ${
                    location.pathname === '/admin'
                      ? 'bg-[#C8F031] text-[#0D0D0C] font-bold'
                      : 'text-[#C8F031] bg-[#16191F] hover:bg-[#1E222A] font-medium'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  {!isCollapsed && <span>Admin</span>}
                </Link>
              </div>
            )}
          </nav>
        </div>

        {/* Bottom Usage & Plan Card */}
        <div className={`border-t border-[#1F2127] ${isCollapsed ? 'p-2.5 flex justify-center' : 'p-3.5'}`}>
          {isCollapsed ? (
            <Link
              to="/app/billing"
              onClick={onClose}
              className="p-2.5 rounded-xl border border-[#262932] bg-[#15171C] hover:border-[#C8F031] transition-colors text-[#F3F1EA] relative"
              title={`${plan.toUpperCase()} Plan · ${serversMonitored}/${maxServers} endpoints`}
            >
              <Layers className="w-4 h-4 text-[#C8F031]" />
            </Link>
          ) : (
            <Link
              to="/app/billing"
              onClick={onClose}
              className="block w-full text-left p-3.5 rounded-xl border border-[#242730] bg-[#15171C] hover:border-[#C8F031]/60 transition-colors space-y-2.5 group"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#F3F1EA] capitalize flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#C8F031]" />
                  {plan} plan
                </span>
                <span className="text-[11px] font-semibold text-[#C8F031] group-hover:underline">
                  {plan === 'enterprise' ? 'Details' : 'Upgrade'}
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-[#9A978B]">
                  <span>Endpoints</span>
                  <span className="font-mono font-semibold text-[#F3F1EA]">
                    {serversMonitored} / {maxServers >= 5000 ? 'Unlimited' : maxServers}
                  </span>
                </div>
                <div className="w-full bg-[#242730] h-1.5 rounded-full overflow-hidden">
                  <div
                    className="bg-[#C8F031] h-full rounded-full transition-all duration-300"
                    style={{ width: `${usagePct}%` }}
                  />
                </div>
              </div>
            </Link>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      <aside
        className={`hidden lg:block shrink-0 h-screen sticky top-0 transition-all duration-300 ease-in-out z-20 ${
          collapsed ? 'w-[72px]' : 'w-[244px]'
        }`}
      >
        {renderSidebar(false)}
      </aside>

      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex overflow-hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className="fixed inset-0 bg-[#0D0D0C]/50 backdrop-blur-xs cursor-pointer"
              onClick={onClose}
              aria-hidden="true"
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 300, mass: 0.8 }}
              className="relative z-10 h-full shadow-2xl flex flex-col"
            >
              {renderSidebar(true)}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
