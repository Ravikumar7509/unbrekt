import { useState, useMemo, type Dispatch, type SetStateAction } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../dashboard/hooks/useApi';
import { api, downloadApiFile } from '../shared/lib/api';
import { siteConfig } from '../config/site';
import logoImg from '../assets/Neon Lime U Logo Icon.png';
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
import {
  LiveControlsPanel,
  type AdminDynamicPlanTier,
  type SecretFieldName,
  type SystemConfigData
} from './components/LiveControlsPanel';
import { ConfirmDialog } from '../dashboard/components/ConfirmDialog';
import {
  Users,
  Layers,
  Activity,
  Server,
  ArrowLeft,
  Search,
  CheckCircle2,
  AlertCircle,
  X,
  Mail,
  UserCheck,
  UserX,
  Trash2,
  Edit3,
  RefreshCw,
  Sparkles,
  Inbox,
  CreditCard,
  Sliders,
  ShieldCheck,
  Play,
  Save,
  RotateCcw,
  KeyRound,
  History,
  ShieldAlert,
  Download
} from 'lucide-react';

interface AdminMetrics {
  totalUsers: number;
  totalProjects: number;
  totalDependencies: number;
  healthyDependenciesCount: number;
  failingDependenciesCount: number;
  totalDrifts: number;
  totalAlertsSent: number;
  newInquiriesCount: number;
  pendingPaymentsCount: number;
  plans: Record<string, number>;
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

type AdminTab =
  | 'users'
  | 'pricing'
  | 'controls'
  | 'transactions'
  | 'dependencies'
  | 'logs'
  | 'inquiries'
  | 'audit';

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
  const [activeTab, setActiveTab] = useState<AdminTab>('users');

  // Users filters
  const [searchQuery, setSearchQuery] = useState('');
  const [planFilter, setPlanFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  // Transactions filter
  const [txStatusFilter, setTxStatusFilter] = useState('all');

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

  // System Config state for Pricing & Live Controls tabs
  const [sysDraft, setSysDraft] = useState<SystemConfigData | null>(null);
  const [secretDrafts, setSecretDrafts] = useState<Partial<Record<SecretFieldName, string>>>({});
  const [clearSecrets, setClearSecrets] = useState<SecretFieldName[]>([]);
  const [savingConfig, setSavingConfig] = useState(false);

  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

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

  const { data: sysConfigData, reload: reloadSysConfig } =
    useApi<SystemConfigData>('/admin/system-config');

  const sysForm = sysDraft ?? sysConfigData ?? null;
  const setSysForm: Dispatch<SetStateAction<SystemConfigData | null>> = (updater) => {
    setSysDraft((prev) => {
      const current = prev ?? sysConfigData ?? null;
      const next = typeof updater === 'function' ? updater(current) : updater;
      return next ? JSON.parse(JSON.stringify(next)) : null;
    });
  };

  const txQuery = useMemo(() => {
    return txStatusFilter === 'all'
      ? '/admin/transactions'
      : `/admin/transactions?status=${txStatusFilter}`;
  }, [txStatusFilter]);

  const {
    data: transactions,
    loading: loadingTx,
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
    reload: reloadDependencies
  } = useApi<GlobalDependencyItem[]>(depsQuery);

  const { data: logsData, reload: reloadLogs } = useApi<{ drifts: any[]; alerts: any[] }>(
    '/admin/logs'
  );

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
    reload: reloadAuditLogs
  } = useApi<AuditLogEntry[]>(auditLogsQuery);

  const { data: inquiries, reload: reloadInquiries } = useApi<InquiryItem[]>('/admin/inquiries');

  const showNotification = (msg: string) => {
    setActionError(null);
    setActionSuccess(msg);
    setTimeout(() => setActionSuccess(null), 4000);
  };

