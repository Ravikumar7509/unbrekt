import { useState, useRef, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { useAuth } from '../../auth/AuthContext';
import { triggerSync, useApi } from '../hooks/useApi';
import { 
  Settings, 
  Sparkles, 
  LogOut, 
  ChevronDown, 
  Bell,
  LifeBuoy,
  ShieldCheck
} from 'lucide-react';
import { UpgradeModal } from './UpgradeModal';
import { ConfirmDialog } from './ConfirmDialog';
import { siteConfig } from '../../config/site';

interface PlanQuotaResponse {
  plan: string;
  limits: {
    maxProjects: number;
    maxDependencies: number;
  };
}

export function UserMenu({ hasAlerts = false }: { hasAlerts?: boolean } = {}) {
  const { user, logout } = useAuth();
  const { data: planData } = useApi<PlanQuotaResponse>('/plan');
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const email = user?.email || `developer@${siteConfig.name.toLowerCase()}.dev`;
  const plan = (planData?.plan || user?.plan || 'free').toUpperCase();
  const isSuperAdmin = user?.role === 'admin';
  const displayName = user?.name?.trim() || (
    email.split('@')[0]
      .replace(/[._-]/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
  ) || 'Developer';
  const initial = (displayName.charAt(0) || email.charAt(0) || 'U').toUpperCase();

  // Close when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleOpenLogoutConfirm = () => {
    setIsOpen(false);
    setShowLogoutConfirm(true);
  };

  const handleConfirmLogout = () => {
    setShowLogoutConfirm(false);
    logout();
    navigate('/login');
  };

  return (
    <>
      <div className="relative" ref={menuRef}>
        {/* Trigger Button */}
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className={`flex items-center gap-2.5 p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl border transition-all cursor-pointer select-none ${
            isOpen
              ? 'bg-[#F3F1EA] border-[#0D0D0C] shadow-xs'
              : 'bg-white border-[#DCD8CB] hover:border-[#0D0D0C]/40 hover:bg-[#F3F1EA]/50'
          }`}
          aria-expanded={isOpen}
          aria-haspopup="true"
        >
          {/* Avatar with status indicator */}
          <div className="relative">
            <div className="w-7 h-7 rounded-lg bg-[#0D0D0C] text-[#F3F1EA] flex items-center justify-center text-xs font-mono font-bold shadow-2xs">
              {initial}
            </div>
            <span
              className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full ring-2 ring-white ${
                hasAlerts ? 'bg-[#D8341B] animate-pulse' : 'bg-[#1F5A3A]'
              }`}
              title={hasAlerts ? 'Active drift alerts detected' : 'No active drift alerts'}
            />
          </div>

          {/* Name & Plan Badge */}
          <div className="hidden lg:flex flex-col text-left">
            <span className="text-xs font-sans font-bold text-[#0D0D0C] leading-tight max-w-[110px] xl:max-w-[150px] truncate">
              {displayName}
            </span>
            <span className="text-[10px] font-mono font-semibold text-[#6B675C] uppercase tracking-wider">
              {plan} TIER
            </span>
          </div>

          <ChevronDown
            className={`w-3.5 h-3.5 text-[#6B675C] transition-transform duration-200 ${
              isOpen ? 'rotate-180 text-[#0D0D0C]' : ''
            }`}
          />
        </button>

        {/* Polished Dropdown Menu */}
        <AnimatePresence>
          {isOpen && (
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              transition={{ duration: 0.15, ease: 'easeOut' }}
              className="absolute right-0 mt-2 w-72 sm:w-80 max-w-[calc(100vw-32px)] rounded-2xl border border-[#DCD8CB] bg-white shadow-xl z-50 overflow-hidden divide-y divide-[#DCD8CB]"
            >
              {/* Header Profile Summary */}
              <div className="p-4 bg-[#F3F1EA]/60 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold font-sans text-[#0D0D0C] truncate">
                      {displayName}
                    </p>
                    <p className="text-xs font-mono text-[#6B675C] break-all leading-snug mt-0.5 select-all" title={email}>
                      {email}
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider bg-[#C8F031] text-[#0D0D0C] shrink-0 border border-[#0D0D0C]/10">
                    {plan}
                  </span>
                </div>

                {/* Plan Capacity Indicator */}
                <div className="pt-2 border-t border-[#DCD8CB]/70 flex items-center justify-between text-[11px] font-mono">
                  <span className="text-[#6B675C]">Plan Quota:</span>
                  <span className="font-bold text-[#0D0D0C]">
                    {planData?.limits
                      ? plan === 'ENTERPRISE'
                        ? 'Custom Capacity'
                        : `${planData.limits.maxProjects} ${
                            planData.limits.maxProjects === 1 ? 'Project' : 'Projects'
                          } · ${planData.limits.maxDependencies} Dependencies`
                      : plan === 'FREE'
                      ? '1 Project · 3 Dependencies'
                      : plan === 'DEVELOPER'
                      ? '5 Projects · 20 Dependencies'
                      : plan === 'TEAM'
                      ? '20 Projects · 100 Dependencies'
                      : plan === 'PRO'
                      ? '100 Projects · 500 Dependencies'
                      : 'Custom Capacity'}
                  </span>
                </div>
              </div>

              {/* Navigation Actions */}
              <div className="p-1.5 space-y-0.5">
                {isSuperAdmin && (
                  <Link
                    to="/admin"
                    onClick={() => setIsOpen(false)}
                    className="flex items-center gap-2.5 px-3 py-2 text-xs font-mono font-bold rounded-lg text-[#0D0D0C] bg-[#C8F031]/30 hover:bg-[#C8F031]/60 transition-colors border border-[#0D0D0C]/10"
                  >
                    <ShieldCheck className="w-4 h-4 text-[#1F5A3A]" />
                    <span>Super Admin Console</span>
                  </Link>
                )}

                <Link
                  to="/app/settings"
                  onClick={() => setIsOpen(false)}
                  className="flex items-center gap-2.5 px-3 py-2 text-xs font-mono font-medium rounded-lg text-[#0D0D0C] hover:bg-[#F3F1EA] transition-colors"
                >
                  <Settings className="w-4 h-4 text-[#6B675C]" />
                  <span>Account & Quotas</span>
                </Link>

                <Link
                  to="/app/alerts"
                  onClick={() => setIsOpen(false)}
                  className="flex items-center justify-between px-3 py-2 text-xs font-mono font-medium rounded-lg text-[#0D0D0C] hover:bg-[#F3F1EA] transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Bell className="w-4 h-4 text-[#6B675C]" />
                    <span>Alert Channels</span>
                  </div>
                  {hasAlerts && (
                    <span className="w-2 h-2 rounded-full bg-[#D8341B] animate-pulse" />
                  )}
                </Link>

                <Link
                  to="/app/support"
                  onClick={() => setIsOpen(false)}
                  className="flex items-center gap-2.5 px-3 py-2 text-xs font-mono font-medium rounded-lg text-[#0D0D0C] hover:bg-[#F3F1EA] transition-colors"
                >
                  <LifeBuoy className="w-4 h-4 text-[#6B675C]" />
                  <span>Help &amp; Support</span>
                </Link>

                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    setUpgradeModalOpen(true);
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 text-xs font-mono font-bold rounded-lg text-[#0D0D0C] hover:bg-[#C8F031]/20 transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <Sparkles className="w-4 h-4 text-[#1F5A3A]" />
                    <span>
                      {plan === 'ENTERPRISE' ? 'Plan & Limits' : 'Upgrade Subscription'}
                    </span>
                  </div>
                  <span className="text-[10px] bg-[#C8F031] text-[#0D0D0C] px-1.5 py-0.2 rounded font-bold uppercase">
                    {plan}
                  </span>
                </button>
              </div>

              {/* Sign Out Action */}
              <div className="p-1.5">
                <button
                  type="button"
                  onClick={handleOpenLogoutConfirm}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-mono font-semibold rounded-lg text-[#D8341B] hover:bg-[#D8341B]/10 transition-colors cursor-pointer text-left"
                >
                  <LogOut className="w-4 h-4 shrink-0" />
                  <span>Sign Out</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Upgrade Modal Triggered from Menu */}
      <UpgradeModal
        isOpen={upgradeModalOpen}
        onClose={() => {
          setUpgradeModalOpen(false);
          triggerSync();
        }}
      />

      {/* Sign Out Confirmation Modal */}
      <ConfirmDialog
        isOpen={showLogoutConfirm}
        title="Confirm Sign Out"
        message={`Are you sure you want to sign out of your ${siteConfig.name} session? Any unsaved edits will be discarded.`}
        confirmLabel="Sign Out"
        cancelLabel="Stay Logged In"
        confirmVariant="danger"
        icon={<LogOut className="w-5 h-5 text-[#D8341B]" />}
        iconBg="bg-[#FDE7E2]"
        onConfirm={handleConfirmLogout}
        onCancel={() => setShowLogoutConfirm(false)}
      />
    </>
  );
}
