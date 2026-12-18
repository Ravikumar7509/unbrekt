import { useState, useEffect, useCallback } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Sidebar } from './components/Sidebar';
import { Topbar } from './components/Topbar';

/** Root layout wrapper for all authenticated dashboard pages. */
export default function DashboardLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    const saved = localStorage.getItem('unbrekt_sidebar_collapsed');
    if (saved !== null) return saved === 'true';
    return false;
  });
  const location = useLocation();

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('unbrekt_sidebar_collapsed', String(next));
      return next;
    });
  }, []);

  // Keyboard shortcut Ctrl+B or Cmd+B to toggle sidebar hide/unhide
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleSidebar]);

  const getPageTitle = () => {
    if (location.pathname === '/app') return 'Overview';
    if (location.pathname === '/app/projects') return 'Projects';
    if (location.pathname.startsWith('/app/projects/')) return 'Project Workspace';
    if (location.pathname === '/app/changes') return 'Changes';
    if (location.pathname.startsWith('/app/changes/')) return 'Change Details';
    if (location.pathname.startsWith('/app/impact')) return 'Blast Radius';
    if (location.pathname === '/app/alerts') return 'Alerts';
    if (location.pathname === '/app/billing') return 'Plans & Billing';
    if (location.pathname === '/app/settings') return 'Settings';
    if (location.pathname === '/app/support') return 'Help & Support';
    return 'Workspace';
  };

  return (
    <div className="min-h-screen bg-[#F3F1EA] text-[#0D0D0C] flex flex-col lg:flex-row selection:bg-[#C8F031] selection:text-[#0D0D0C]">
      {/* Sidebar Navigation */}
      <Sidebar
        mobileOpen={mobileOpen}
        onClose={() => setMobileOpen(false)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={toggleSidebar}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 transition-all duration-300">
        <Topbar
          onOpenMobileMenu={() => setMobileOpen(true)}
          title={getPageTitle()}
        />

        <AnimatePresence mode="wait">
          <motion.main
            key={location.pathname}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="flex-1 p-4 sm:p-6 lg:p-6 xl:p-8 max-w-7xl w-full mx-auto"
          >
            <Outlet />
          </motion.main>
        </AnimatePresence>
      </div>
    </div>
  );
}
