import { useState, useMemo, useEffect, useCallback, type Dispatch, type SetStateAction } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { useApi } from '../dashboard/hooks/useApi';
import { api, downloadApiFile } from '../shared/lib/api';
import { siteConfig } from '../config/site';
import {
  clampDiscountPercent,
  computeDiscountedPrice,
  isDiscountEligiblePlan
} from '../landing/sections/pricing/plans';
import { Spinner } from '../dashboard/components/Spinner';
import { ErrorBox } from '../dashboard/components/ErrorBox';
import { TimeAgo } from '../dashboard/components/TimeAgo';
import { useAuth } from '../auth/AuthContext';
import { usePublicConfig } from '../shared/hooks/usePublicConfig';
import { useToast } from '../shared/ui/useToast';
import { HeadingBackButton } from '../shared/ui/HeadingBackButton';
import { UserMenu } from '../dashboard/components/UserMenu';
import {
  LiveControlsPanel,
  EnvReadyPill,
  EnvWarningBanner
} from './components/LiveControlsPanel';
import { AdminSidebar } from './components/AdminSidebar';
import {
  ADMIN_TAB_META,
  evaluateClientGatePreview,
  type AdminDynamicPlanTier,
  type AdminMetrics,
  type AdminTab,
  type PaymentProviderType,
  type SystemConfigData
} from './adminTypes';
import { ConfirmDialog } from '../dashboard/components/ConfirmDialog';
import {
  Users,
  Layers,
  Activity,
  Server,
  Search,
  Mail,
  UserCheck,
  UserX,
  Trash2,
  Edit3,
  RefreshCw,
  Sparkles,
  Inbox,
  CreditCard,
  Play,
  Save,
  RotateCcw,
  ShieldCheck,
  ShieldAlert,
  Download,
  Menu
} from 'lucide-react';

function safeMailtoHref(email?: string, query?: string): string | undefined {
  const trimmed = typeof email === 'string' ? email.trim() : '';
  if (!trimmed || trimmed.length > 254 || !/^[^\s?&#<>"]+@[^\s?&#<>"]+$/.test(trimmed)) {
    return undefined;
  }
  return query ? `mailto:${trimmed}?${query}` : `mailto:${trimmed}`;
}

interface AdminUser {
  _id: string;
  name: string;
  email: string;
  plan: 'free' | 'developer' | 'team' | 'pro' | 'enterprise';
  role: 'user' | 'admin';
  isPrimaryAdmin?: boolean;
  status: 'active' | 'suspended';
  providers: string[];
  projectsCount: number;
  dependenciesCount: number;
  createdAt: string;
}

interface UsersResponse {
  users: AdminUser[];
  total: number;
  hasMore: boolean;
}

interface InquiryItem {
  _id: string;
  name: string;
  email: string;
  message: string;
  status: 'new' | 'reviewed' | 'resolved';
  createdAt: string;
}

interface TransactionItem {
  _id: string;
  userId: string;
  userEmail: string;
  orderId: string;
  plan: string;
  billingCycle: string;
  amount: number;
  currency: string;
  provider: string;
  paymentId?: string;
  status: 'pending' | 'pending_approval' | 'completed' | 'failed' | 'refunded';
  notes?: string;
  createdAt: string;
}

interface GlobalDependencyItem {
  _id: string;
  name: string;
  url: string;
  type: 'mcp' | 'openai' | 'api';
  projectName: string;
  userEmail: string;
  userPlan: string;
  lastScanStatus?: string;
  lastError?: string;
  lastScannedAt?: string;
  createdAt: string;
}

interface AuditLogEntry {
  _id: string;
  adminEmail: string;
  action: string;
  targetType?: string;
  targetId?: string;
  ip?: string;
  details?: string;
  detailsParsed?: Record<string, any> | null;
  createdAt: string;
}

type DynamicPlanTier = AdminDynamicPlanTier;

const VALID_ADMIN_TABS: ReadonlySet<AdminTab> = new Set([
  'users',
  'pricing',
  'controls',
  'transactions',
  'dependencies',
  'logs',
  'inquiries',
  'audit'
]);

interface NumericFieldProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  fallback?: number;
  onCommit: (next: number) => void;
  className?: string;
}

function NumericField({
  value,
  min = 0,
  max,
  step = 1,
  fallback,
  onCommit,
  className
}: NumericFieldProps) {
  const [draft, setDraft] = useState<string>(String(value ?? min));
  const [focused, setFocused] = useState(false);

  const clampValue = (raw: string): number => {
    const parsed = Number(raw);
    const base =
      raw.trim() === '' || !Number.isFinite(parsed) ? (fallback ?? min) : Math.floor(parsed);
    let next = Math.max(min, base);
    if (typeof max === 'number') {
      next = Math.min(max, next);
    }
    return next;
  };

  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={focused ? draft : String(value ?? min)}
      onFocus={() => {
        setFocused(true);
        setDraft(String(value ?? min));
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() !== '') {
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) {
            let next = Math.max(0, Math.floor(parsed));
            if (typeof max === 'number') next = Math.min(max, next);
            onCommit(next);
          }
        }
      }}
      onBlur={() => {
        setFocused(false);
        const clamped = clampValue(draft);
        setDraft(String(clamped));
        onCommit(clamped);
      }}
      className={className}
    />
  );
}

