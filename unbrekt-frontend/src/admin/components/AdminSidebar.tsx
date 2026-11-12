import type { FC } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import type { LucideIcon } from 'lucide-react';
import {
  Users,
  Server,
  Activity,
  Mail,
  CreditCard,
  Sliders,
  ToggleRight,
  History,
  X,
  ChevronLeft,
  ChevronRight,
  ArrowLeft
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { siteConfig } from '../../config/site';
import logoImg from '../../assets/Neon Lime U Logo Icon.png';
import type { AdminMetrics, AdminTab } from '../adminTypes';

interface AdminSidebarProps {
  activeTab: AdminTab;
  onSelectTab: (tab: AdminTab) => void;
  metrics?: AdminMetrics | null;
  mobileOpen: boolean;
  onClose: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

interface AdminNavItem {
  id: AdminTab;
  label: string;
  icon: LucideIcon;
  badge?: number | null;
  badgeClass?: string;
  dotClass?: string;
}

export const AdminSidebar: FC<AdminSidebarProps> = ({
  activeTab,
  onSelectTab,
  metrics,
  mobileOpen,
  onClose,
  collapsed = false,
  onToggleCollapse
}) => {
  const { user } = useAuth();

  const platformItems: AdminNavItem[] = [
    {
      id: 'users',
      label: 'Users',
      icon: Users,
      badge: typeof metrics?.totalUsers === 'number' ? metrics.totalUsers : null,
      badgeClass: 'bg-[#F3F1EA] text-[#0D0D0C]'
    },
    {
      id: 'dependencies',
      label: 'Dependencies',
      icon: Server,
      badge: typeof metrics?.totalDependencies === 'number' ? metrics.totalDependencies : null,
      badgeClass: 'bg-[#F3F1EA] text-[#0D0D0C]'
    },
    {
      id: 'logs',
      label: 'Drifts & Alerts',
      icon: Activity
    },
    {
      id: 'inquiries',
      label: 'Inquiries',
      icon: Mail,
      badge: (metrics?.newInquiriesCount || 0) > 0 ? metrics?.newInquiriesCount : null,
      badgeClass: 'bg-[#D8341B] text-white',
      dotClass: 'bg-[#D8341B]'
    }
  ];

  const billingConfigItems: AdminNavItem[] = [
    {
      id: 'transactions',
      label: 'Payments / UTR',
      icon: CreditCard,
      badge: (metrics?.pendingPaymentsCount || 0) > 0 ? metrics?.pendingPaymentsCount : null,
      badgeClass: 'bg-[#C8F031] text-[#0D0D0C]',
      dotClass: 'bg-[#F59E0B]'
    },
    {
      id: 'pricing',
      label: 'Price & Quotas',
      icon: Sliders
    },
    {
      id: 'controls',
      label: 'Live Controls',
      icon: ToggleRight
    },
    {
      id: 'audit',
      label: 'Audit Logs',
      icon: History
    }
  ];

  const handleSelect = (tab: AdminTab) => {
    onSelectTab(tab);
    onClose();
  };

  const renderNavGroup = (items: AdminNavItem[], isCollapsed: boolean) =>
    items.map((item) => {
      const Icon = item.icon;
      const isActive = activeTab === item.id;

      const btnClasses = `w-full relative flex items-center rounded-lg text-xs font-semibold font-mono tracking-wide transition-colors cursor-pointer ${
        isCollapsed
          ? `justify-center p-2.5 ${
              isActive
                ? 'bg-[#0D0D0C] text-[#C8F031] shadow-xs'
                : 'text-[#6B675C] hover:text-[#0D0D0C] hover:bg-[#F3F1EA]'
            }`
          : `justify-between gap-2 px-3 py-2.5 ${
              isActive
                ? 'bg-[#0D0D0C] text-[#C8F031] shadow-xs'
                : 'text-[#6B675C] hover:text-[#0D0D0C] hover:bg-[#F3F1EA]'
            }`
      }`;

      return (
        <button
          key={item.id}
          type="button"
          onClick={() => handleSelect(item.id)}
          className={btnClasses}
          title={isCollapsed ? item.label : undefined}
          aria-label={isCollapsed ? item.label : undefined}
          aria-current={isActive ? 'page' : undefined}
        >
          <div className={`flex items-center min-w-0 ${isCollapsed ? 'justify-center' : 'gap-2.5'}`}>
            <Icon
              className={`w-4 h-4 shrink-0 ${
                isActive ? 'text-[#C8F031]' : 'text-[#6B675C]'
              }`}
            />
            {!isCollapsed && <span className="truncate">{item.label}</span>}
          </div>

          {item.badge !== null && item.badge !== undefined && (
            isCollapsed ? (
              item.dotClass ? (
                <span className={`absolute top-1.5 right-1.5 w-2 h-2 rounded-full ${item.dotClass} ring-2 ring-white`} />
              ) : null
            ) : (
              <span
                className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full font-bold uppercase tracking-wider whitespace-nowrap shrink-0 ${
                  isActive && !item.dotClass
                    ? 'bg-white/15 text-[#C8F031]'
                    : item.badgeClass || 'bg-[#F3F1EA] text-[#0D0D0C]'
                }`}
              >
                {item.badge}
              </span>
            )
          )}
        </button>
      );
    });

  const renderSidebar = (isMobileDrawer = false) => {
    const isCollapsed = isMobileDrawer ? false : collapsed;

    return (
      <div
        className={`flex flex-col h-full bg-white border-r border-[#DCD8CB] select-none justify-between transition-all duration-300 relative ${
          isCollapsed ? 'w-[68px]' : 'w-[240px]'
        }`}
      >
        {/* Floating Collapse/Expand Toggle on Desktop */}
        {!isMobileDrawer && (
          <button
            type="button"
            onClick={onToggleCollapse}
            className="hidden lg:flex absolute -right-3 top-6 z-40 w-6 h-6 rounded-full bg-white border border-[#DCD8CB] hover:border-[#0D0D0C] shadow-xs items-center justify-center text-[#6B675C] hover:text-[#0D0D0C] transition-all cursor-pointer"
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

        {/* Top Header + Navigation Links */}
        <div className="flex flex-col flex-1 min-h-0">
          {/* Brand Header matching Dashboard Sidebar */}
          <div
            className={`h-[65px] border-b border-[#DCD8CB] flex items-center shrink-0 ${
              isCollapsed ? 'px-3 justify-center' : 'px-5 justify-between gap-2'
            }`}
          >
            <button
              type="button"
              onClick={() => handleSelect('users')}
              className="group flex items-center gap-2.5 min-w-0 cursor-pointer"
            >
              <img
                src={logoImg}
                alt={`${siteConfig.name} Logo`}
                className="w-7 h-7 object-contain shrink-0"
              />
              {!isCollapsed && (
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-extrabold text-lg tracking-tight font-sans text-[#0D0D0C] uppercase truncate">
                    {siteConfig.name}
                  </span>
                  <span className="text-[9px] font-mono font-bold uppercase bg-[#C8F031] text-[#0D0D0C] px-1.5 py-0.5 rounded shrink-0">
                    Admin
                  </span>
                </div>
              )}
            </button>

            {isMobileDrawer && (
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-[#6B675C] hover:text-[#0D0D0C] hover:bg-[#F3F1EA] rounded-lg transition-colors cursor-pointer shrink-0"
                aria-label="Close sidebar"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Scrollable Navigation Sections */}
          <nav
            aria-label="Super-Admin Sections"
            className={`flex-1 overflow-y-auto ${isCollapsed ? 'p-2 space-y-1.5' : 'p-3.5 space-y-1.5'}`}
          >
            {!isCollapsed && (
              <div className="px-3 py-1 text-[10px] font-mono uppercase tracking-wider text-[#9A978B] font-bold">
                Platform Operations
              </div>
            )}
            <div className="space-y-1">
              {renderNavGroup(platformItems, isCollapsed)}
            </div>

            <div className={`pt-2.5 mt-2.5 border-t border-[#DCD8CB]/70 space-y-1`}>
              {!isCollapsed && (
                <div className="px-3 py-1 text-[10px] font-mono uppercase tracking-wider text-[#9A978B] font-bold">
                  Billing &amp; Controls
                </div>
              )}
              {renderNavGroup(billingConfigItems, isCollapsed)}
            </div>
          </nav>
        </div>

        {/* Bottom Footer Widget: Security Status & Return to Dashboard Console */}
        <div
          className={`border-t border-[#DCD8CB] bg-[#F3F1EA]/40 shrink-0 ${
            isCollapsed ? 'p-2 flex justify-center' : 'p-3.5'
          }`}
        >
          {isCollapsed ? (
            <Link
              to="/app"
              onClick={onClose}
              className="p-2.5 rounded-xl border border-[#DCD8CB] bg-white hover:border-[#0D0D0C] transition-colors shadow-2xs text-[#0D0D0C] relative flex items-center justify-center"
              title="Return to Dashboard Console"
              aria-label="Return to Dashboard Console"
            >
              <ArrowLeft className="w-4 h-4 text-[#0D0D0C]" />
              <span
                className={`absolute -top-1 -right-1 w-2 h-2 rounded-full ring-2 ring-white ${
                  user?.twoFactorEnabled ? 'bg-[#1F5A3A]' : 'bg-[#F59E0B]'
                }`}
              />
            </Link>
          ) : (
            <Link
              to="/app"
              onClick={onClose}
              className="block w-full text-left p-3 rounded-xl border border-[#DCD8CB] bg-white hover:border-[#0D0D0C] transition-colors space-y-2 group shadow-2xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#0D0D0C] flex items-center gap-1.5 truncate">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      user?.twoFactorEnabled ? 'bg-[#1F5A3A]' : 'bg-[#F59E0B]'
                    }`}
                  />
                  <span className="truncate">
                    {user?.twoFactorEnabled ? '2FA ACTIVE' : '2FA OFF'}
                  </span>
                </span>
                <span className="text-[10px] font-mono font-bold text-[#1F5A3A] group-hover:underline whitespace-nowrap shrink-0">
                  Open Console
                </span>
              </div>

              <div className="flex items-center gap-2 text-xs font-mono font-bold text-[#0D0D0C]">
                <ArrowLeft className="w-3.5 h-3.5 text-[#6B675C] shrink-0" />
                <span className="truncate">Dashboard View</span>
              </div>
            </Link>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Persistent Sidebar (>= 1024px) */}
      <aside
        className={`hidden lg:block shrink-0 h-screen sticky top-0 transition-all duration-300 ease-in-out z-20 ${
          collapsed ? 'w-[68px]' : 'w-[240px]'
        }`}
      >
        {renderSidebar(false)}
      </aside>

      {/* Mobile & Tablet Slide-Out Drawer (< 1024px) */}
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
