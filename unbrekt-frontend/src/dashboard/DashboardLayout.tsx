import { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Sidebar } from './components/Sidebar';
import { Topbar } from './components/Topbar';

/** Root layout wrapper for all authenticated dashboard pages. */
export default function DashboardLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  // Dynamic header title based on current path
  const getPageTitle = () => {
    if (location.pathname === '/app') return 'Overview';
    if (location.pathname === '/app/projects') return 'Projects';
    if (location.pathname.startsWith('/app/projects/')) return 'Project Details';
    if (location.pathname === '/app/changes') return 'Changes & Drift';
    if (location.pathname.startsWith('/app/changes/')) return 'Schema Diff';
    if (location.pathname === '/app/alerts') return 'Alert Channels';
    if (location.pathname === '/app/settings') return 'Account & Plan';
    return 'Console';
  };

  return (
    <div className="min-h-screen bg-[#F3F1EA] text-[#0D0D0C] flex flex-col md:flex-row selection:bg-[#C8F031] selection:text-[#0D0D0C]">
      {/* Sidebar Navigation */}
      <Sidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <Topbar onOpenMobileMenu={() => setMobileOpen(true)} title={getPageTitle()} />

        <AnimatePresence mode="wait">
          <motion.main
            key={location.pathname}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto"
          >
            <Outlet />
          </motion.main>
        </AnimatePresence>
      </div>
    </div>
  );
}
