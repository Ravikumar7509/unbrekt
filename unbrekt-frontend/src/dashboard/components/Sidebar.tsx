import { useState } from 'react';
import type { FC } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import type { LucideIcon } from 'lucide-react';
import {
  LayoutDashboard,
  FolderGit2,
  GitCompare,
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
import { triggerSync, useApi } from '../hooks/useApi';
import { UpgradeModal } from './UpgradeModal';
import logoImg from '../../assets/Neon Lime U Logo Icon.png';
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
  badgeColor?: string;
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
  const [upgradeOpen, setUpgradeOpen] = useState(false);

  const { data: overviewData } = useApi<OverviewQuick>('/overview');
  const { data: projects } = useApi<ProjectData[]>('/projects');
  const { data: planData } = useApi<PlanQuota>('/plan');

  // Determine currently selected project from URL pathname for drawer switcher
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
      badgeColor: 'bg-[#D8341B] text-white',
      isActive: location.pathname.startsWith('/app/changes')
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
      isActive: location.pathname === '/app/settings'
    },
    {
      label: 'Help & Support',
      to: '/app/support',
      icon: LifeBuoy,
      isActive: location.pathname === '/app/support'
    }
  ];

  const renderSidebar = (isMobileDrawer = false) => {
    // When rendered inside mobile drawer, NEVER collapse—always show full labels, brand title, and names!
    const isCollapsed = isMobileDrawer ? false : collapsed;

    return (
      <div className={`flex flex-col h-full bg-white border-r border-[#DCD8CB] select-none justify-between transition-all duration-300 relative ${isCollapsed ? 'w-[68px]' : 'w-[240px]'}`}>
        {/* Sleek Floating Collapse/Expand Button on Right Border (Only on desktop sidebar, not inside mobile drawer) */}
        {!isMobileDrawer && (
          <button
            type="button"
            onClick={onToggleCollapse}
            className="hidden lg:flex absolute -right-3 top-6 z-40 w-6 h-6 rounded-full bg-white border border-[#DCD8CB] hover:border-[#0D0D0C] shadow-xs items-center justify-center text-[#6B675C] hover:text-[#0D0D0C] transition-all cursor-pointer"
            title={isCollapsed ? "Expand sidebar (Ctrl+B)" : "Collapse sidebar (Ctrl+B)"}
            aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {isCollapsed ? (
              <ChevronRight className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
            )}
          </button>
        )}

        {/* Top Part: Brand & Navigation */}
        <div>
          {/* Brand Header */}
          <div className={`h-[65px] border-b border-[#DCD8CB] flex items-center shrink-0 ${isCollapsed ? 'px-3 justify-center' : 'px-5 sm:px-6 justify-between'}`}>
            <Link to="/app" onClick={onClose} className="group flex items-center gap-2.5">
              <img src={logoImg} alt="Unbrekt Logo" className="w-7 h-7 object-contain shrink-0" />
              {!isCollapsed && (
                <span className="font-extrabold text-lg tracking-tight font-sans text-[#0D0D0C]">
                  UNBREKT
                </span>
              )}
            </Link>

            {/* Mobile Close Button (Only in Mobile Drawer) */}
            {isMobileDrawer && (
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-[#6B675C] hover:text-[#0D0D0C] hover:bg-[#F3F1EA] rounded-lg transition-colors cursor-pointer"
                aria-label="Close sidebar"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Mobile & Tablet Drawer Project Switcher */}
          {isMobileDrawer && projects && projects.length > 0 && (
            <div className="px-3.5 pt-3 pb-2 border-b border-[#DCD8CB]/70 bg-[#F3F1EA]/30">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#9A978B] font-bold mb-1.5 flex items-center gap-1.5">
                <FolderGit2 className="w-3 h-3 text-[#9A978B]" />
                <span>Active Project</span>
              </div>
              <div className="relative">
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
                    onClose();
                  }}
                  className="w-full text-xs font-mono font-bold bg-white text-[#0D0D0C] pl-2.5 pr-7 py-2 rounded-lg border border-[#DCD8CB] hover:border-[#0D0D0C] focus:outline-hidden cursor-pointer appearance-none truncate transition-colors shadow-2xs"
                >
                  <option value="all">All Projects ({projects.length})</option>
                  {projects.map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-[#6B675C] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          )}

          {/* 5 Core Navigation Links */}
          <div className={`space-y-1.5 ${isCollapsed ? 'p-2' : 'p-3.5'}`}>
            {!isCollapsed && (
              <div className="px-3 py-1.5 text-[10px] font-mono uppercase tracking-wider text-[#9A978B] font-bold">
                Monitor & Control
              </div>
            )}

            {navItems.map((item) => {
              const Icon = item.icon;
              const linkClasses = `relative flex items-center rounded-lg text-xs font-semibold font-mono tracking-wide transition-colors ${
                isCollapsed
                  ? `justify-center p-2.5 ${item.isActive ? 'bg-[#0D0D0C] text-[#C8F031] shadow-xs' : 'text-[#6B675C] hover:text-[#0D0D0C] hover:bg-[#F3F1EA]'}`
                  : `justify-between px-3 py-2.5 ${item.isActive ? 'bg-[#0D0D0C] text-[#C8F031] shadow-xs' : 'text-[#6B675C] hover:text-[#0D0D0C] hover:bg-[#F3F1EA]'}`
              }`;

              return (
                <Link
                  key={item.label}
                  to={item.to}
                  onClick={onClose}
                  className={linkClasses}
                  title={isCollapsed ? item.label : undefined}
                >
                  <div className={`flex items-center ${isCollapsed ? 'justify-center' : 'gap-2.5'}`}>
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        item.isActive ? 'text-[#C8F031]' : 'text-[#6B675C]'
                      }`}
                    />
                    {!isCollapsed && <span>{item.label}</span>}
                  </div>

                  {item.badge !== null && item.badge !== undefined && (
                    isCollapsed ? (
                      <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#D8341B] ring-2 ring-white" />
                    ) : (
                      <span
                        className={`text-[9px] font-mono px-1.5 py-0.5 rounded-full font-bold uppercase tracking-wider ${
                          item.badgeColor || 'bg-[#D8341B] text-white'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )
                  )}
                </Link>
              );
            })}

            {isSuperAdmin && (
              <div className={`pt-2 mt-2 border-t border-[#DCD8CB]/70 ${isCollapsed ? 'text-center' : ''}`}>
                {!isCollapsed && (
                  <div className="px-3 py-1 text-[10px] font-mono uppercase tracking-wider text-[#9A978B] font-bold">
                    Governance
                  </div>
                )}
                <Link
                  to="/admin"
                  onClick={onClose}
                  className={`flex items-center rounded-lg text-xs font-semibold font-mono tracking-wide transition-colors ${
                    isCollapsed
                      ? `justify-center p-2.5 ${location.pathname === '/admin' ? 'bg-[#0D0D0C] text-[#C8F031] shadow-xs' : 'text-[#1F5A3A] bg-[#C8F031]/25 hover:bg-[#C8F031]/40 border border-[#1F5A3A]/10'}`
                      : `justify-between px-3 py-2.5 ${location.pathname === '/admin' ? 'bg-[#0D0D0C] text-[#C8F031] shadow-xs' : 'text-[#1F5A3A] bg-[#C8F031]/25 hover:bg-[#C8F031]/40 border border-[#1F5A3A]/10'}`
                  }`}
                  title={isCollapsed ? "Super Admin" : undefined}
                >
                  <div className={`flex items-center ${isCollapsed ? 'justify-center' : 'gap-2.5'}`}>
                    <ShieldCheck className="w-4 h-4 shrink-0 text-[#1F5A3A]" />
                    {!isCollapsed && <span>Super Admin</span>}
                  </div>
                  {!isCollapsed && (
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-full font-bold uppercase bg-[#1F5A3A] text-white">
                      ROOT
                    </span>
                  )}
                </Link>
              </div>
            )}
          </div>
        </div>

        {/* Bottom Part: Plan Usage Widget & Upgrade Trigger */}
        <div className={`border-t border-[#DCD8CB] bg-[#F3F1EA]/40 ${isCollapsed ? 'p-2 flex justify-center' : 'p-3.5'}`}>
          {isCollapsed ? (
            <button
              type="button"
              onClick={() => setUpgradeOpen(true)}
              className="p-2.5 rounded-xl border border-[#DCD8CB] bg-white hover:border-[#0D0D0C] transition-colors cursor-pointer shadow-2xs text-[#0D0D0C] relative group"
              title={`${plan.toUpperCase()} PLAN · ${serversMonitored}/${maxServers} Endpoints (Click to Upgrade)`}
            >
              <Layers className="w-4 h-4 text-[#0D0D0C]" />
              <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-[#C8F031] ring-2 ring-white" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setUpgradeOpen(true)}
              className="w-full text-left p-3 rounded-xl border border-[#DCD8CB] bg-white hover:border-[#0D0D0C] transition-colors cursor-pointer space-y-2 group shadow-2xs"
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#0D0D0C] flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[#C8F031]" />
                  {plan.toUpperCase()} PLAN
                </span>
                <span className="text-[10px] font-mono font-bold text-[#E56D00] group-hover:underline">
                  {plan.toLowerCase() === 'enterprise' ? 'Plan Details' : 'Upgrade'}
                </span>
              </div>

              <div className="flex items-center justify-between text-[11px] font-mono text-[#6B675C]">
                <span className="flex items-center gap-1">
                  <Layers className="w-3 h-3 text-[#9A978B]" />
                  Dependencies
                </span>
                <span className="font-bold text-[#0D0D0C]">
                  {serversMonitored} / {maxServers}
                </span>
              </div>

              <div className="w-full bg-[#DCD8CB] h-1.5 rounded-full overflow-hidden">
                <div
                  className="bg-[#0D0D0C] h-full transition-all duration-300"
                  style={{
                    width: `${Math.min(100, Math.round((serversMonitored / Math.max(1, maxServers)) * 100))}%`
                  }}
                />
              </div>
            </button>
          )}
        </div>

        <UpgradeModal
          isOpen={upgradeOpen}
          onClose={() => {
            setUpgradeOpen(false);
            triggerSync();
          }}
        />
      </div>
    );
  };

  return (
    <>
      {/* Desktop Persistent Sidebar (Visible on lg: 1024px and up) */}
      <aside
        className={`hidden lg:block shrink-0 h-screen sticky top-0 transition-all duration-300 ease-in-out z-20 ${
          collapsed ? 'w-[68px]' : 'w-[240px]'
        }`}
      >
        {renderSidebar(false)}
      </aside>

      {/* Mobile & Tablet Drawer Overlay (For all screens < 1024px, ALWAYS renders with full names) */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex overflow-hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
              className="fixed inset-0 bg-[#0D0D0C]/50 backdrop-blur-xs cursor-pointer"
              onClick={onClose}
              aria-hidden="true"
            />

            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{
                type: 'spring',
                damping: 30,
                stiffness: 300,
                mass: 0.8
              }}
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