export default function AdminPage() {
  const { user } = useAuth();
  const { refreshPublicConfig } = usePublicConfig();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const rawTab = searchParams.get('tab') as AdminTab | null;
  const activeTab: AdminTab = rawTab && VALID_ADMIN_TABS.has(rawTab) ? rawTab : 'users';

  const setActiveTab = useCallback(
    (nextTab: AdminTab) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (nextTab === 'users') {
            next.delete('tab');
          } else {
            next.set('tab', nextTab);
          }
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  // Dashboard-matched Sidebar drawer & collapse state
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    const saved = localStorage.getItem('unbrekt_admin_sidebar_collapsed');
    if (saved !== null) return saved === 'true';
    return false;
  });

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('unbrekt_admin_sidebar_collapsed', String(next));
      return next;
    });
  }, []);

  // Keyboard shortcuts: Ctrl+B / Cmd+B toggles sidebar; Escape closes mobile drawer
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mobileMenuOpen) {
        setMobileMenuOpen(false);
        return;
      }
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
  }, [toggleSidebar, mobileMenuOpen]);

  // Users filters
  const [searchQuery, setSearchQuery] = useState('');
  const [planFilter, setPlanFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  // Transactions filter & action lock
  const [txSearch, setTxSearch] = useState('');
  const [txStatusFilter, setTxStatusFilter] = useState('all');
  const [updatingTxId, setUpdatingTxId] = useState<string | null>(null);

  // Dependencies filter
  const [depSearch, setDepSearch] = useState('');
  const [depStatusFilter, setDepStatusFilter] = useState('all');
  const [scanningDepId, setScanningDepId] = useState<string | null>(null);

  // Audit logs filter
  const [auditActionFilter, setAuditActionFilter] = useState('all');

  // User Modals
  const [editingPlanUser, setEditingPlanUser] = useState<AdminUser | null>(null);
  const [targetPlan, setTargetPlan] = useState<'free' | 'developer' | 'team' | 'pro' | 'enterprise'>('free');
  const [savingPlan, setSavingPlan] = useState(false);

  const [deletingUser, setDeletingUser] = useState<AdminUser | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [deletingDep, setDeletingDep] = useState<{ id: string; name: string } | null>(null);
  const [isDeletingDep, setIsDeletingDep] = useState(false);

  // System Config state for Pricing & Live Controls sections
  const [sysDraft, setSysDraft] = useState<SystemConfigData | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);

  // APIs
  const { data: metrics, reload: reloadMetrics } = useApi<AdminMetrics>('/admin/metrics');

  const usersQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.set('search', searchQuery.trim());
    if (planFilter !== 'all') params.set('plan', planFilter);
    if (statusFilter !== 'all') params.set('status', statusFilter);
    return `/admin/users?${params.toString()}`;
  }, [searchQuery, planFilter, statusFilter]);

  const {
    data: usersData,
    loading: loadingUsers,
    error: usersError,
    reload: reloadUsers
  } = useApi<UsersResponse>(usersQuery);

  const {
    data: sysConfigData,
    loading: loadingSysConfig,
    error: sysConfigError,
    reload: reloadSysConfig,
    setData: setSysConfigData
  } = useApi<SystemConfigData>('/admin/system-config');

  const sysForm = sysDraft ?? sysConfigData ?? null;
  const gatePreview = useMemo(
    () => (sysForm ? evaluateClientGatePreview(sysForm) : null),
    [sysForm]
  );
  const setSysForm: Dispatch<SetStateAction<SystemConfigData | null>> = (updater) => {
    setSysDraft((prev) => {
      const current = prev ?? sysConfigData ?? null;
      const next = typeof updater === 'function' ? updater(current) : updater;
      return next ? JSON.parse(JSON.stringify(next)) : null;
    });
  };

  const txQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (txSearch.trim()) params.set('search', txSearch.trim());
    if (txStatusFilter !== 'all') params.set('status', txStatusFilter);
    const qs = params.toString();
    return qs ? `/admin/transactions?${qs}` : '/admin/transactions';
  }, [txSearch, txStatusFilter]);

  const {
    data: transactions,
    loading: loadingTx,
    error: txError,
    reload: reloadTransactions
  } = useApi<TransactionItem[]>(txQuery);

  const depsQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (depSearch.trim()) params.set('search', depSearch.trim());
    if (depStatusFilter !== 'all') params.set('status', depStatusFilter);
    return `/admin/dependencies?${params.toString()}`;
  }, [depSearch, depStatusFilter]);

  const {
    data: dependencies,
    loading: loadingDeps,
    error: depsError,
    reload: reloadDependencies
  } = useApi<GlobalDependencyItem[]>(depsQuery);

  const {
    data: logsData,
    loading: loadingLogs,
    error: logsError,
    reload: reloadLogs
  } = useApi<{ drifts: any[]; alerts: any[] }>('/admin/logs');

  const auditLogsQuery = useMemo(() => {
    const params = new URLSearchParams({ limit: '150' });
    if (auditActionFilter !== 'all') {
      params.set('action', auditActionFilter);
    }
    return `/admin/audit-logs?${params.toString()}`;
  }, [auditActionFilter]);

  const {
    data: auditLogs,
    loading: loadingAuditLogs,
    error: auditLogsError,
    reload: reloadAuditLogs
  } = useApi<AuditLogEntry[]>(auditLogsQuery);

  const {
    data: inquiries,
    loading: loadingInquiries,
    error: inquiriesError,
    reload: reloadInquiries
  } = useApi<InquiryItem[]>('/admin/inquiries');

  const showNotification = (msg: string) => {
    toast.success(msg);
  };

  const showError = (msg: string) => {
    toast.error(msg);
  };

  const reloadAll = () => {
    reloadMetrics();
    reloadUsers();
    reloadSysConfig();
    reloadTransactions();
    reloadDependencies();
    reloadLogs();
    reloadAuditLogs();
    reloadInquiries();
    toast.info('Refreshed live Super-Admin telemetry.');
  };

  const handleChangePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlanUser) return;
    try {
      setSavingPlan(true);
      await api(`/admin/users/${editingPlanUser._id}/plan`, {
        method: 'PATCH',
        body: { plan: targetPlan }
      });
      showNotification(`Updated plan for ${editingPlanUser.email} to ${targetPlan.toUpperCase()}`);
      setEditingPlanUser(null);
      await Promise.all([reloadUsers(), reloadMetrics()]);
    } catch (err: any) {
      showError(err.message || 'Failed to update plan');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleToggleRole = async (targetUser: AdminUser) => {
    const nextRole = targetUser.role === 'admin' ? 'user' : 'admin';
    try {
      await api(`/admin/users/${targetUser._id}/role`, {
        method: 'PATCH',
        body: { role: nextRole }
      });
      showNotification(`Role for ${targetUser.email} updated to ${nextRole.toUpperCase()}`);
      await reloadUsers();
    } catch (err: any) {
      showError(err.message || 'Failed to change user role');
    }
  };

  const handleToggleStatus = async (targetUser: AdminUser) => {
    const nextStatus = targetUser.status === 'suspended' ? 'active' : 'suspended';
    try {
      await api(`/admin/users/${targetUser._id}/status`, {
        method: 'PATCH',
        body: { status: nextStatus }
      });
      showNotification(`Account ${targetUser.email} marked as ${nextStatus.toUpperCase()}`);
      await reloadUsers();
    } catch (err: any) {
      showError(err.message || 'Failed to update account status');
    }
  };

  const handleDeleteUser = async () => {
    if (!deletingUser) return;
    try {
      setIsDeleting(true);
      await api(`/admin/users/${deletingUser._id}`, { method: 'DELETE' });
      showNotification(`User ${deletingUser.email} and all data permanently deleted.`);
      setDeletingUser(null);
      await Promise.all([reloadUsers(), reloadMetrics()]);
    } catch (err: any) {
      showError(err.message || 'Failed to delete user');
      setDeletingUser(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSaveSystemConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sysForm) return;
    try {
      setSavingConfig(true);
      const payload = {
        paymentsAdminEnabled: sysForm.paymentsAdminEnabled,
        paymentProvider: sysForm.paymentProvider,
        trialAdminEnabled: sysForm.trialAdminEnabled ?? true,
        trialDays: Math.min(30, Math.max(1, sysForm.trialDays || 7)),
        trialEligiblePlans: sysForm.trialEligiblePlans || ['developer', 'team', 'pro'],
        turnstileAdminEnabled: sysForm.turnstileAdminEnabled,
        emailProvider: sysForm.emailProvider,
        enablePublicSignupAdmin: sysForm.enablePublicSignupAdmin,
        enableGoogleAuthAdmin: sysForm.enableGoogleAuthAdmin,
        enableGithubAuthAdmin: sysForm.enableGithubAuthAdmin,
        jwtExpiresIn: sysForm.jwtExpiresIn,
        adminJwtExpiresIn: sysForm.adminJwtExpiresIn,
        scanAdminEnabled: sysForm.scanAdminEnabled,
        scanTimeoutMs: Math.min(60000, Math.max(3000, sysForm.scanTimeoutMs || 20000)),
        maxConcurrentScans: Math.min(50, Math.max(1, sysForm.maxConcurrentScans || 5)),
        maintenanceMode: sysForm.maintenanceMode,
        maintenanceMessage: sysForm.maintenanceMessage,
        ...(sysForm.credentialDraft ? { credentials: sysForm.credentialDraft } : {}),
        ...(sysForm.clearKeysDraft && sysForm.clearKeysDraft.length > 0
          ? { clearKeys: sysForm.clearKeysDraft }
          : {}),
        plans: sysForm.plans.map((tier) => ({
          ...tier,
          maxProjects: Math.max(1, tier.maxProjects || 1),
          maxDependencies: Math.max(1, tier.maxDependencies || 1),
          scanIntervalMinutes: Math.max(1, tier.scanIntervalMinutes || 5)
        }))
      };

      const res = await api<{
        success: boolean;
        warnings?: string[];
        config?: SystemConfigData;
      }>('/admin/system-config', {
        method: 'PUT',
        body: payload
      });
      if (res?.config) {
        setSysConfigData(res.config);
      }
      setSysDraft(null);
      if (Array.isArray(res?.warnings) && res.warnings.length > 0) {
        toast.warning(res.warnings[0]);
      } else {
        showNotification('Operational controls and pricing configuration saved!');
      }
      await Promise.all([reloadSysConfig(), reloadMetrics(), refreshPublicConfig()]);
      setSysDraft(null);
    } catch (err: any) {
      showError(err.message || 'Failed to save configuration');
    } finally {
      setSavingConfig(false);
    }
  };

  const updatePlanField = (index: number, updater: (tier: DynamicPlanTier) => DynamicPlanTier) => {
    if (!sysForm) return;
    const nextPlans = sysForm.plans.map((p, idx) => (idx === index ? updater({ ...p }) : p));
    setSysForm({ ...sysForm, plans: nextPlans });
  };

  const handleTransactionAction = async (
    txId: string,
    status: 'completed' | 'failed' | 'refunded'
  ) => {
    if (updatingTxId === txId) return;
    try {
      setUpdatingTxId(txId);
      const res = await api<{ message?: string }>(`/admin/transactions/${txId}`, {
        method: 'PATCH',
        body: { status }
      });
      showNotification(res?.message || `Transaction updated to ${status.toUpperCase()}`);
      await Promise.all([reloadTransactions(), reloadUsers(), reloadMetrics()]);
    } catch (err: any) {
      showError(err.message || 'Failed to update transaction');
    } finally {
      setUpdatingTxId(null);
    }
  };

  const handleAdminScanDependency = async (depId: string, depName: string) => {
    try {
      setScanningDepId(depId);
      const res = await api<{ status: string; error?: string }>(
        `/admin/dependencies/${depId}/scan`,
        { method: 'POST' }
      );
      showNotification(`Scanned "${depName}": ${res.status.toUpperCase()}`);
      await Promise.all([reloadDependencies(), reloadMetrics(), reloadLogs()]);
    } catch (err: any) {
      showError(err.message || 'Scan failed');
    } finally {
      setScanningDepId(null);
    }
  };

  const handleConfirmAdminDeleteDependency = async () => {
    if (!deletingDep) return;
    try {
      setIsDeletingDep(true);
      await api(`/admin/dependencies/${deletingDep.id}`, { method: 'DELETE' });
      showNotification(`Deleted dependency "${deletingDep.name}"`);
      setDeletingDep(null);
      await Promise.all([reloadDependencies(), reloadMetrics()]);
    } catch (err: any) {
      showError(err.message || 'Failed to delete dependency');
      setDeletingDep(null);
    } finally {
      setIsDeletingDep(false);
    }
  };

  const handleUpdateInquiryStatus = async (inquiryId: string, status: string) => {
    try {
      await api(`/admin/inquiries/${inquiryId}`, {
        method: 'PATCH',
        body: { status }
      });
      showNotification(`Inquiry updated to ${status}`);
      await Promise.all([reloadInquiries(), reloadMetrics()]);
    } catch (err: any) {
      showError(err.message || 'Failed to update inquiry');
    }
  };

  const handleDeleteInquiry = async (inquiryId: string) => {
    try {
      await api(`/admin/inquiries/${inquiryId}`, { method: 'DELETE' });
      showNotification('Inquiry deleted');
      await Promise.all([reloadInquiries(), reloadMetrics()]);
    } catch (err: any) {
      showError(err.message || 'Failed to delete inquiry');
    }
  };

  const activeMeta = ADMIN_TAB_META[activeTab];

  return (
    <div className="min-h-screen bg-[#F3F1EA] text-[#0D0D0C] flex flex-col lg:flex-row overflow-x-clip selection:bg-[#C8F031] selection:text-[#0D0D0C]">
      {/* Persistent Super-Admin Sidebar (Matches Dashboard Sidebar 1:1) */}
      <AdminSidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        metrics={metrics}
        mobileOpen={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={toggleSidebar}
      />

      {/* Right Column: Sticky Topbar + Main Section Content */}
      <div className="flex-1 flex flex-col min-w-0 transition-all duration-300">
        {/* Sticky Topbar matching Dashboard Topbar */}
        <header className="sticky top-0 z-30 h-[65px] bg-white border-b border-[#DCD8CB] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
          {/* Left: Mobile Drawer Trigger + Section Title */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 text-[#6B675C] hover:text-[#0D0D0C] rounded-lg hover:bg-[#F3F1EA] transition-colors shrink-0 cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <span className="font-extrabold text-sm sm:text-base lg:text-lg tracking-tight uppercase font-sans text-[#0D0D0C] whitespace-nowrap truncate">
                {activeMeta.title}
              </span>
              <span className="text-xs text-[#DCD8CB] font-mono hidden lg:inline shrink-0">/</span>
              <span className="text-xs text-[#6B675C] font-mono uppercase tracking-wider hidden lg:inline shrink-0">
                Super-Admin
              </span>
              <span className="hidden xl:inline-block text-[10px] font-mono font-bold uppercase bg-[#C8F031] text-[#0D0D0C] px-2 py-0.5 rounded shadow-2xs whitespace-nowrap shrink-0">
                Governance
              </span>
            </div>
          </div>

          {/* Right: Refresh + Account Menu */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={reloadAll}
              aria-label="Refresh Admin Data"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-mono font-bold uppercase rounded-lg border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <UserMenu />
          </div>
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 p-4 sm:p-6 lg:p-6 xl:p-8 max-w-7xl w-full mx-auto space-y-6">
          <div className="space-y-2 min-w-0">
            <HeadingBackButton fallback="/app" label="Back to Console" />
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-extrabold font-sans tracking-tight text-[#0D0D0C]">
                {activeMeta.title}
              </h1>
              <p className="text-xs sm:text-sm text-[#6B675C]">
                {activeMeta.subtitle}
              </p>
            </div>
          </div>

          {/* Security Notice (Shown only if TOTP 2FA is not enabled yet) */}
          {!user?.twoFactorEnabled && (
            <div className="p-3.5 rounded-xl border bg-[#FFF8E1] border-[#A66E00]/35 text-[#7A5200] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs font-mono">
              <div className="flex items-center gap-2.5 min-w-0">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>
                  Security recommendation: Enable Authenticator TOTP 2FA in Account Settings to safeguard Super-Admin controls.
                </span>
              </div>
              <Link
                to="/app/settings"
                className="inline-flex items-center justify-center px-3 py-1.5 rounded-lg border border-current/25 bg-white/80 hover:bg-white font-bold uppercase text-[10px] tracking-wider whitespace-nowrap shrink-0 transition-colors"
              >
                Enable 2FA Now →
              </Link>
            </div>
          )}

          {/* Global KPI Metrics Grid (Quick Section Shortcuts) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3.5">
            <button
              type="button"
              onClick={() => setActiveTab('users')}
              className={`text-left bg-white rounded-xl border p-4 shadow-2xs flex flex-col justify-between transition-all cursor-pointer ${
                activeTab === 'users'
                  ? 'border-[#0D0D0C] ring-1 ring-[#0D0D0C]/15'
                  : 'border-[#DCD8CB] hover:border-[#0D0D0C]/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[#6B675C] mb-1.5">
                <span className="text-[10px] font-mono uppercase tracking-wider truncate">Users</span>
                <Users className="w-4 h-4 text-[#1F5A3A] shrink-0" />
              </div>
              <div className="text-2xl font-extrabold font-mono text-[#0D0D0C]">
                {metrics?.totalUsers ?? '—'}
              </div>
            </button>

            <div className="bg-white rounded-xl border border-[#DCD8CB] p-4 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 text-[#6B675C] mb-1.5">
                <span className="text-[10px] font-mono uppercase tracking-wider truncate">Projects</span>
                <Layers className="w-4 h-4 text-[#1F5A3A] shrink-0" />
              </div>
              <div className="text-2xl font-extrabold font-mono text-[#0D0D0C]">
                {metrics?.totalProjects ?? '—'}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('dependencies')}
              className={`text-left bg-white rounded-xl border p-4 shadow-2xs flex flex-col justify-between transition-all cursor-pointer ${
                activeTab === 'dependencies'
                  ? 'border-[#0D0D0C] ring-1 ring-[#0D0D0C]/15'
                  : 'border-[#DCD8CB] hover:border-[#0D0D0C]/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[#6B675C] mb-1.5">
                <span className="text-[10px] font-mono uppercase tracking-wider truncate">Dependencies</span>
                <Server className="w-4 h-4 text-[#1F5A3A] shrink-0" />
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                <span className="text-2xl font-extrabold font-mono text-[#0D0D0C]">
                  {metrics?.totalDependencies ?? '—'}
                </span>
                {metrics && (
                  <span className="text-[10px] font-mono text-[#6B675C] whitespace-nowrap">
                    {metrics.healthyDependenciesCount} ok · {metrics.failingDependenciesCount} err
                  </span>
                )}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('transactions')}
              className={`text-left bg-white rounded-xl border p-4 shadow-2xs flex flex-col justify-between transition-all cursor-pointer ${
                activeTab === 'transactions'
                  ? 'border-[#0D0D0C] ring-1 ring-[#0D0D0C]/15'
                  : 'border-[#DCD8CB] hover:border-[#0D0D0C]/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[#6B675C] mb-1.5">
                <span className="text-[10px] font-mono uppercase tracking-wider truncate">Pending UTRs</span>
                <CreditCard className="w-4 h-4 text-[#F59E0B] shrink-0" />
              </div>
              <div className="text-2xl font-extrabold font-mono text-[#0D0D0C]">
                {metrics?.pendingPaymentsCount ?? '—'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('logs')}
              className={`text-left bg-white rounded-xl border p-4 shadow-2xs flex flex-col justify-between transition-all cursor-pointer ${
                activeTab === 'logs'
                  ? 'border-[#0D0D0C] ring-1 ring-[#0D0D0C]/15'
                  : 'border-[#DCD8CB] hover:border-[#0D0D0C]/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[#6B675C] mb-1.5">
                <span className="text-[10px] font-mono uppercase tracking-wider truncate">Drifts Caught</span>
                <Activity className="w-4 h-4 text-[#D8341B] shrink-0" />
              </div>
              <div className="text-2xl font-extrabold font-mono text-[#0D0D0C]">
                {metrics?.totalDrifts ?? '—'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('inquiries')}
              className={`text-left bg-white rounded-xl border p-4 shadow-2xs flex flex-col justify-between transition-all cursor-pointer ${
                activeTab === 'inquiries'
                  ? 'border-[#0D0D0C] ring-1 ring-[#0D0D0C]/15'
                  : 'border-[#DCD8CB] hover:border-[#0D0D0C]/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[#6B675C] mb-1.5">
                <span className="text-[10px] font-mono uppercase tracking-wider truncate">New Inquiries</span>
                <Inbox className="w-4 h-4 text-[#1F5A3A] shrink-0" />
              </div>
              <div className="text-2xl font-extrabold font-mono text-[#0D0D0C]">
                {metrics?.newInquiriesCount ?? '—'}
              </div>
            </button>
          </div>

          {/* Active Section Header Banner */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#DCD8CB] pb-3">
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold font-sans uppercase tracking-tight text-[#0D0D0C] truncate">
                {activeMeta.title}
              </h2>
              <p className="text-xs font-mono text-[#6B675C]">{activeMeta.subtitle}</p>
            </div>
          </div>

          {/* Active Section View with Smooth Fade */}
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
            >
              {/* SECTION 1: USERS & RBAC */}
              {activeTab === 'users' && (
                <div className="space-y-4">
                  <div className="bg-white rounded-xl border border-[#DCD8CB] p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shadow-2xs">
                    <div className="relative flex-1 min-w-0">
                      <Search className="w-4 h-4 text-[#6B675C] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        aria-label="Search users by name or email"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search users by name or email..."
                        className="w-full pl-9 pr-4 py-2 text-xs font-mono bg-[#F3F1EA] rounded-lg border border-[#DCD8CB] focus:outline-none focus:border-[#0D0D0C]"
                      />
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        aria-label="Filter users by plan"
                        value={planFilter}
                        onChange={(e) => setPlanFilter(e.target.value)}
                        className="flex-1 sm:flex-none px-3 py-2 text-xs font-mono bg-[#F3F1EA] rounded-lg border border-[#DCD8CB] focus:outline-none"
                      >
                        <option value="all">All Plans</option>
                        <option value="free">Free</option>
                        <option value="developer">Developer</option>
                        <option value="team">Team</option>
                        <option value="pro">Pro</option>
                        <option value="enterprise">Enterprise</option>
                      </select>

                      <select
                        aria-label="Filter users by status"
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="flex-1 sm:flex-none px-3 py-2 text-xs font-mono bg-[#F3F1EA] rounded-lg border border-[#DCD8CB] focus:outline-none"
                      >
                        <option value="all">All Status</option>
                        <option value="active">Active</option>
                        <option value="suspended">Suspended</option>
                      </select>
                    </div>
                  </div>

                  {loadingUsers ? (
                    <div className="py-12 flex justify-center">
                      <Spinner />
                    </div>
                  ) : usersError ? (
                    <ErrorBox message={usersError} />
                  ) : !usersData?.users || usersData.users.length === 0 ? (
                    <div className="bg-white rounded-xl border border-[#DCD8CB] p-12 text-center font-mono text-xs text-[#6B675C]">
                      No user accounts match the current filters.
                    </div>
                  ) : (
                    <>
                      {/* Desktop Users Table */}
                      <div className="hidden md:block bg-white rounded-xl border border-[#DCD8CB] overflow-hidden shadow-2xs">
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="bg-[#F3F1EA] border-b border-[#DCD8CB] text-[11px] font-mono uppercase text-[#6B675C]">
                                <th className="py-3 px-4">User</th>
                                <th className="py-3 px-4">Plan Tier</th>
                                <th className="py-3 px-4">Role</th>
                                <th className="py-3 px-4">Usage</th>
                                <th className="py-3 px-4">Status</th>
                                <th className="py-3 px-4">Joined</th>
                                <th className="py-3 px-4 text-right">Actions</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#DCD8CB] text-xs font-mono">
                              {usersData.users.map((u) => {
                                const isPrimaryAdmin = Boolean(u.isPrimaryAdmin);
                                return (
                                  <tr key={u._id} className="hover:bg-[#FAF9F5] transition-colors">
                                    <td className="py-3.5 px-4 max-w-[220px]">
                                      <div className="font-bold font-sans text-sm text-[#0D0D0C] truncate">
                                        {u.name || 'Unnamed User'}
                                      </div>
                                      <div className="text-[11px] text-[#6B675C] truncate" title={u.email}>
                                        {u.email}
                                      </div>
                                    </td>
                                    <td className="py-3.5 px-4 whitespace-nowrap">
                                      <span
                                        className={`inline-block px-2.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                          u.plan === 'enterprise' || u.plan === 'pro'
                                            ? 'bg-[#0D0D0C] text-[#C8F031]'
                                            : u.plan === 'team' || u.plan === 'developer'
                                            ? 'bg-[#1F5A3A]/15 text-[#1F5A3A]'
                                            : 'bg-[#F3F1EA] text-[#6B675C]'
                                        }`}
                                      >
                                        {u.plan}
                                      </span>
                                    </td>
                                    <td className="py-3.5 px-4 whitespace-nowrap">
                                      <span
                                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                          u.role === 'admin'
                                            ? 'bg-[#C8F031] text-[#0D0D0C]'
                                            : 'bg-[#F3F1EA] text-[#6B675C]'
                                        }`}
                                      >
                                        {u.role === 'admin' && <ShieldCheck className="w-3 h-3 shrink-0" />}
                                        {u.role}
                                      </span>
                                    </td>
                                    <td className="py-3.5 px-4 text-[#0D0D0C] whitespace-nowrap">
                                      {u.projectsCount} proj · {u.dependenciesCount || 0} deps
                                    </td>
                                    <td className="py-3.5 px-4 whitespace-nowrap">
                                      <span
                                        className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                          u.status === 'suspended'
                                            ? 'bg-red-100 text-red-700'
                                            : 'bg-emerald-100 text-emerald-800'
                                        }`}
                                      >
                                        {u.status || 'active'}
                                      </span>
                                    </td>
                                    <td className="py-3.5 px-4 text-[#6B675C] whitespace-nowrap">
                                      <TimeAgo date={u.createdAt} />
                                    </td>
                                    <td className="py-3.5 px-4 text-right">
                                      <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingPlanUser(u);
                                            setTargetPlan(u.plan);
                                          }}
                                          className="h-7 inline-flex items-center gap-1 px-2.5 rounded border border-[#DCD8CB] bg-white hover:bg-[#C8F031] text-[#0D0D0C] font-bold text-[10px] uppercase transition-colors cursor-pointer"
                                          title="Change User Plan"
                                        >
                                          <Edit3 className="w-3 h-3" />
                                          <span>Plan</span>
                                        </button>

                                        {!isPrimaryAdmin && (
                                          <>
                                            <button
                                              type="button"
                                              onClick={() => handleToggleRole(u)}
                                              className="h-7 inline-flex items-center px-2 rounded border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-[#0D0D0C] font-bold text-[10px] uppercase transition-colors cursor-pointer"
                                              title="Toggle Admin Role"
                                            >
                                              {u.role === 'admin' ? 'Demote' : 'Make Admin'}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => handleToggleStatus(u)}
                                              className="h-7 w-7 inline-flex items-center justify-center rounded border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-[#6B675C] hover:text-[#0D0D0C] transition-colors cursor-pointer"
                                              title={
                                                u.status === 'suspended'
                                                  ? 'Activate User'
                                                  : 'Suspend User'
                                              }
                                              aria-label={
                                                u.status === 'suspended'
                                                  ? 'Activate User'
                                                  : 'Suspend User'
                                              }
                                            >
                                              {u.status === 'suspended' ? (
                                                <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                                              ) : (
                                                <UserX className="w-3.5 h-3.5 text-amber-600" />
                                              )}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setDeletingUser(u)}
                                              className="h-7 w-7 inline-flex items-center justify-center rounded border border-[#DCD8CB] bg-white hover:bg-red-50 text-red-600 transition-colors cursor-pointer"
                                              title="Delete User & Data"
                                              aria-label="Delete User & Data"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          </>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      {/* Mobile Users Card List */}
                      <div className="md:hidden space-y-3">
                        {usersData.users.map((u) => {
                          const isPrimaryAdmin = Boolean(u.isPrimaryAdmin);
                          return (
                            <div
                              key={u._id}
                              className="bg-white rounded-xl border border-[#DCD8CB] p-4 space-y-3 shadow-2xs"
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                  <h3 className="font-sans font-bold text-sm text-[#0D0D0C] truncate">
                                    {u.name || 'Unnamed User'}
                                  </h3>
                                  <p className="text-xs font-mono text-[#6B675C] break-all">
                                    {u.email}
                                  </p>
                                </div>
                                <span
                                  className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase whitespace-nowrap shrink-0 ${
                                    u.status === 'suspended'
                                      ? 'bg-red-100 text-red-700'
                                      : 'bg-emerald-100 text-emerald-800'
                                  }`}
                                >
                                  {u.status || 'active'}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono pt-2 border-t border-[#DCD8CB]/70">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                      u.plan === 'enterprise' || u.plan === 'pro'
                                        ? 'bg-[#0D0D0C] text-[#C8F031]'
                                        : u.plan === 'team' || u.plan === 'developer'
                                        ? 'bg-[#1F5A3A]/15 text-[#1F5A3A]'
                                        : 'bg-[#F3F1EA] text-[#6B675C]'
                                    }`}
                                  >
                                    {u.plan}
                                  </span>
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                      u.role === 'admin'
                                        ? 'bg-[#C8F031] text-[#0D0D0C]'
                                        : 'bg-[#F3F1EA] text-[#6B675C]'
                                    }`}
                                  >
                                    {u.role}
                                  </span>
                                </div>

                                <span className="text-[11px] text-[#6B675C]">
                                  {u.projectsCount} proj · {u.dependenciesCount || 0} deps · <TimeAgo date={u.createdAt} />
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingPlanUser(u);
                                    setTargetPlan(u.plan);
                                  }}
                                  className="h-8 inline-flex items-center gap-1 px-3 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA] hover:bg-[#C8F031] text-[#0D0D0C] font-mono font-bold text-[11px] uppercase transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span>Change Plan</span>
                                </button>

                                {!isPrimaryAdmin && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleRole(u)}
                                      className="h-8 inline-flex items-center px-3 rounded-lg border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-[#0D0D0C] font-mono font-bold text-[11px] uppercase transition-colors cursor-pointer whitespace-nowrap"
                                    >
                                      {u.role === 'admin' ? 'Demote' : 'Make Admin'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleStatus(u)}
                                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] transition-colors cursor-pointer"
                                      aria-label={u.status === 'suspended' ? 'Activate User' : 'Suspend User'}
                                    >
                                      {u.status === 'suspended' ? (
                                        <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                                      ) : (
                                        <UserX className="w-3.5 h-3.5 text-amber-600" />
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setDeletingUser(u)}
                                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#DCD8CB] bg-white hover:bg-red-50 text-red-600 transition-colors cursor-pointer"
                                      aria-label="Delete User & Data"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* SECTION 2: DYNAMIC PRICING, QUOTAS & SYSTEM CONTROLS */}
              {activeTab === 'pricing' && (
                loadingSysConfig && !sysForm ? (
                  <div className="py-12 flex justify-center">
                    <Spinner />
                  </div>
                ) : sysConfigError && !sysForm ? (
                  <ErrorBox message={sysConfigError} />
                ) : sysForm && gatePreview ? (
                <form onSubmit={handleSaveSystemConfig} className="space-y-6">
                  {/* Payment Gateway & Scanner Master Controls */}
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                    {/* Billing & Payment Method Operations Box */}
                    <div className="bg-white rounded-xl border border-[#DCD8CB] p-5 sm:p-6 space-y-4 shadow-2xs">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#DCD8CB] pb-3">
                        <div className="min-w-0 flex-1">
                          <h3 className="font-sans font-extrabold text-base text-[#0D0D0C] truncate">
                            Payment Checkout &amp; Method
                          </h3>
                          <p className="text-xs font-mono text-[#6B675C]">
                            Turn checkout ON/OFF or switch payment method. Keys &amp; credentials stay locked in server <code className="px-1 bg-[#F3F1EA] rounded">.env</code>.
                          </p>
                        </div>
                        <div className="inline-flex rounded-md border border-[#DCD8CB] bg-[#F3F1EA] p-0.5 font-mono text-[10px] font-bold uppercase whitespace-nowrap shrink-0 self-start sm:self-auto">
                          <button
                            type="button"
                            onClick={() => setSysForm({ ...sysForm, paymentsAdminEnabled: true })}
                            className={`px-3 py-1 rounded transition-colors cursor-pointer ${
                              sysForm.paymentsAdminEnabled
                                ? sysForm.envStatus?.paymentsEnvEnabled &&
                                  sysForm.envStatus?.providersConfigured?.[sysForm.paymentProvider]
                                  ? 'bg-[#0D0D0C] text-[#C8F031]'
                                  : 'bg-amber-600 text-white'
                                : 'text-[#6B675C] hover:text-[#0D0D0C]'
                            }`}
                          >
                            ON
                          </button>
                          <button
                            type="button"
                            onClick={() => setSysForm({ ...sysForm, paymentsAdminEnabled: false })}
                            className={`px-3 py-1 rounded transition-colors cursor-pointer ${
                              !sysForm.paymentsAdminEnabled
                                ? 'bg-[#0D0D0C] text-white'
                                : 'text-[#6B675C] hover:text-[#0D0D0C]'
                            }`}
                          >
                            OFF
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2 font-mono text-xs">
                        <label htmlFor="pricing-payment-method-select" className="block text-[11px] text-[#6B675C]">
                          Active Payment Method
                        </label>
                        <select
                          id="pricing-payment-method-select"
                          value={sysForm.paymentProvider}
                          onChange={(e) =>
                            setSysForm({
                              ...sysForm,
                              paymentProvider: e.target.value as PaymentProviderType
                            })
                          }
                          className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
                        >
                          <option value="razorpay">Razorpay (Cards, UPI, NetBanking)</option>
                          <option value="stripe">Stripe Checkout</option>
                          <option value="upi_qr">Direct UPI QR + UTR Verification</option>
                          <option value="manual">Manual Invoice Only</option>
                        </select>
                      </div>

                      <EnvWarningBanner message={gatePreview.paymentsWarning} />

                      <div className="pt-2 border-t border-[#DCD8CB]/70 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[#6B675C]">
                            Live:{' '}
                            <strong
                              className={
                                gatePreview.paymentsEffective ? 'text-[#1F5A3A]' : 'text-[#D8341B]'
                              }
                            >
                              {gatePreview.paymentsEffective ? 'ON' : 'OFF'}
                            </strong>{' '}
                            ({sysForm.paymentProvider})
                          </span>
                          <EnvReadyPill
                            label=".env PAYMENTS_ENABLED"
                            ok={Boolean(sysForm.envStatus?.paymentsEnvEnabled)}
                            okText="true"
                            failText="false"
                          />
                          <EnvReadyPill
                            label={`${sysForm.paymentProvider.toUpperCase()} (.env)`}
                            ok={Boolean(
                              sysForm.envStatus?.providersConfigured?.[sysForm.paymentProvider]
                            )}
                            okText="Ready"
                            failText="Missing Keys"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('controls')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0D0D0C] text-[#C8F031] hover:bg-[#262522] font-bold uppercase cursor-pointer transition-colors"
                        >
                          <span>All Live Controls →</span>
                        </button>
                      </div>
                    </div>

                    {/* Scanner & Maintenance Controls Box */}
                    <div className="bg-white rounded-xl border border-[#DCD8CB] p-5 sm:p-6 space-y-4 shadow-2xs">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#DCD8CB] pb-3">
                        <div className="min-w-0 flex-1">
                          <h3 className="font-sans font-extrabold text-base text-[#0D0D0C] truncate">
                            Scanner Engine &amp; Maintenance
                          </h3>
                          <p className="text-xs font-mono text-[#6B675C]">
                            Control background cron surveillance and concurrency limits
                          </p>
                        </div>
                        <div className="flex items-center gap-4 whitespace-nowrap shrink-0">
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={sysForm.scanAdminEnabled}
                              onChange={(e) =>
                                setSysForm({ ...sysForm, scanAdminEnabled: e.target.checked })
                              }
                              className="w-4 h-4 accent-[#0D0D0C]"
                            />
                            <span className="font-mono text-xs font-bold uppercase">Scanner ON</span>
                          </label>
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={sysForm.maintenanceMode}
                              onChange={(e) =>
                                setSysForm({ ...sysForm, maintenanceMode: e.target.checked })
                              }
                              className="w-4 h-4 accent-[#D8341B]"
                            />
                            <span className="font-mono text-xs font-bold uppercase text-[#D8341B]">
                              Maintenance
                            </span>
                          </label>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono text-xs">
                        <div>
                          <label className="block text-[11px] text-[#6B675C] mb-1">
                            Scan Timeout (ms)
                          </label>
                          <NumericField
                            min={3000}
                            max={60000}
                            fallback={20000}
                            value={sysForm.scanTimeoutMs}
                            onCommit={(next) => setSysForm({ ...sysForm, scanTimeoutMs: next })}
                            className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#6B675C] mb-1">
                            Max Concurrent Scans
                          </label>
                          <NumericField
                            min={1}
                            max={50}
                            fallback={5}
                            value={sysForm.maxConcurrentScans}
                            onCommit={(next) => setSysForm({ ...sysForm, maxConcurrentScans: next })}
                            className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
                          />
                        </div>
                      </div>

                      <EnvWarningBanner message={gatePreview.scannerWarning} />

                      <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px] font-mono">
                        <span className="text-[#6B675C]">
                          Live Scanner:{' '}
                          <strong
                            className={
                              gatePreview.scannerEffective ? 'text-[#1F5A3A]' : 'text-[#D8341B]'
                            }
                          >
                            {gatePreview.scannerEffective ? 'ON' : 'OFF'}
                          </strong>
                        </span>
                        <EnvReadyPill
                          label=".env SCAN_ENABLED"
                          ok={Boolean(sysForm.envStatus?.scanEnvEnabled)}
                          okText="true"
                          failText="false"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Dynamic Plan Tiers Editor Table */}
                  <div className="bg-white rounded-xl border border-[#DCD8CB] overflow-hidden shadow-2xs">
                    <div className="p-5 border-b border-[#DCD8CB] flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-[#F3F1EA]/60">
                      <div className="min-w-0 flex-1">
                        <h3 className="font-sans font-extrabold text-base text-[#0D0D0C] truncate">
                          Dynamic Subscription Pricing, Discounts &amp; Quota Matrix
                        </h3>
                        <p className="text-xs font-mono text-[#6B675C]">
                          Configure Monthly &amp; Annual base prices plus per-tier discount % (0–90%). Changes sync live across Landing Page, Checkout Modal, and Order Totals.
                        </p>
                      </div>
                      <button
                        type="submit"
                        disabled={savingConfig}
                        className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-md bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors whitespace-nowrap shrink-0"
                      >
                        <Save className="w-4 h-4 shrink-0" />
                        <span>{savingConfig ? 'Saving...' : 'Save Live Configuration'}</span>
                      </button>
                    </div>

                    <div className="divide-y divide-[#DCD8CB]">
                      {sysForm.plans.map((tier, idx) => {
                        const discountEligible = isDiscountEligiblePlan(tier.id);
                        const mDisc = discountEligible
                          ? clampDiscountPercent(tier.monthlyDiscountPercent)
                          : 0;
                        const aDisc = discountEligible
                          ? clampDiscountPercent(tier.annualDiscountPercent)
                          : 0;
                        const netInrM = computeDiscountedPrice(tier.pricing.inr.monthly, mDisc) as number;
                        const netInrA = computeDiscountedPrice(tier.pricing.inr.annual, aDisc) as number;
                        const netUsdM = computeDiscountedPrice(tier.pricing.usd.monthly, mDisc) as number;
                        const netUsdA = computeDiscountedPrice(tier.pricing.usd.annual, aDisc) as number;
                        const annualMatchesMonthly =
                          tier.pricing.inr.annual === tier.pricing.inr.monthly &&
                          tier.pricing.usd.annual === tier.pricing.usd.monthly;

                        return (
                          <div key={tier.id} className="p-5 space-y-4">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <span className="px-2.5 py-1 rounded bg-[#0D0D0C] text-[#C8F031] font-mono text-xs font-bold uppercase shrink-0">
                                  {tier.id}
                                </span>
                                <input
                                  type="text"
                                  value={tier.name}
                                  onChange={(e) =>
                                    updatePlanField(idx, (t) => ({ ...t, name: e.target.value }))
                                  }
                                  className="min-w-0 flex-1 sm:flex-none font-sans font-extrabold text-base px-2.5 py-1 rounded border border-[#DCD8CB] bg-[#F3F1EA]"
                                />
                              </div>

                              <label className="inline-flex items-center gap-2 font-mono text-xs cursor-pointer whitespace-nowrap shrink-0">
                                <input
                                  type="checkbox"
                                  checked={tier.isPick}
                                  onChange={(e) =>
                                    updatePlanField(idx, (t) => ({ ...t, isPick: e.target.checked }))
                                  }
                                  className="w-4 h-4 accent-[#0D0D0C]"
                                />
                                <span className="font-bold uppercase">Highlight as &quot;POPULAR&quot;</span>
                              </label>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3 font-mono text-xs">
                              <div>
                                <label className="block text-[10px] text-[#6B675C] uppercase mb-1 truncate">
                                  INR Monthly (₹)
                                </label>
                                <NumericField
                                  min={0}
                                  fallback={0}
                                  value={tier.pricing.inr.monthly}
                                  onCommit={(next) =>
                                    updatePlanField(idx, (t) => ({
                                      ...t,
                                      pricing: {
                                        ...t.pricing,
                                        inr: { ...t.pricing.inr, monthly: next }
                                      }
                                    }))
                                  }
                                  className="w-full px-2.5 py-1.5 rounded border border-[#DCD8CB] bg-[#F3F1EA] font-bold"
                                />
                              </div>

                              <div>
                                <label className="block text-[10px] text-[#6B675C] uppercase mb-1 truncate">
                                  INR Annual/mo (₹)
                                </label>
                                <NumericField
                                  min={0}
                                  fallback={0}
                                  value={tier.pricing.inr.annual}
                                  onCommit={(next) =>
                                    updatePlanField(idx, (t) => ({
                                      ...t,
                                      pricing: {
                                        ...t.pricing,
                                        inr: { ...t.pricing.inr, annual: next }
                                      }
                                    }))
                                  }
                                  className="w-full px-2.5 py-1.5 rounded border border-[#DCD8CB] bg-[#F3F1EA] font-bold"
                                />
                              </div>

                              <div>
                                <label className="block text-[10px] text-[#6B675C] uppercase mb-1 truncate">
                                  USD Monthly ($)
                                </label>
                                <NumericField
                                  min={0}
                                  fallback={0}
                                  value={tier.pricing.usd.monthly}
                                  onCommit={(next) =>
                                    updatePlanField(idx, (t) => ({
                                      ...t,
                                      pricing: {
                                        ...t.pricing,
                                        usd: { ...t.pricing.usd, monthly: next }
                                      }
                                    }))
                                  }
                                  className="w-full px-2.5 py-1.5 rounded border border-[#DCD8CB] bg-[#F3F1EA] font-bold"
                                />
                              </div>

                              <div>
                                <label className="block text-[10px] text-[#6B675C] uppercase mb-1 truncate">
                                  USD Annual/mo ($)
                                </label>
                                <NumericField
                                  min={0}
                                  fallback={0}
                                  value={tier.pricing.usd.annual}
                                  onCommit={(next) =>
                                    updatePlanField(idx, (t) => ({
                                      ...t,
                                      pricing: {
                                        ...t.pricing,
                                        usd: { ...t.pricing.usd, annual: next }
                                      }
                                    }))
                                  }
                                  className="w-full px-2.5 py-1.5 rounded border border-[#DCD8CB] bg-[#F3F1EA] font-bold"
                                />
                              </div>

                              <div>
                                <label className="block text-[10px] text-[#6B675C] uppercase mb-1 truncate">
                                  Max Projects
                                </label>
                                <NumericField
                                  min={1}
                                  fallback={1}
                                  value={tier.maxProjects}
                                  onCommit={(next) =>
                                    updatePlanField(idx, (t) => ({
                                      ...t,
                                      maxProjects: next
                                    }))
                                  }
                                  className="w-full px-2.5 py-1.5 rounded border border-[#DCD8CB] bg-[#F3F1EA]"
                                />
                              </div>

                              <div>
                                <label className="block text-[10px] text-[#6B675C] uppercase mb-1 truncate">
                                  Max Dependencies
                                </label>
                                <NumericField
                                  min={1}
                                  fallback={1}
                                  value={tier.maxDependencies}
                                  onCommit={(next) =>
                                    updatePlanField(idx, (t) => ({
                                      ...t,
                                      maxDependencies: next
                                    }))
                                  }
                                  className="w-full px-2.5 py-1.5 rounded border border-[#DCD8CB] bg-[#F3F1EA]"
                                />
                              </div>

                              <div>
                                <label className="block text-[10px] text-[#6B675C] uppercase mb-1 truncate">
                                  Scan Interval (Min)
                                </label>
                                <NumericField
                                  min={1}
                                  fallback={5}
                                  value={tier.scanIntervalMinutes}
                                  onCommit={(next) =>
                                    updatePlanField(idx, (t) => ({
                                      ...t,
                                      scanIntervalMinutes: next
                                    }))
                                  }
                                  className="w-full px-2.5 py-1.5 rounded border border-[#DCD8CB] bg-[#F3F1EA]"
                                />
                              </div>
                            </div>

                            {/* Per-Tier Dynamic Monthly & Annual Discounts + Live Price Preview */}
                            {discountEligible ? (
                              <div className="rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]/55 p-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-4 font-mono text-xs">
                                <div className="flex flex-wrap items-end gap-3">
                                  <div>
                                    <label className="block text-[10px] text-[#6B675C] uppercase mb-1 font-bold">
                                      Monthly Discount (%)
                                    </label>
                                    <NumericField
                                      min={0}
                                      max={90}
                                      step={1}
                                      fallback={0}
                                      value={mDisc}
                                      onCommit={(next) =>
                                        updatePlanField(idx, (t) => ({
                                          ...t,
                                          monthlyDiscountPercent: clampDiscountPercent(next)
                                        }))
                                      }
                                      className="w-28 sm:w-32 px-2.5 py-1.5 rounded border border-[#DCD8CB] bg-white font-bold text-[#0D0D0C]"
                                    />
                                  </div>

                                  <div>
                                    <label className="block text-[10px] text-[#6B675C] uppercase mb-1 font-bold">
                                      Annual Discount (%)
                                    </label>
                                    <NumericField
                                      min={0}
                                      max={90}
                                      step={1}
                                      fallback={0}
                                      value={aDisc}
                                      onCommit={(next) =>
                                        updatePlanField(idx, (t) => ({
                                          ...t,
                                          annualDiscountPercent: clampDiscountPercent(next)
                                        }))
                                      }
                                      className="w-28 sm:w-32 px-2.5 py-1.5 rounded border border-[#DCD8CB] bg-white font-bold text-[#0D0D0C]"
                                    />
                                  </div>

                                  <button
                                    type="button"
                                    disabled={annualMatchesMonthly}
                                    onClick={() =>
                                      updatePlanField(idx, (t) => ({
                                        ...t,
                                        pricing: {
                                          inr: { ...t.pricing.inr, annual: t.pricing.inr.monthly },
                                          usd: { ...t.pricing.usd, annual: t.pricing.usd.monthly }
                                        }
                                      }))
                                    }
                                    className={`px-3 py-1.5 rounded border text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 ${
                                      annualMatchesMonthly
                                        ? 'border-[#DCD8CB] bg-white/50 text-[#9A9589] cursor-default'
                                        : 'border-[#0D0D0C] bg-white hover:bg-[#0D0D0C] hover:text-[#C8F031] text-[#0D0D0C] cursor-pointer'
                                    }`}
                                    title="Copy Monthly Base price to Annual Base so Annual Discount % applies directly cleanly on Monthly price"
                                  >
                                    {annualMatchesMonthly
                                      ? 'Annual Base = Monthly'
                                      : 'Set Annual Base = Monthly'}
                                  </button>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-4 text-[11px] bg-white px-3.5 py-2 rounded-md border border-[#DCD8CB]">
                                  <div className="flex flex-wrap items-center gap-1">
                                    <span className="text-[#6B675C] uppercase mr-1">Monthly Net:</span>
                                    {mDisc > 0 && (
                                      <span className="line-through text-[#8E8B80]">
                                        ₹{tier.pricing.inr.monthly.toLocaleString('en-IN')}
                                      </span>
                                    )}
                                    <span className="font-bold text-[#0D0D0C]">
                                      ₹{netInrM.toLocaleString('en-IN')}
                                    </span>
                                    <span className="text-[#6B675C]">/</span>
                                    {mDisc > 0 && (
                                      <span className="line-through text-[#8E8B80]">
                                        ${tier.pricing.usd.monthly.toLocaleString('en-US')}
                                      </span>
                                    )}
                                    <span className="font-bold text-[#0D0D0C]">
                                      ${netUsdM.toLocaleString('en-US')}
                                    </span>
                                    {mDisc > 0 && (
                                      <span className="ml-1 px-1.5 py-0.5 rounded bg-[#C8F031] text-[#0D0D0C] font-bold text-[10px]">
                                        -{mDisc}%
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-1 sm:border-l sm:border-[#DCD8CB] sm:pl-4">
                                    <span className="text-[#6B675C] uppercase mr-1">Annual Net/mo:</span>
                                    {aDisc > 0 && (
                                      <span className="line-through text-[#8E8B80]">
                                        ₹{tier.pricing.inr.annual.toLocaleString('en-IN')}
                                      </span>
                                    )}
                                    <span className="font-bold text-[#0D0D0C]">
                                      ₹{netInrA.toLocaleString('en-IN')}
                                    </span>
                                    <span className="text-[#6B675C]">/</span>
                                    {aDisc > 0 && (
                                      <span className="line-through text-[#8E8B80]">
                                        ${tier.pricing.usd.annual.toLocaleString('en-US')}
                                      </span>
                                    )}
                                    <span className="font-bold text-[#0D0D0C]">
                                      ${netUsdA.toLocaleString('en-US')}
                                    </span>
                                    {aDisc > 0 && (
                                      <span className="ml-1 px-1.5 py-0.5 rounded bg-[#C8F031] text-[#0D0D0C] font-bold text-[10px]">
                                        -{aDisc}%
                                      </span>
                                    )}
                                    <span className="text-[#6B675C] ml-1">
                                      (₹{(netInrA * 12).toLocaleString('en-IN')}/yr)
                                    </span>
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <div className="rounded-lg border border-dashed border-[#DCD8CB] bg-[#F3F1EA]/35 px-3.5 py-2 font-mono text-[11px] text-[#6B675C]">
                                Discounts disabled for{' '}
                                <span className="font-bold uppercase text-[#0D0D0C]">{tier.name}</span>{' '}
                                ({tier.id === 'free' ? 'Free $0 tier' : 'Custom enterprise billing'})
                              </div>
                            )}

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-xs">
                              <div>
                                <label className="block text-[10px] text-[#6B675C] uppercase mb-1">
                                  Limits Summary Text
                                </label>
                                <input
                                  type="text"
                                  value={tier.limitsText}
                                  onChange={(e) =>
                                    updatePlanField(idx, (t) => ({ ...t, limitsText: e.target.value }))
                                  }
                                  className="w-full px-3 py-1.5 rounded border border-[#DCD8CB] bg-[#F3F1EA]"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-[#6B675C] uppercase mb-1">
                                  Features (Comma-Separated)
                                </label>
                                <input
                                  type="text"
                                  value={tier.features.join(', ')}
                                  onChange={(e) =>
                                    updatePlanField(idx, (t) => ({
                                      ...t,
                                      features: e.target.value
                                        .split(',')
                                        .map((s) => s.trim())
                                        .filter(Boolean)
                                    }))
                                  }
                                  className="w-full px-3 py-1.5 rounded border border-[#DCD8CB] bg-[#F3F1EA]"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Bottom Save Button */}
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingConfig}
                      className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-md bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <Save className="w-4 h-4 shrink-0" />
                      <span>{savingConfig ? 'Saving...' : 'Save Live Configuration'}</span>
                    </button>
                  </div>
                </form>
                ) : null
              )}

              {/* SECTION 3: LIVE ENV, TURNSTILE, EMAIL, PAYMENT & AUTH CONTROLS */}
              {activeTab === 'controls' && (
                loadingSysConfig && !sysForm ? (
                  <div className="py-12 flex justify-center">
                    <Spinner />
                  </div>
                ) : sysConfigError && !sysForm ? (
                  <ErrorBox message={sysConfigError} />
                ) : sysForm ? (
                  <LiveControlsPanel
                    sysForm={sysForm}
                    setSysForm={setSysForm}
                    savingConfig={savingConfig}
                    onSave={handleSaveSystemConfig}
                    onResetScope={async (scope) => {
                      try {
                        setSavingConfig(true);
                        const res = await api<{
                          success: boolean;
                          config?: SystemConfigData;
                        }>('/admin/system-config/reset', {
                          method: 'POST',
                          body: { scope }
                        });
                        if (res?.config) {
                          setSysConfigData(res.config);
                        }
                        setSysDraft(null);
                        showNotification(
                          scope === 'all'
                            ? 'All overrides cleared — now mirroring server .env.'
                            : `${scope.toUpperCase()} reset to server .env defaults.`
                        );
                        await Promise.all([reloadSysConfig(), reloadMetrics(), refreshPublicConfig()]);
                      } catch (err: any) {
                        showError(err?.message || 'Failed to reset to .env defaults');
                      } finally {
                        setSavingConfig(false);
                      }
                    }}
                    defaultTestEmail={user?.email || ''}
                  />
                ) : null
              )}

              {/* SECTION 4: PAYMENTS & UPI UTR APPROVALS */}
              {activeTab === 'transactions' && (
                <div className="space-y-4">
                  <div className="bg-white rounded-xl border border-[#DCD8CB] p-4 space-y-3 shadow-2xs">
                    <div className="min-w-0">
                      <h3 className="font-sans font-extrabold text-sm text-[#0D0D0C] truncate">
                        Subscription Orders &amp; UPI UTR Verification Queue
                      </h3>
                      <p className="text-xs font-mono text-[#6B675C]">
                        Approving a pending UTR order automatically upgrades the user&apos;s workspace tier and dispatches a confirmation email.
                      </p>
                    </div>
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                      <div className="relative flex-1 min-w-0">
                        <Search className="w-4 h-4 text-[#6B675C] absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          aria-label="Search transactions by order ID, email, payment ref, or plan"
                          value={txSearch}
                          onChange={(e) => setTxSearch(e.target.value)}
                          placeholder="Search by Order ID, email, payment ref / UTR, or plan..."
                          className="w-full pl-9 pr-8 py-2 text-xs font-mono bg-[#F3F1EA] rounded-lg border border-[#DCD8CB] focus:outline-none focus:border-[#0D0D0C]"
                        />
                        {txSearch && (
                          <button
                            type="button"
                            aria-label="Clear transaction search"
                            onClick={() => setTxSearch('')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6B675C] hover:text-[#0D0D0C] text-xs font-mono cursor-pointer"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                      <select
                        aria-label="Filter transactions by status"
                        value={txStatusFilter}
                        onChange={(e) => setTxStatusFilter(e.target.value)}
                        className="px-3 py-2 text-xs font-mono bg-[#F3F1EA] rounded-lg border border-[#DCD8CB] shrink-0"
                      >
                        <option value="all">All Transactions</option>
                        <option value="pending_approval">Pending UTR Approval</option>
                        <option value="completed">Completed</option>
                        <option value="failed">Rejected / Failed</option>
                        <option value="refunded">Refunded</option>
                      </select>
                    </div>
                  </div>

                  {loadingTx ? (
                    <div className="py-12 flex justify-center">
                      <Spinner />
                    </div>
                  ) : txError ? (
                    <ErrorBox message={txError} />
                  ) : !transactions || transactions.length === 0 ? (
                    <div className="bg-white rounded-xl border border-[#DCD8CB] p-12 text-center font-mono text-xs text-[#6B675C]">
                      {txSearch.trim() || txStatusFilter !== 'all'
                        ? 'No matching transactions found.'
                        : 'No payment transactions recorded yet.'}
                    </div>
                  ) : (
                    <>
                      {/* Desktop Transactions Table */}
                      <div className="hidden md:block bg-white rounded-xl border border-[#DCD8CB] overflow-hidden shadow-2xs">
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="bg-[#F3F1EA] border-b border-[#DCD8CB] text-[11px] font-mono uppercase text-[#6B675C]">
                                <th className="py-3 px-4">Order ID</th>
                                <th className="py-3 px-4">User Email</th>
                                <th className="py-3 px-4">Plan &amp; Cycle</th>
                                <th className="py-3 px-4">Amount</th>
                                <th className="py-3 px-4">UTR / Payment Ref</th>
                                <th className="py-3 px-4">Status</th>
                                <th className="py-3 px-4 text-right">Governance Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#DCD8CB] text-xs font-mono">
                              {transactions.map((tx) => (
                                <tr key={tx._id} className="hover:bg-[#FAF9F5]">
                                  <td className="py-3.5 px-4 font-bold whitespace-nowrap">{tx.orderId}</td>
                                  <td className="py-3.5 px-4 max-w-[200px] truncate" title={tx.userEmail}>
                                    {tx.userEmail}
                                  </td>
                                  <td className="py-3.5 px-4 whitespace-nowrap">
                                    <span className="font-bold uppercase">{tx.plan}</span> ({tx.billingCycle})
                                  </td>
                                  <td className="py-3.5 px-4 font-bold whitespace-nowrap">
                                    {tx.currency} {tx.amount.toLocaleString()}
                                  </td>
                                  <td className="py-3.5 px-4 whitespace-nowrap">
                                    <code className="px-2 py-0.5 rounded bg-[#F3F1EA] border border-[#DCD8CB] font-bold text-[#0D0D0C]">
                                      {tx.paymentId || 'Awaiting Ref'}
                                    </code>
                                  </td>
                                  <td className="py-3.5 px-4 whitespace-nowrap">
                                    <span
                                      className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                        tx.status === 'completed'
                                          ? 'bg-emerald-100 text-emerald-800'
                                          : tx.status === 'pending_approval'
                                          ? 'bg-[#C8F031] text-[#0D0D0C]'
                                          : tx.status === 'refunded'
                                          ? 'bg-purple-100 text-purple-800'
                                          : tx.status === 'failed'
                                          ? 'bg-red-100 text-red-700'
                                          : 'bg-[#F3F1EA] text-[#6B675C]'
                                      }`}
                                    >
                                      {tx.status.replace('_', ' ')}
                                    </span>
                                  </td>
                                  <td className="py-3.5 px-4 text-right">
                                    <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                      {tx.status !== 'completed' && tx.status !== 'refunded' && (
                                        <button
                                          type="button"
                                          disabled={updatingTxId === tx._id}
                                          onClick={() => handleTransactionAction(tx._id, 'completed')}
                                          className="h-7 px-2.5 rounded-md bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-bold text-[10px] uppercase transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                          Approve &amp; Upgrade
                                        </button>
                                      )}
                                      {tx.status !== 'failed' && tx.status !== 'completed' && tx.status !== 'refunded' && (
                                        <button
                                          type="button"
                                          disabled={updatingTxId === tx._id}
                                          onClick={() => handleTransactionAction(tx._id, 'failed')}
                                          className="h-7 px-2.5 rounded bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-bold text-[10px] uppercase cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                          Reject
                                        </button>
                                      )}
                                      {tx.status === 'completed' && (
                                        <button
                                          type="button"
                                          disabled={updatingTxId === tx._id}
                                          onClick={() => handleTransactionAction(tx._id, 'refunded')}
                                          className="h-7 inline-flex items-center gap-1 px-2.5 rounded bg-white hover:bg-[#F3F1EA] text-[#6B675C] border border-[#DCD8CB] font-bold text-[10px] uppercase cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                          <RotateCcw className={`w-3 h-3 ${updatingTxId === tx._id ? 'animate-spin' : ''}`} />
                                          <span>{updatingTxId === tx._id ? 'Refunding...' : 'Refund'}</span>
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      {/* Mobile Transactions Cards */}
                      <div className="md:hidden space-y-3">
                        {transactions.map((tx) => (
                          <div
                            key={tx._id}
                            className="bg-white rounded-xl border border-[#DCD8CB] p-4 space-y-3 shadow-2xs font-mono text-xs"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <div className="font-bold text-[#0D0D0C] truncate">{tx.orderId}</div>
                                <div className="text-[11px] text-[#6B675C] break-all">{tx.userEmail}</div>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase whitespace-nowrap shrink-0 ${
                                  tx.status === 'completed'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : tx.status === 'pending_approval'
                                    ? 'bg-[#C8F031] text-[#0D0D0C]'
                                    : tx.status === 'refunded'
                                    ? 'bg-purple-100 text-purple-800'
                                    : tx.status === 'failed'
                                    ? 'bg-red-100 text-red-700'
                                    : 'bg-[#F3F1EA] text-[#6B675C]'
                                }`}
                              >
                                {tx.status.replace('_', ' ')}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#DCD8CB]/70">
                              <span>
                                <strong className="uppercase">{tx.plan}</strong> ({tx.billingCycle})
                              </span>
                              <span className="font-bold text-sm text-[#0D0D0C]">
                                {tx.currency} {tx.amount.toLocaleString()}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2 bg-[#F3F1EA]/70 rounded-lg px-3 py-2">
                              <span className="text-[11px] text-[#6B675C]">UTR / Ref:</span>
                              <code className="font-bold text-[#0D0D0C] select-all break-all text-right">
                                {tx.paymentId || 'Awaiting Ref'}
                              </code>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {tx.status !== 'completed' && tx.status !== 'refunded' && (
                                <button
                                  type="button"
                                  disabled={updatingTxId === tx._id}
                                  onClick={() => handleTransactionAction(tx._id, 'completed')}
                                  className="h-8 px-3 rounded-lg bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-bold text-[11px] uppercase transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                  Approve &amp; Upgrade
                                </button>
                              )}
                              {tx.status !== 'failed' && tx.status !== 'completed' && tx.status !== 'refunded' && (
                                <button
                                  type="button"
                                  disabled={updatingTxId === tx._id}
                                  onClick={() => handleTransactionAction(tx._id, 'failed')}
                                  className="h-8 px-3 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-bold text-[11px] uppercase cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                  Reject
                                </button>
                              )}
                              {tx.status === 'completed' && (
                                <button
                                  type="button"
                                  disabled={updatingTxId === tx._id}
                                  onClick={() => handleTransactionAction(tx._id, 'refunded')}
                                  className="h-8 inline-flex items-center gap-1 px-3 rounded-lg bg-white hover:bg-[#F3F1EA] text-[#6B675C] border border-[#DCD8CB] font-bold text-[11px] uppercase cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                  <RotateCcw className={`w-3 h-3 ${updatingTxId === tx._id ? 'animate-spin' : ''}`} />
                                  <span>{updatingTxId === tx._id ? 'Refunding...' : 'Refund'}</span>
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* SECTION 5: GLOBAL DEPENDENCIES & SCANNER */}
              {activeTab === 'dependencies' && (
                <div className="space-y-4">
                  <div className="bg-white rounded-xl border border-[#DCD8CB] p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shadow-2xs">
                    <div className="relative flex-1 min-w-0">
                      <Search className="w-4 h-4 text-[#6B675C] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        aria-label="Search dependencies by name or URL"
                        value={depSearch}
                        onChange={(e) => setDepSearch(e.target.value)}
                        placeholder="Search dependencies by name or endpoint URL..."
                        className="w-full pl-9 pr-4 py-2 text-xs font-mono bg-[#F3F1EA] rounded-lg border border-[#DCD8CB] focus:outline-none focus:border-[#0D0D0C]"
                      />
                    </div>
                    <select
                      aria-label="Filter dependencies by scan status"
                      value={depStatusFilter}
                      onChange={(e) => setDepStatusFilter(e.target.value)}
                      className="px-3 py-2 text-xs font-mono bg-[#F3F1EA] rounded-lg border border-[#DCD8CB] shrink-0"
                    >
                      <option value="all">All Scan States</option>
                      <option value="unchanged">Healthy (Unchanged)</option>
                      <option value="changed">Drift Detected</option>
                      <option value="first_snapshot">Baseline Snapshot</option>
                      <option value="error">Failing / Error</option>
                    </select>
                  </div>

                  {loadingDeps ? (
                    <div className="py-12 flex justify-center">
                      <Spinner />
                    </div>
                  ) : depsError ? (
                    <ErrorBox message={depsError} />
                  ) : !dependencies || dependencies.length === 0 ? (
                    <div className="bg-white rounded-xl border border-[#DCD8CB] p-12 text-center font-mono text-xs text-[#6B675C]">
                      No dependencies registered across workspaces.
                    </div>
                  ) : (
                    <>
                      {/* Desktop Dependencies Table */}
                      <div className="hidden md:block bg-white rounded-xl border border-[#DCD8CB] overflow-hidden shadow-2xs">
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="bg-[#F3F1EA] border-b border-[#DCD8CB] text-[11px] font-mono uppercase text-[#6B675C]">
                                <th className="py-3 px-4">Dependency &amp; URL</th>
                                <th className="py-3 px-4">Protocol</th>
                                <th className="py-3 px-4">Workspace / Owner</th>
                                <th className="py-3 px-4">Scan Status</th>
                                <th className="py-3 px-4">Last Scanned</th>
                                <th className="py-3 px-4 text-right">Actions</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#DCD8CB] text-xs font-mono">
                              {dependencies.map((d) => (
                                <tr key={d._id} className="hover:bg-[#FAF9F5]">
                                  <td className="py-3.5 px-4 max-w-xs">
                                    <div className="font-bold font-sans text-sm text-[#0D0D0C] truncate">
                                      {d.name}
                                    </div>
                                    <div className="text-[11px] text-[#6B675C] truncate" title={d.url}>
                                      {d.url}
                                    </div>
                                    {d.lastError && (
                                      <div className="text-[10px] text-[#D8341B] mt-0.5 truncate" title={d.lastError}>
                                        ⚠ {d.lastError}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-3.5 px-4 whitespace-nowrap">
                                    <span className="px-2 py-0.5 rounded bg-[#F3F1EA] border border-[#DCD8CB] text-[10px] font-bold uppercase">
                                      {d.type || 'mcp'}
                                    </span>
                                  </td>
                                  <td className="py-3.5 px-4 max-w-[200px]">
                                    <div className="font-bold text-[#0D0D0C] truncate">{d.projectName}</div>
                                    <div className="text-[11px] text-[#6B675C] truncate">
                                      {d.userEmail} ({d.userPlan})
                                    </div>
                                  </td>
                                  <td className="py-3.5 px-4 whitespace-nowrap">
                                    <span
                                      className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                        d.lastScanStatus === 'error'
                                          ? 'bg-red-100 text-red-700'
                                          : d.lastScanStatus === 'changed'
                                          ? 'bg-amber-100 text-amber-800'
                                          : 'bg-emerald-100 text-emerald-800'
                                      }`}
                                    >
                                      {d.lastScanStatus || 'pending'}
                                    </span>
                                  </td>
                                  <td className="py-3.5 px-4 text-[#6B675C] whitespace-nowrap">
                                    {d.lastScannedAt ? <TimeAgo date={d.lastScannedAt} /> : 'Never'}
                                  </td>
                                  <td className="py-3.5 px-4 text-right">
                                    <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                      <button
                                        type="button"
                                        disabled={scanningDepId === d._id}
                                        onClick={() => handleAdminScanDependency(d._id, d.name)}
                                        className="h-7 inline-flex items-center gap-1 px-2.5 rounded-md bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-bold text-[10px] uppercase transition-colors cursor-pointer disabled:opacity-50"
                                      >
                                        <Play className="w-3 h-3" />
                                        <span>{scanningDepId === d._id ? 'Scanning...' : 'Scan Now'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setDeletingDep({ id: d._id, name: d.name })}
                                        className="h-7 w-7 inline-flex items-center justify-center rounded border border-[#DCD8CB] bg-white hover:bg-red-50 text-red-600 cursor-pointer"
                                        title="Delete Dependency"
                                        aria-label="Delete Dependency"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      {/* Mobile Dependencies Cards */}
                      <div className="md:hidden space-y-3">
                        {dependencies.map((d) => (
                          <div
                            key={d._id}
                            className="bg-white rounded-xl border border-[#DCD8CB] p-4 space-y-3 shadow-2xs font-mono text-xs"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <h3 className="font-sans font-bold text-sm text-[#0D0D0C] truncate">
                                  {d.name}
                                </h3>
                                <p className="text-[11px] text-[#6B675C] break-all">{d.url}</p>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase whitespace-nowrap shrink-0 ${
                                  d.lastScanStatus === 'error'
                                    ? 'bg-red-100 text-red-700'
                                    : d.lastScanStatus === 'changed'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {d.lastScanStatus || 'pending'}
                              </span>
                            </div>

                            {d.lastError && (
                              <div className="p-2 rounded bg-red-50 border border-red-200 text-[11px] text-[#D8341B] break-words">
                                ⚠ {d.lastError}
                              </div>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#DCD8CB]/70">
                              <div className="min-w-0">
                                <div className="font-bold text-[#0D0D0C] truncate">{d.projectName}</div>
                                <div className="text-[11px] text-[#6B675C] truncate">
                                  {d.userEmail} ({d.userPlan})
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="px-2 py-0.5 rounded bg-[#F3F1EA] border border-[#DCD8CB] text-[10px] font-bold uppercase">
                                  {d.type || 'mcp'}
                                </span>
                                <span className="text-[11px] text-[#6B675C]">
                                  {d.lastScannedAt ? <TimeAgo date={d.lastScannedAt} /> : 'Never'}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={scanningDepId === d._id}
                                onClick={() => handleAdminScanDependency(d._id, d.name)}
                                className="h-8 inline-flex items-center gap-1 px-3 rounded-lg bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-bold text-[11px] uppercase transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                              >
                                <Play className="w-3 h-3" />
                                <span>{scanningDepId === d._id ? 'Scanning...' : 'Scan Now'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingDep({ id: d._id, name: d.name })}
                                className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#DCD8CB] bg-white hover:bg-red-50 text-red-600 cursor-pointer"
                                aria-label="Delete Dependency"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* SECTION 6: GLOBAL DRIFTS & ALERT DISPATCH LOGS */}
              {activeTab === 'logs' && (
                loadingLogs && !logsData ? (
                  <div className="py-12 flex justify-center">
                    <Spinner />
                  </div>
                ) : logsError && !logsData ? (
                  <ErrorBox message={logsError} />
                ) : (
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                  {/* Global Schema Drifts */}
                  <div className="bg-white rounded-xl border border-[#DCD8CB] overflow-hidden shadow-2xs">
                    <div className="p-4 border-b border-[#DCD8CB] bg-[#F3F1EA]/60">
                      <h3 className="font-sans font-extrabold text-sm text-[#0D0D0C] truncate">
                        Recent Global Schema Drifts ({logsData?.drifts?.length ?? 0})
                      </h3>
                    </div>
                    {!logsData?.drifts || logsData.drifts.length === 0 ? (
                      <div className="p-10 text-center font-mono text-xs text-[#6B675C]">
                        No schema drifts logged across monitored endpoints yet.
                      </div>
                    ) : (
                      <div className="divide-y divide-[#DCD8CB] max-h-[520px] overflow-y-auto">
                        {logsData.drifts.map((dr: any) => (
                          <div key={dr._id} className="p-4 space-y-1 font-mono text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase whitespace-nowrap ${
                                  dr.risk === 'critical'
                                    ? 'bg-red-100 text-red-700'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {dr.risk} risk
                              </span>
                              <span className="text-[11px] text-[#6B675C] whitespace-nowrap">
                                <TimeAgo date={dr.createdAt} />
                              </span>
                            </div>
                            <div className="font-bold text-[#0D0D0C] truncate">
                              {dr.dependencyId?.name || 'Dependency'} · {dr.projectId?.name || 'Project'}
                            </div>
                            <div className="text-[11px] text-[#6B675C]">
                              {dr.changes?.length || 0} breaking change(s) · Status: {dr.status}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Global Alert Dispatch History */}
                  <div className="bg-white rounded-xl border border-[#DCD8CB] overflow-hidden shadow-2xs">
                    <div className="p-4 border-b border-[#DCD8CB] bg-[#F3F1EA]/60">
                      <h3 className="font-sans font-extrabold text-sm text-[#0D0D0C] truncate">
                        Global Alert Dispatch Logs ({logsData?.alerts?.length ?? 0})
                      </h3>
                    </div>
                    {!logsData?.alerts || logsData.alerts.length === 0 ? (
                      <div className="p-10 text-center font-mono text-xs text-[#6B675C]">
                        No alert dispatches recorded yet.
                      </div>
                    ) : (
                      <div className="divide-y divide-[#DCD8CB] max-h-[520px] overflow-y-auto">
                        {logsData.alerts.map((al: any) => (
                          <div key={al._id} className="p-4 space-y-1 font-mono text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="uppercase font-bold text-[10px] px-2 py-0.5 rounded bg-[#F3F1EA] border border-[#DCD8CB] whitespace-nowrap">
                                {al.channel}
                              </span>
                              <span
                                className={`text-[10px] font-bold uppercase whitespace-nowrap ${
                                  al.status === 'sent' ? 'text-emerald-700' : 'text-red-600'
                                }`}
                              >
                                {al.status === 'sent' ? '✔ Delivered' : '✖ Failed'}
                              </span>
                            </div>
                            <div className="font-bold text-[#0D0D0C] truncate">{al.subject}</div>
                            <div className="text-[11px] text-[#6B675C] truncate">
                              To: {al.recipient} · <TimeAgo date={al.createdAt} />
                            </div>
                            {al.error && (
                              <div className="text-[10px] text-red-600 break-words">
                                Error: {al.error}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                )
              )}

              {/* SECTION 7: CONTACT INQUIRIES */}
              {activeTab === 'inquiries' && (
                <div className="space-y-4">
                  {loadingInquiries && !inquiries ? (
                    <div className="py-12 flex justify-center">
                      <Spinner />
                    </div>
                  ) : inquiriesError && !inquiries ? (
                    <ErrorBox message={inquiriesError} />
                  ) : !inquiries || inquiries.length === 0 ? (
                    <div className="bg-white rounded-xl border border-[#DCD8CB] p-12 text-center font-mono text-xs text-[#6B675C]">
                      No contact inquiries received yet.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-4">
                      {inquiries.map((inq) => (
                        <div
                          key={inq._id}
                          className="bg-white rounded-xl border border-[#DCD8CB] p-5 space-y-3 shadow-2xs"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#DCD8CB]">
                            <div className="min-w-0 flex-1">
                              <h3 className="font-sans font-bold text-base text-[#0D0D0C] truncate">
                                {inq.name}
                              </h3>
                              <a
                                href={safeMailtoHref(inq.email)}
                                className="text-xs font-mono text-[#1F5A3A] hover:underline break-all"
                              >
                                {inq.email}
                              </a>
                            </div>

                            <div className="flex items-center gap-2 font-mono text-xs shrink-0 whitespace-nowrap">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                  inq.status === 'new'
                                    ? 'bg-[#C8F031] text-[#0D0D0C]'
                                    : inq.status === 'reviewed'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {inq.status}
                              </span>
                              <span className="text-[#6B675C]">
                                <TimeAgo date={inq.createdAt} />
                              </span>
                            </div>
                          </div>

                          <p className="text-sm text-[#3A3832] whitespace-pre-wrap break-words leading-relaxed">
                            {inq.message}
                          </p>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleUpdateInquiryStatus(inq._id, 'reviewed')}
                                className="h-8 inline-flex items-center px-3 rounded border border-[#DCD8CB] bg-[#F3F1EA] hover:bg-[#E6E2D6] text-xs font-mono font-bold uppercase cursor-pointer whitespace-nowrap"
                              >
                                Mark Reviewed
                              </button>
                              <button
                                type="button"
                                onClick={() => handleUpdateInquiryStatus(inq._id, 'resolved')}
                                className="h-8 inline-flex items-center px-3 rounded bg-[#0D0D0C] text-[#C8F031] text-xs font-mono font-bold uppercase cursor-pointer whitespace-nowrap"
                              >
                                Mark Resolved
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteInquiry(inq._id)}
                                className="h-8 w-8 inline-flex items-center justify-center rounded border border-[#DCD8CB] text-red-600 hover:bg-red-50 cursor-pointer shrink-0"
                                title="Delete Inquiry"
                                aria-label="Delete Inquiry"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <a
                              href={safeMailtoHref(
                                inq.email,
                                `subject=${encodeURIComponent(`Regarding your ${siteConfig.name} inquiry`)}`
                              )}
                              className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-[#1F5A3A] hover:underline whitespace-nowrap shrink-0"
                            >
                              <Mail className="w-3.5 h-3.5" />
                              <span>Reply via Email →</span>
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* SECTION 8: SUPER-ADMIN AUDIT LOGS */}
              {activeTab === 'audit' && (
                <div className="space-y-4">
                  <div className="bg-white rounded-xl border border-[#DCD8CB] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-2xs">
                    <div className="min-w-0 flex-1">
                      <h3 className="font-sans font-extrabold text-sm text-[#0D0D0C] truncate">
                        Super-Admin Security &amp; Governance Audit Trail
                      </h3>
                      <p className="text-[11px] font-mono text-[#6B675C] mt-0.5">
                        Tamper-evident record of configuration edits, billing overrides, user suspensions, and inquiry actions.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <select
                        aria-label="Filter audit logs by action"
                        value={auditActionFilter}
                        onChange={(e) => setAuditActionFilter(e.target.value)}
                        className="h-9 px-3 text-xs font-mono bg-[#F3F1EA] rounded-lg border border-[#DCD8CB] focus:outline-none"
                      >
                        <option value="all">All Actions</option>
                        <option value="system_config">System Config Updates</option>
                        <option value="transaction">Payment &amp; UTR Actions</option>
                        <option value="user">User Role / Status / Plan</option>
                        <option value="dependency">Dependency Deletions</option>
                        <option value="inquiry">Inquiry Actions</option>
                        <option value="email">Test Email Dispatches</option>
                      </select>
                      {(['csv', 'json'] as const).map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => {
                            const params = new URLSearchParams({ format: fmt });
                            if (auditActionFilter !== 'all') params.set('action', auditActionFilter);
                            downloadApiFile(
                              `/admin/audit-logs/export?${params.toString()}`,
                              `unbrekt-admin-audit.${fmt}`
                            ).catch((err: any) => toast.error(err?.message || 'Audit export failed'));
                          }}
                          className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-xs font-mono font-bold uppercase cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{fmt}</span>
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => reloadAuditLogs()}
                        className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-xs font-mono font-bold cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Reload</span>
                      </button>
                    </div>
                  </div>

                  {loadingAuditLogs ? (
                    <div className="py-12 flex justify-center">
                      <Spinner />
                    </div>
                  ) : auditLogsError ? (
                    <ErrorBox message={auditLogsError} />
                  ) : !auditLogs || auditLogs.length === 0 ? (
                    <div className="bg-white rounded-xl border border-[#DCD8CB] p-12 text-center font-mono text-xs text-[#6B675C]">
                      No administrative audit entries found for the selected filter.
                    </div>
                  ) : (
                    <>
                      {/* Desktop Audit Table */}
                      <div className="hidden md:block bg-white rounded-xl border border-[#DCD8CB] overflow-hidden shadow-2xs">
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="bg-[#F3F1EA] border-b border-[#DCD8CB] text-[11px] font-mono uppercase text-[#6B675C]">
                                <th className="py-3 px-4">When</th>
                                <th className="py-3 px-4">Admin</th>
                                <th className="py-3 px-4">Action</th>
                                <th className="py-3 px-4">Target</th>
                                <th className="py-3 px-4">Details</th>
                                <th className="py-3 px-4">Source IP</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#DCD8CB] text-xs font-mono">
                              {auditLogs.map((entry) => (
                                <tr key={entry._id} className="hover:bg-[#FAF9F5] align-top">
                                  <td className="py-3 px-4 text-[#6B675C] whitespace-nowrap">
                                    <TimeAgo date={entry.createdAt} />
                                  </td>
                                  <td className="py-3 px-4 font-bold text-[#0D0D0C] whitespace-nowrap">
                                    {entry.adminEmail}
                                  </td>
                                  <td className="py-3 px-4 whitespace-nowrap">
                                    <span className="inline-block px-2 py-0.5 rounded bg-[#0D0D0C] text-[#C8F031] text-[10px] font-bold uppercase">
                                      {entry.action}
                                    </span>
                                  </td>
                                  <td className="py-3 px-4 text-[#3A3832] whitespace-nowrap">
                                    {entry.targetType || '—'}
                                    {entry.targetId ? (
                                      <span
                                        className="block text-[10px] text-[#6B675C] truncate max-w-[160px]"
                                        title={entry.targetId}
                                      >
                                        {entry.targetId}
                                      </span>
                                    ) : null}
                                  </td>
                                  <td className="py-3 px-4 text-[11px] text-[#5C594F] max-w-md break-all">
                                    {entry.detailsParsed
                                      ? JSON.stringify(entry.detailsParsed)
                                      : entry.details || '—'}
                                  </td>
                                  <td className="py-3 px-4 text-[#6B675C] whitespace-nowrap">
                                    {entry.ip || '—'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      {/* Mobile Audit Cards */}
                      <div className="md:hidden space-y-3">
                        {auditLogs.map((entry) => (
                          <div
                            key={entry._id}
                            className="bg-white rounded-xl border border-[#DCD8CB] p-4 space-y-2.5 shadow-2xs font-mono text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-block px-2 py-0.5 rounded bg-[#0D0D0C] text-[#C8F031] text-[10px] font-bold uppercase">
                                {entry.action}
                              </span>
                              <span className="text-[11px] text-[#6B675C] whitespace-nowrap">
                                <TimeAgo date={entry.createdAt} />
                              </span>
                            </div>

                            <div className="font-bold text-[#0D0D0C] break-all">
                              {entry.adminEmail}
                            </div>

                            {(entry.targetType || entry.targetId || entry.ip) && (
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B675C] pt-1 border-t border-[#DCD8CB]/70">
                                <span className="truncate">
                                  Target: {entry.targetType || '—'} {entry.targetId ? `(${entry.targetId})` : ''}
                                </span>
                                {entry.ip && <span className="whitespace-nowrap">IP: {entry.ip}</span>}
                              </div>
                            )}

                            <div className="p-2.5 rounded-lg bg-[#F3F1EA]/70 text-[11px] text-[#5C594F] break-all">
                              {entry.detailsParsed
                                ? JSON.stringify(entry.detailsParsed)
                                : entry.details || '—'}
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Change Plan Modal */}
      {editingPlanUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D0D0C]/60 backdrop-blur-xs p-4 overflow-y-auto">
          <form
            onSubmit={handleChangePlan}
            className="bg-white rounded-xl border border-[#DCD8CB] max-w-md w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 shadow-2xl my-auto"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#DCD8CB] pb-3">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <Sparkles className="w-4 h-4 text-[#1F5A3A] shrink-0" />
                <h2 className="font-sans font-extrabold text-base truncate">Override Subscription Plan</h2>
              </div>
              <button
                type="button"
                onClick={() => setEditingPlanUser(null)}
                aria-label="Close modal"
                className="text-xs font-mono text-[#6B675C] hover:text-[#0D0D0C] shrink-0 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="text-xs font-mono space-y-1">
              <div className="text-[#6B675C]">Target Account:</div>
              <div className="font-bold text-[#0D0D0C] break-all">{editingPlanUser.email}</div>
            </div>

            <div>
              <label htmlFor="admin-plan-select" className="block text-xs font-mono font-bold uppercase mb-2">
                Select New Tier
              </label>
              <select
                id="admin-plan-select"
                value={targetPlan}
                onChange={(e) => setTargetPlan(e.target.value as any)}
                className="w-full px-3.5 py-2.5 rounded-md border border-[#DCD8CB] bg-[#F3F1EA] font-mono text-xs font-semibold uppercase focus:outline-none focus:border-[#0D0D0C]"
              >
                <option value="free">Free Tier</option>
                <option value="developer">Developer Tier</option>
                <option value="team">Team Tier</option>
                <option value="pro">Pro Tier</option>
                <option value="enterprise">Enterprise Tier</option>
              </select>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingPlanUser(null)}
                className="px-4 py-2 rounded-lg border border-[#DCD8CB] font-mono text-xs font-bold uppercase cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPlan}
                className="px-5 py-2 rounded-md bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-mono text-xs font-bold uppercase transition-colors cursor-pointer whitespace-nowrap"
              >
                {savingPlan ? 'Updating...' : 'Apply Plan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete User Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(deletingUser)}
        title="Delete User?"
        message={
          deletingUser
            ? `Are you sure you want to delete "${deletingUser.email}"?`
            : ''
        }
        confirmLabel="Delete"
        confirmVariant="danger"
        loading={isDeleting}
        onConfirm={handleDeleteUser}
        onCancel={() => {
          if (!isDeleting) setDeletingUser(null);
        }}
      />

      {/* Delete Dependency Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(deletingDep)}
        title="Delete Dependency?"
        message={
          deletingDep
            ? `Are you sure you want to delete "${deletingDep.name}"?`
            : ''
        }
        confirmLabel="Delete"
        confirmVariant="danger"
        loading={isDeletingDep}
        onConfirm={handleConfirmAdminDeleteDependency}
        onCancel={() => {
          if (!isDeletingDep) setDeletingDep(null);
        }}
      />
    </div>
  );
}