  const showError = (msg: string) => {
    setActionSuccess(null);
    setActionError(msg);
    setTimeout(() => setActionError(null), 6000);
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
      const nonEmptySecretUpdates: Partial<Record<SecretFieldName, string>> = {};
      for (const [k, v] of Object.entries(secretDrafts)) {
        if (typeof v === 'string' && v.trim()) {
          nonEmptySecretUpdates[k as SecretFieldName] = v.trim();
        }
      }

      const sanitizedSysForm: SystemConfigData = {
        ...sysForm,
        scanTimeoutMs: Math.min(60000, Math.max(3000, sysForm.scanTimeoutMs || 20000)),
        maxConcurrentScans: Math.min(50, Math.max(1, sysForm.maxConcurrentScans || 5)),
        plans: sysForm.plans.map((tier) => ({
          ...tier,
          maxProjects: Math.max(1, tier.maxProjects || 1),
          maxDependencies: Math.max(1, tier.maxDependencies || 1),
          scanIntervalMinutes: Math.max(1, tier.scanIntervalMinutes || 5)
        }))
      };

      const payload = {
        ...sanitizedSysForm,
        ...(Object.keys(nonEmptySecretUpdates).length > 0
          ? { secretUpdates: nonEmptySecretUpdates }
          : {}),
        ...(clearSecrets.length > 0 ? { clearSecrets } : {})
      };

      const res = await api<{ success: boolean; config?: SystemConfigData }>('/admin/system-config', {
        method: 'PUT',
        body: payload
      });
      if (res?.config) {
        setSysDraft(null);
      }
      setSecretDrafts({});
      setClearSecrets([]);
      showNotification('Live pricing, security keys, and platform controls saved!');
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
    try {
      await api(`/admin/transactions/${txId}`, {
        method: 'PATCH',
        body: { status }
      });
      showNotification(`Transaction updated to ${status.toUpperCase()}`);
      await Promise.all([reloadTransactions(), reloadUsers(), reloadMetrics()]);
    } catch (err: any) {
      showError(err.message || 'Failed to update transaction');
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

  return (
    <div className="min-h-screen bg-[#F3F1EA] text-[#0D0D0C] selection:bg-[#C8F031] selection:text-[#0D0D0C] pb-20">
      {/* Top Header */}
      <header className="bg-white border-b border-[#DCD8CB] sticky top-0 z-40 px-4 sm:px-6 py-3.5 sm:py-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <Link
              to="/app"
              className="p-1.5 rounded-lg border border-[#DCD8CB] hover:bg-[#F3F1EA] text-[#6B675C] hover:text-[#0D0D0C] transition-colors shrink-0"
              title="Return to Dashboard"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
              <img
                src={logoImg}
                alt={`${siteConfig.name} Logo`}
                className="w-5 h-5 sm:w-6 sm:h-6 object-contain shrink-0"
              />
              <span className="font-extrabold text-sm sm:text-lg uppercase tracking-tight font-sans truncate">
                <span className="hidden sm:inline">{siteConfig.name} </span>Super-Admin
              </span>
            </div>
            <span className="hidden md:inline-block text-[10px] font-mono font-bold uppercase bg-[#C8F031] text-[#0D0D0C] px-2 py-0.5 rounded shadow-2xs whitespace-nowrap shrink-0">
              Full Governance Control
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={reloadAll}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-mono font-bold uppercase rounded-lg border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden xs:inline">Refresh</span>
            </button>
            <Link
              to="/app"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 text-xs font-mono font-bold uppercase rounded-lg bg-[#0D0D0C] text-[#F3F1EA] hover:bg-[#262522] transition-colors whitespace-nowrap"
            >
              <span>Dashboard</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 space-y-8">
        {/* Super-Admin Authenticator 2FA Status Banner */}
        <div
          className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs font-mono ${
            user?.twoFactorEnabled
              ? 'bg-[#E3EFE7] border-[#1F5A3A]/30 text-[#1F5A3A]'
              : 'bg-[#FFF8E1] border-[#A66E00]/35 text-[#7A5200]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {user?.twoFactorEnabled ? (
              <ShieldCheck className="w-4 h-4 shrink-0" />
            ) : (
              <ShieldAlert className="w-4 h-4 shrink-0" />
            )}
            <span>
              {user?.twoFactorEnabled
                ? 'Super-Admin Authenticator TOTP 2FA is active on your account.'
                : 'Security recommendation: Enable Authenticator TOTP 2FA in Account Settings to safeguard Super-Admin controls.'}
            </span>
          </div>
          <Link
            to="/app/settings"
            className="inline-flex items-center justify-center px-3 py-1.5 rounded-lg border border-current/25 bg-white/80 hover:bg-white font-bold uppercase text-[10px] tracking-wider shrink-0 transition-colors"
          >
            {user?.twoFactorEnabled ? 'Manage 2FA' : 'Enable 2FA Now →'}
          </Link>
        </div>

        {/* Toast Banner */}
        {actionSuccess && (
          <div className="p-3.5 rounded-xl bg-[#0D0D0C] text-[#C8F031] font-mono text-xs font-bold flex items-center justify-between gap-2 shadow-md">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{actionSuccess}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionSuccess(null)}
              aria-label="Dismiss notification"
              className="p-0.5 hover:opacity-80 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {actionError && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-[#FDE7E2] border border-[#D8341B]/40 text-[#D8341B] font-mono text-xs font-bold flex items-center justify-between gap-2 shadow-sm"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{actionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionError(null)}
              aria-label="Dismiss error"
              className="p-0.5 hover:opacity-80 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Global KPI Metrics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
          <div className="bg-white rounded-xl border border-[#DCD8CB] p-4 shadow-2xs">
            <div className="flex items-center justify-between text-[#6B675C] mb-1.5">
              <span className="text-[10px] font-mono uppercase tracking-wider">Users</span>
              <Users className="w-4 h-4 text-[#1F5A3A]" />
            </div>
            <div className="text-2xl font-extrabold font-mono">{metrics?.totalUsers ?? '—'}</div>
          </div>

          <div className="bg-white rounded-xl border border-[#DCD8CB] p-4 shadow-2xs">
            <div className="flex items-center justify-between text-[#6B675C] mb-1.5">
              <span className="text-[10px] font-mono uppercase tracking-wider">Projects</span>
              <Layers className="w-4 h-4 text-[#1F5A3A]" />
            </div>
            <div className="text-2xl font-extrabold font-mono">{metrics?.totalProjects ?? '—'}</div>
          </div>

          <div className="bg-white rounded-xl border border-[#DCD8CB] p-4 shadow-2xs">
            <div className="flex items-center justify-between text-[#6B675C] mb-1.5">
              <span className="text-[10px] font-mono uppercase tracking-wider">Dependencies</span>
              <Server className="w-4 h-4 text-[#1F5A3A]" />
            </div>
            <div className="text-2xl font-extrabold font-mono">
              {metrics?.totalDependencies ?? '—'}
            </div>
            {metrics && (
              <div className="text-[10px] font-mono text-[#6B675C] mt-0.5">
                {metrics.healthyDependenciesCount} ok · {metrics.failingDependenciesCount} err
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-[#DCD8CB] p-4 shadow-2xs">
            <div className="flex items-center justify-between text-[#6B675C] mb-1.5">
              <span className="text-[10px] font-mono uppercase tracking-wider">Pending UTRs</span>
              <CreditCard className="w-4 h-4 text-[#F59E0B]" />
            </div>
            <div className="text-2xl font-extrabold font-mono">
              {metrics?.pendingPaymentsCount ?? '—'}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-[#DCD8CB] p-4 shadow-2xs">
            <div className="flex items-center justify-between text-[#6B675C] mb-1.5">
              <span className="text-[10px] font-mono uppercase tracking-wider">Drifts Caught</span>
              <Activity className="w-4 h-4 text-[#D8341B]" />
            </div>
            <div className="text-2xl font-extrabold font-mono">{metrics?.totalDrifts ?? '—'}</div>
          </div>

          <div className="bg-white rounded-xl border border-[#DCD8CB] p-4 shadow-2xs">
            <div className="flex items-center justify-between text-[#6B675C] mb-1.5">
              <span className="text-[10px] font-mono uppercase tracking-wider">New Inquiries</span>
              <Inbox className="w-4 h-4 text-[#1F5A3A]" />
            </div>
            <div className="text-2xl font-extrabold font-mono">
              {metrics?.newInquiriesCount ?? '—'}
            </div>
          </div>
        </div>

        {/* Navigation Tabs (8 Full-Control Modules) */}
        <div className="flex items-center gap-2 border-b border-[#DCD8CB] pb-3 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-mono font-bold uppercase tracking-wider transition-all cursor-pointer shrink-0 ${
              activeTab === 'users'
                ? 'bg-[#0D0D0C] text-[#C8F031] shadow-xs'
                : 'bg-white border border-[#DCD8CB] text-[#6B675C] hover:text-[#0D0D0C]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Users ({metrics?.totalUsers ?? 0})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('pricing')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-mono font-bold uppercase tracking-wider transition-all cursor-pointer shrink-0 ${
              activeTab === 'pricing'
                ? 'bg-[#0D0D0C] text-[#C8F031] shadow-xs'
                : 'bg-white border border-[#DCD8CB] text-[#6B675C] hover:text-[#0D0D0C]'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Price &amp; Quotas</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('controls')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-mono font-bold uppercase tracking-wider transition-all cursor-pointer shrink-0 ${
              activeTab === 'controls'
                ? 'bg-[#0D0D0C] text-[#C8F031] shadow-xs'
                : 'bg-white border border-[#DCD8CB] text-[#6B675C] hover:text-[#0D0D0C]'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Live Controls</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('transactions')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-mono font-bold uppercase tracking-wider transition-all cursor-pointer shrink-0 ${
              activeTab === 'transactions'
                ? 'bg-[#0D0D0C] text-[#C8F031] shadow-xs'
                : 'bg-white border border-[#DCD8CB] text-[#6B675C] hover:text-[#0D0D0C]'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5" />
            <span>Payments / UTR</span>
            {(metrics?.pendingPaymentsCount || 0) > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-[#C8F031] text-[#0D0D0C] font-extrabold">
                {metrics?.pendingPaymentsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('dependencies')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-mono font-bold uppercase tracking-wider transition-all cursor-pointer shrink-0 ${
              activeTab === 'dependencies'
                ? 'bg-[#0D0D0C] text-[#C8F031] shadow-xs'
                : 'bg-white border border-[#DCD8CB] text-[#6B675C] hover:text-[#0D0D0C]'
            }`}
          >
            <Server className="w-3.5 h-3.5" />
            <span>Dependencies ({metrics?.totalDependencies ?? 0})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('logs')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-mono font-bold uppercase tracking-wider transition-all cursor-pointer shrink-0 ${
              activeTab === 'logs'
                ? 'bg-[#0D0D0C] text-[#C8F031] shadow-xs'
                : 'bg-white border border-[#DCD8CB] text-[#6B675C] hover:text-[#0D0D0C]'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Drifts &amp; Alerts</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('inquiries')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-mono font-bold uppercase tracking-wider transition-all cursor-pointer shrink-0 ${
              activeTab === 'inquiries'
                ? 'bg-[#0D0D0C] text-[#C8F031] shadow-xs'
                : 'bg-white border border-[#DCD8CB] text-[#6B675C] hover:text-[#0D0D0C]'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            <span>Inquiries</span>
            {(metrics?.newInquiriesCount || 0) > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-[#D8341B] text-white font-extrabold">
                {metrics?.newInquiriesCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-mono font-bold uppercase tracking-wider transition-all cursor-pointer shrink-0 ${
              activeTab === 'audit'
                ? 'bg-[#0D0D0C] text-[#C8F031] shadow-xs'
                : 'bg-white border border-[#DCD8CB] text-[#6B675C] hover:text-[#0D0D0C]'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Audit Logs</span>
          </button>
        </div>

        {/* TAB 1: USERS & RBAC */}
        {activeTab === 'users' && (
          <div className="space-y-4">
            <div className="bg-white rounded-xl border border-[#DCD8CB] p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#6B675C] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search users by name or email..."
                  className="w-full pl-9 pr-4 py-2 text-xs font-mono bg-[#F3F1EA] rounded-lg border border-[#DCD8CB] focus:outline-none focus:border-[#0D0D0C]"
                />
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={planFilter}
                  onChange={(e) => setPlanFilter(e.target.value)}
                  className="px-3 py-2 text-xs font-mono bg-[#F3F1EA] rounded-lg border border-[#DCD8CB] focus:outline-none"
                >
                  <option value="all">All Plans</option>
                  <option value="free">Free</option>
                  <option value="developer">Developer</option>
                  <option value="team">Team</option>
                  <option value="pro">Pro</option>
                  <option value="enterprise">Enterprise</option>
                </select>

                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="px-3 py-2 text-xs font-mono bg-[#F3F1EA] rounded-lg border border-[#DCD8CB] focus:outline-none"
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
            ) : (
              <div className="bg-white rounded-xl border border-[#DCD8CB] overflow-hidden shadow-2xs">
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
                      {usersData?.users.map((u) => {
                        const isPrimaryAdmin = Boolean(u.isPrimaryAdmin);
                        return (
                          <tr key={u._id} className="hover:bg-[#FAF9F5] transition-colors">
                            <td className="py-3.5 px-4">
                              <div className="font-bold font-sans text-sm text-[#0D0D0C]">
                                {u.name || 'Unnamed User'}
                              </div>
                              <div className="text-[11px] text-[#6B675C]">{u.email}</div>
                            </td>
                            <td className="py-3.5 px-4">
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
                            <td className="py-3.5 px-4">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                  u.role === 'admin'
                                    ? 'bg-[#C8F031] text-[#0D0D0C]'
                                    : 'bg-[#F3F1EA] text-[#6B675C]'
                                }`}
                              >
                                {u.role === 'admin' && <ShieldCheck className="w-3 h-3" />}
                                {u.role}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-[#0D0D0C]">
                              {u.projectsCount} proj · {u.dependenciesCount || 0} deps
                            </td>
                            <td className="py-3.5 px-4">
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
                            <td className="py-3.5 px-4 text-[#6B675C]">
                              <TimeAgo date={u.createdAt} />
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingPlanUser(u);
                                    setTargetPlan(u.plan);
                                  }}
                                  className="px-2.5 py-1 rounded border border-[#DCD8CB] bg-white hover:bg-[#C8F031] text-[#0D0D0C] font-bold text-[10px] uppercase transition-colors cursor-pointer"
                                  title="Change User Plan"
                                >
                                  <Edit3 className="w-3 h-3 inline mr-1" />
                                  Plan
                                </button>

                                {!isPrimaryAdmin && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleRole(u)}
                                      className="px-2 py-1 rounded border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-[#0D0D0C] font-bold text-[10px] uppercase transition-colors cursor-pointer"
                                      title="Toggle Admin Role"
                                    >
                                      {u.role === 'admin' ? 'Demote' : 'Make Admin'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleStatus(u)}
                                      className="p-1.5 rounded border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-[#6B675C] hover:text-[#0D0D0C] transition-colors cursor-pointer"
                                      title={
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
                                      className="p-1.5 rounded border border-[#DCD8CB] bg-white hover:bg-red-50 text-red-600 transition-colors cursor-pointer"
                                      title="Delete User & Data"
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
            )}
          </div>
        )}

        {/* TAB 2: DYNAMIC PRICING, QUOTAS & SYSTEM CONTROLS */}
        {activeTab === 'pricing' && sysForm && (
          <form onSubmit={handleSaveSystemConfig} className="space-y-6">
            {/* Payment Gateway & Scanner Master Controls */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Billing & UPI Gateway Box */}
              <div className="bg-white rounded-xl border border-[#DCD8CB] p-6 space-y-4 shadow-2xs">
                <div className="flex items-center justify-between border-b border-[#DCD8CB] pb-3">
                  <div>
                    <h3 className="font-sans font-extrabold text-base text-[#0D0D0C]">
                      Payment Gateway &amp; UPI Controls
                    </h3>
                    <p className="text-xs font-mono text-[#6B675C]">
                      Control checkout availability and UPI merchant VPA live
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sysForm.paymentsEnabled}
                      onChange={(e) =>
                        setSysForm({ ...sysForm, paymentsEnabled: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#0D0D0C]"
                    />
                    <span className="font-mono text-xs font-bold uppercase">
                      {sysForm.paymentsEnabled ? 'Checkout ON' : 'Checkout OFF'}
                    </span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs">
                  <div>
                    <label className="block text-[11px] text-[#6B675C] mb-1">Active Provider</label>
                    <select
                      value={sysForm.paymentProvider}
                      onChange={(e) =>
                        setSysForm({
                          ...sysForm,
                          paymentProvider: e.target.value as any
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
                    >
                      <option value="upi_qr">UPI QR + UTR</option>
                      <option value="razorpay">Razorpay</option>
                      <option value="stripe">Stripe</option>
                      <option value="manual">Manual Invoice</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#6B675C] mb-1">Merchant UPI VPA</label>
                    <input
                      type="text"
                      value={sysForm.upiVpa}
                      onChange={(e) => setSysForm({ ...sysForm, upiVpa: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#6B675C] mb-1">UPI Payee Name</label>
                    <input
                      type="text"
                      value={sysForm.upiPayeeName}
                      onChange={(e) => setSysForm({ ...sysForm, upiPayeeName: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]"
                    />
                  </div>
                </div>
              </div>

              {/* Scanner & Maintenance Controls Box */}
              <div className="bg-white rounded-xl border border-[#DCD8CB] p-6 space-y-4 shadow-2xs">
                <div className="flex items-center justify-between border-b border-[#DCD8CB] pb-3">
                  <div>
                    <h3 className="font-sans font-extrabold text-base text-[#0D0D0C]">
                      Scanner Engine &amp; Maintenance
                    </h3>
                    <p className="text-xs font-mono text-[#6B675C]">
                      Control background cron surveillance and concurrency limits
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sysForm.scanEnabled}
                        onChange={(e) =>
                          setSysForm({ ...sysForm, scanEnabled: e.target.checked })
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
              </div>
            </div>

            {/* Dynamic Plan Tiers Editor Table */}
            <div className="bg-white rounded-xl border border-[#DCD8CB] overflow-hidden shadow-2xs">
              <div className="p-5 border-b border-[#DCD8CB] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#F3F1EA]/60">
                <div>
                  <h3 className="font-sans font-extrabold text-base text-[#0D0D0C]">
                    Dynamic Subscription Pricing, Discounts &amp; Quota Matrix
                  </h3>
                  <p className="text-xs font-mono text-[#6B675C]">
                    Configure Monthly &amp; Annual base prices plus per-tier discount % (0–90%). Changes sync live across Landing Page, Checkout Modal, and Order Totals.
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors shrink-0"
                >
                  <Save className="w-4 h-4" />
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
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <span className="px-2.5 py-1 rounded bg-[#0D0D0C] text-[#C8F031] font-mono text-xs font-bold uppercase">
                            {tier.id}
                          </span>
                          <input
                            type="text"
                            value={tier.name}
                            onChange={(e) =>
                              updatePlanField(idx, (t) => ({ ...t, name: e.target.value }))
                            }
                            className="font-sans font-extrabold text-base px-2.5 py-1 rounded border border-[#DCD8CB] bg-[#F3F1EA]"
                          />
                        </div>

                        <label className="inline-flex items-center gap-2 font-mono text-xs cursor-pointer">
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

                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 font-mono text-xs">
                        <div>
                          <label className="block text-[10px] text-[#6B675C] uppercase mb-1">
                            INR Monthly Base (₹)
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
                          <label className="block text-[10px] text-[#6B675C] uppercase mb-1">
                            INR Annual Base/mo (₹)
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
                          <label className="block text-[10px] text-[#6B675C] uppercase mb-1">
                            USD Monthly Base ($)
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
                          <label className="block text-[10px] text-[#6B675C] uppercase mb-1">
                            USD Annual Base/mo ($)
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
                          <label className="block text-[10px] text-[#6B675C] uppercase mb-1">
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
                          <label className="block text-[10px] text-[#6B675C] uppercase mb-1">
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
                          <label className="block text-[10px] text-[#6B675C] uppercase mb-1">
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
                        <div className="rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]/55 p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 font-mono text-xs">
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
                                className="w-32 px-2.5 py-1.5 rounded border border-[#DCD8CB] bg-white font-bold text-[#0D0D0C]"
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
                                className="w-32 px-2.5 py-1.5 rounded border border-[#DCD8CB] bg-white font-bold text-[#0D0D0C]"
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
                              className={`px-3 py-1.5 rounded border text-[11px] font-bold transition-colors ${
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

                          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] bg-white px-3.5 py-2 rounded-md border border-[#DCD8CB]">
                            <div>
                              <span className="text-[#6B675C] uppercase mr-1.5">Monthly Net:</span>
                              {mDisc > 0 && (
                                <span className="line-through text-[#8E8B80] mr-1">
                                  ₹{tier.pricing.inr.monthly.toLocaleString('en-IN')}
                                </span>
                              )}
                              <span className="font-bold text-[#0D0D0C]">
                                ₹{netInrM.toLocaleString('en-IN')}
                              </span>
                              <span className="text-[#6B675C] mx-1">/</span>
                              {mDisc > 0 && (
                                <span className="line-through text-[#8E8B80] mr-1">
                                  ${tier.pricing.usd.monthly.toLocaleString('en-US')}
                                </span>
                              )}
                              <span className="font-bold text-[#0D0D0C]">
                                ${netUsdM.toLocaleString('en-US')}
                              </span>
                              {mDisc > 0 && (
                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#C8F031] text-[#0D0D0C] font-bold text-[10px]">
                                  -{mDisc}%
                                </span>
                              )}
                            </div>

                            <div className="border-l border-[#DCD8CB] pl-4">
                              <span className="text-[#6B675C] uppercase mr-1.5">Annual Net/mo:</span>
                              {aDisc > 0 && (
                                <span className="line-through text-[#8E8B80] mr-1">
                                  ₹{tier.pricing.inr.annual.toLocaleString('en-IN')}
                                </span>
                              )}
                              <span className="font-bold text-[#0D0D0C]">
                                ₹{netInrA.toLocaleString('en-IN')}
                              </span>
                              <span className="text-[#6B675C] mx-1">/</span>
                              {aDisc > 0 && (
                                <span className="line-through text-[#8E8B80] mr-1">
                                  ${tier.pricing.usd.annual.toLocaleString('en-US')}
                                </span>
                              )}
                              <span className="font-bold text-[#0D0D0C]">
                                ${netUsdA.toLocaleString('en-US')}
                              </span>
                              {aDisc > 0 && (
                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#C8F031] text-[#0D0D0C] font-bold text-[10px]">
                                  -{aDisc}%
                                </span>
                              )}
                              <span className="text-[#6B675C] ml-2">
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
          </form>
        )}

        {/* TAB 2B: LIVE ENV, TURNSTILE, EMAIL, PAYMENT & AUTH CONTROLS */}
        {activeTab === 'controls' && sysForm && (
          <LiveControlsPanel
            sysForm={sysForm}
            setSysForm={setSysForm}
            secretDrafts={secretDrafts}
            setSecretDrafts={setSecretDrafts}
            clearSecrets={clearSecrets}
            setClearSecrets={setClearSecrets}
            savingConfig={savingConfig}
            onSave={handleSaveSystemConfig}
            defaultTestEmail={user?.email || ''}
          />
        )}

        {/* TAB 3: PAYMENTS & UPI UTR APPROVALS */}
        {activeTab === 'transactions' && (
          <div className="space-y-4">
            <div className="bg-white rounded-xl border border-[#DCD8CB] p-4 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-sans font-extrabold text-sm text-[#0D0D0C]">
                  Subscription Orders &amp; UPI UTR Verification Queue
                </h3>
                <p className="text-xs font-mono text-[#6B675C]">
                  Approving a pending UTR order automatically upgrades the user&apos;s workspace tier and dispatches a confirmation email.
                </p>
              </div>
              <select
                value={txStatusFilter}
                onChange={(e) => setTxStatusFilter(e.target.value)}
                className="px-3 py-2 text-xs font-mono bg-[#F3F1EA] rounded-lg border border-[#DCD8CB]"
              >
                <option value="all">All Transactions</option>
                <option value="pending_approval">Pending UTR Approval</option>
                <option value="completed">Completed</option>
                <option value="failed">Rejected / Failed</option>
                <option value="refunded">Refunded</option>
              </select>
            </div>

            {loadingTx ? (
              <div className="py-12 flex justify-center">
                <Spinner />
              </div>
            ) : !transactions || transactions.length === 0 ? (
              <div className="bg-white rounded-xl border border-[#DCD8CB] p-12 text-center font-mono text-xs text-[#6B675C]">
                No payment transactions recorded yet.
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-[#DCD8CB] overflow-hidden shadow-2xs">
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
                          <td className="py-3.5 px-4 font-bold">{tx.orderId}</td>
                          <td className="py-3.5 px-4">{tx.userEmail}</td>
                          <td className="py-3.5 px-4">
                            <span className="font-bold uppercase">{tx.plan}</span> ({tx.billingCycle})
                          </td>
                          <td className="py-3.5 px-4 font-bold">
                            {tx.currency} {tx.amount.toLocaleString()}
                          </td>
                          <td className="py-3.5 px-4">
                            <code className="px-2 py-0.5 rounded bg-[#F3F1EA] border border-[#DCD8CB] font-bold text-[#0D0D0C]">
                              {tx.paymentId || 'Awaiting Ref'}
                            </code>
                          </td>
                          <td className="py-3.5 px-4">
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
                            <div className="inline-flex items-center gap-1.5">
                              {tx.status !== 'completed' && (
                                <button
                                  type="button"
                                  onClick={() => handleTransactionAction(tx._id, 'completed')}
                                  className="px-2.5 py-1 rounded-md bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-bold text-[10px] uppercase transition-colors cursor-pointer"
                                >
                                  Approve &amp; Upgrade
                                </button>
                              )}
                              {tx.status !== 'failed' && tx.status !== 'completed' && (
                                <button
                                  type="button"
                                  onClick={() => handleTransactionAction(tx._id, 'failed')}
                                  className="px-2.5 py-1 rounded bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-bold text-[10px] uppercase cursor-pointer"
                                >
                                  Reject
                                </button>
                              )}
                              {tx.status === 'completed' && (
                                <button
                                  type="button"
                                  onClick={() => handleTransactionAction(tx._id, 'refunded')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white hover:bg-[#F3F1EA] text-[#6B675C] border border-[#DCD8CB] font-bold text-[10px] uppercase cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Refund</span>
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
            )}
          </div>
        )}

        {/* TAB 4: GLOBAL DEPENDENCIES & SCANNER */}
        {activeTab === 'dependencies' && (
          <div className="space-y-4">
            <div className="bg-white rounded-xl border border-[#DCD8CB] p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#6B675C] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={depSearch}
                  onChange={(e) => setDepSearch(e.target.value)}
                  placeholder="Search dependencies by name or endpoint URL..."
                  className="w-full pl-9 pr-4 py-2 text-xs font-mono bg-[#F3F1EA] rounded-lg border border-[#DCD8CB] focus:outline-none"
                />
              </div>
              <select
                value={depStatusFilter}
                onChange={(e) => setDepStatusFilter(e.target.value)}
                className="px-3 py-2 text-xs font-mono bg-[#F3F1EA] rounded-lg border border-[#DCD8CB]"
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
            ) : !dependencies || dependencies.length === 0 ? (
              <div className="bg-white rounded-xl border border-[#DCD8CB] p-12 text-center font-mono text-xs text-[#6B675C]">
                No dependencies registered across workspaces.
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-[#DCD8CB] overflow-hidden shadow-2xs">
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
                              <div className="text-[10px] text-[#D8341B] mt-0.5 truncate">
                                ⚠ {d.lastError}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="px-2 py-0.5 rounded bg-[#F3F1EA] border border-[#DCD8CB] text-[10px] font-bold uppercase">
                              {d.type || 'mcp'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-bold text-[#0D0D0C]">{d.projectName}</div>
                            <div className="text-[11px] text-[#6B675C]">
                              {d.userEmail} ({d.userPlan})
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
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
                          <td className="py-3.5 px-4 text-[#6B675C]">
                            {d.lastScannedAt ? <TimeAgo date={d.lastScannedAt} /> : 'Never'}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={scanningDepId === d._id}
                                onClick={() => handleAdminScanDependency(d._id, d.name)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-bold text-[10px] uppercase transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <Play className="w-3 h-3" />
                                <span>{scanningDepId === d._id ? 'Scanning...' : 'Scan Now'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingDep({ id: d._id, name: d.name })}
                                className="p-1.5 rounded border border-[#DCD8CB] bg-white hover:bg-red-50 text-red-600 cursor-pointer"
                                title="Delete Dependency"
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
            )}
          </div>
        )}

        {/* TAB 5: GLOBAL DRIFTS & ALERT DISPATCH LOGS */}
        {activeTab === 'logs' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Global Schema Drifts */}
            <div className="bg-white rounded-xl border border-[#DCD8CB] overflow-hidden shadow-2xs">
              <div className="p-4 border-b border-[#DCD8CB] bg-[#F3F1EA]/60">
                <h3 className="font-sans font-extrabold text-sm text-[#0D0D0C]">
                  Recent Global Schema Drifts ({logsData?.drifts?.length ?? 0})
                </h3>
              </div>
              <div className="divide-y divide-[#DCD8CB] max-h-[520px] overflow-y-auto">
                {logsData?.drifts?.map((dr: any) => (
                  <div key={dr._id} className="p-4 space-y-1 font-mono text-xs">
                    <div className="flex items-center justify-between">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          dr.risk === 'critical'
                            ? 'bg-red-100 text-red-700'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {dr.risk} risk
                      </span>
                      <span className="text-[11px] text-[#6B675C]">
                        <TimeAgo date={dr.createdAt} />
                      </span>
                    </div>
                    <div className="font-bold text-[#0D0D0C]">
                      {dr.dependencyId?.name || 'Dependency'} · {dr.projectId?.name || 'Project'}
                    </div>
                    <div className="text-[11px] text-[#6B675C]">
                      {dr.changes?.length || 0} breaking change(s) · Status: {dr.status}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Global Alert Dispatch History */}
            <div className="bg-white rounded-xl border border-[#DCD8CB] overflow-hidden shadow-2xs">
              <div className="p-4 border-b border-[#DCD8CB] bg-[#F3F1EA]/60">
                <h3 className="font-sans font-extrabold text-sm text-[#0D0D0C]">
                  Global Alert Dispatch Logs ({logsData?.alerts?.length ?? 0})
                </h3>
              </div>
              <div className="divide-y divide-[#DCD8CB] max-h-[520px] overflow-y-auto">
                {logsData?.alerts?.map((al: any) => (
                  <div key={al._id} className="p-4 space-y-1 font-mono text-xs">
                    <div className="flex items-center justify-between">
                      <span className="uppercase font-bold text-[10px] px-2 py-0.5 rounded bg-[#F3F1EA] border border-[#DCD8CB]">
                        {al.channel}
                      </span>
                      <span
                        className={`text-[10px] font-bold uppercase ${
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
                    {al.error && <div className="text-[10px] text-red-600">Error: {al.error}</div>}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 6: CONTACT INQUIRIES */}
        {activeTab === 'inquiries' && (
          <div className="space-y-4">
            {!inquiries || inquiries.length === 0 ? (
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
                      <div>
                        <h4 className="font-sans font-bold text-base text-[#0D0D0C]">
                          {inq.name}
                        </h4>
                        <a
                          href={`mailto:${inq.email}`}
                          className="text-xs font-mono text-[#1F5A3A] hover:underline"
                        >
                          {inq.email}
                        </a>
                      </div>

                      <div className="flex items-center gap-2 font-mono text-xs">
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

                    <p className="text-sm text-[#3A3832] whitespace-pre-wrap leading-relaxed">
                      {inq.message}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleUpdateInquiryStatus(inq._id, 'reviewed')}
                          className="px-3 py-1 rounded border border-[#DCD8CB] bg-[#F3F1EA] hover:bg-[#E6E2D6] text-xs font-mono font-bold uppercase cursor-pointer"
                        >
                          Mark Reviewed
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateInquiryStatus(inq._id, 'resolved')}
                          className="px-3 py-1 rounded bg-[#0D0D0C] text-[#C8F031] text-xs font-mono font-bold uppercase cursor-pointer"
                        >
                          Mark Resolved
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteInquiry(inq._id)}
                          className="p-1.5 rounded border border-[#DCD8CB] text-red-600 hover:bg-red-50 cursor-pointer"
                          title="Delete Inquiry"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <a
                        href={`mailto:${inq.email}?subject=Regarding%20your%20${siteConfig.name}%20inquiry`}
                        className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-[#1F5A3A] hover:underline"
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

        {/* TAB 8: SUPER-ADMIN AUDIT LOGS */}
        {activeTab === 'audit' && (
          <div className="space-y-4">
            <div className="bg-white rounded-xl border border-[#DCD8CB] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-sans font-extrabold text-sm text-[#0D0D0C]">
                  Super-Admin Security &amp; Governance Audit Trail
                </h3>
                <p className="text-[11px] font-mono text-[#6B675C] mt-0.5">
                  Tamper-evident record of configuration edits, billing overrides, user suspensions, and inquiry actions.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={auditActionFilter}
                  onChange={(e) => setAuditActionFilter(e.target.value)}
                  className="px-3 py-2 text-xs font-mono bg-[#F3F1EA] rounded-lg border border-[#DCD8CB] focus:outline-none"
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
                      downloadApiFile(`/admin/audit-logs/export?${params.toString()}`, `unbrekt-admin-audit.${fmt}`).catch(
                        (err: any) => setActionError(err?.message || 'Audit export failed')
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-xs font-mono font-bold uppercase cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{fmt}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => reloadAuditLogs()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-xs font-mono font-bold cursor-pointer"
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
            ) : !auditLogs || auditLogs.length === 0 ? (
              <div className="bg-white rounded-xl border border-[#DCD8CB] p-12 text-center font-mono text-xs text-[#6B675C]">
                No administrative audit entries found for the selected filter.
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-[#DCD8CB] overflow-hidden shadow-2xs">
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
                              <span className="block text-[10px] text-[#6B675C] truncate max-w-[160px]" title={entry.targetId}>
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
            )}
          </div>
        )}
      </main>

      {/* Change Plan Modal */}
      {editingPlanUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D0D0C]/60 backdrop-blur-xs p-4">
          <form
            onSubmit={handleChangePlan}
            className="bg-white rounded-xl border border-[#DCD8CB] max-w-md w-full p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#DCD8CB] pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#1F5A3A]" />
                <h3 className="font-sans font-extrabold text-base">Override Subscription Plan</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingPlanUser(null)}
                className="text-xs font-mono text-[#6B675C] hover:text-[#0D0D0C]"
              >
                ✕
              </button>
            </div>

            <div className="text-xs font-mono space-y-1">
              <div className="text-[#6B675C]">Target Account:</div>
              <div className="font-bold text-[#0D0D0C]">{editingPlanUser.email}</div>
            </div>

            <div>
              <label className="block text-xs font-mono font-bold uppercase mb-2">
                Select New Tier
              </label>
              <select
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
                className="px-4 py-2 rounded-lg border border-[#DCD8CB] font-mono text-xs font-bold uppercase cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPlan}
                className="px-5 py-2 rounded-md bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-mono text-xs font-bold uppercase transition-colors cursor-pointer"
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
        title="Delete User & Purge Workspaces"
        message={
          deletingUser
            ? `Are you sure you want to permanently delete "${deletingUser.email}" and purge all of their projects, dependencies, and snapshots? This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete Permanently"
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
        title="Delete Dependency"
        message={
          deletingDep
            ? `Are you sure you want to permanently delete "${deletingDep.name}" and its schema history? This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete Dependency"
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
