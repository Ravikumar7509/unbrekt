import { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../dashboard/hooks/useApi';
import { api } from '../shared/lib/api';
import { siteConfig } from '../config/site';
import { logoImg } from '../shared/ui/BrandLogo';
import { Spinner } from '../dashboard/components/Spinner';
import { ErrorBox } from '../dashboard/components/ErrorBox';
import { TimeAgo } from '../dashboard/components/TimeAgo';
import { ConfirmDialog } from '../dashboard/components/ConfirmDialog';
import {
  Users,
  Layers,
  Activity,
  Server,
  ArrowLeft,
  Search,
  CheckCircle2,
  Mail,
  UserCheck,
  UserX,
  Trash2,
  Edit3,
  RefreshCw,
  Sparkles,
  Inbox
} from 'lucide-react';

interface AdminMetrics {
  totalUsers: number;
  totalProjects: number;
  totalDependencies: number;
  totalDrifts: number;
  totalAlertsSent: number;
  newInquiriesCount: number;
  plans: Record<string, number>;
}

interface AdminUser {
  _id: string;
  name: string;
  email: string;
  plan: 'free' | 'developer' | 'team' | 'pro' | 'enterprise';
  role: 'user' | 'admin';
  status: 'active' | 'suspended';
  providers: string[];
  projectsCount: number;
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

export default function AdminPage() {
  const [activeTab, setActiveTab] = useState<'users' | 'inquiries'>('users');
  const [searchQuery, setSearchQuery] = useState('');
  const [planFilter, setPlanFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  // Modal states
  const [editingPlanUser, setEditingPlanUser] = useState<AdminUser | null>(null);
  const [targetPlan, setTargetPlan] = useState<'free' | 'developer' | 'team' | 'pro' | 'enterprise'>('free');
  const [savingPlan, setSavingPlan] = useState(false);

  const [deletingUser, setDeletingUser] = useState<AdminUser | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // APIs
  const { data: metrics, reload: reloadMetrics } = useApi<AdminMetrics>('/admin/metrics');

  const usersQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.set('search', searchQuery.trim());
    if (planFilter !== 'all') params.set('plan', planFilter);
    if (statusFilter !== 'all') params.set('status', statusFilter);
    return `/admin/users?${params.toString()}`;
  }, [searchQuery, planFilter, statusFilter]);

  const { data: usersData, loading: loadingUsers, error: usersError, reload: reloadUsers } =
    useApi<UsersResponse>(usersQuery);

  const { data: inquiries, reload: reloadInquiries } = useApi<InquiryItem[]>('/admin/inquiries');

  const showNotification = (msg: string) => {
    setActionSuccess(msg);
    setTimeout(() => setActionSuccess(null), 3500);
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
      alert(err.message || 'Failed to update plan');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleToggleStatus = async (user: AdminUser) => {
    const nextStatus = user.status === 'suspended' ? 'active' : 'suspended';
    try {
      await api(`/admin/users/${user._id}/status`, {
        method: 'PATCH',
        body: { status: nextStatus }
      });
      showNotification(`Account ${user.email} marked as ${nextStatus.toUpperCase()}`);
      await reloadUsers();
    } catch (err: any) {
      alert(err.message || 'Failed to update account status');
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
      alert(err.message || 'Failed to delete user');
    } finally {
      setIsDeleting(false);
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
      alert(err.message || 'Failed to update inquiry');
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
              title="Return to App Dashboard"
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
              Live Control
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                reloadMetrics();
                reloadUsers();
                reloadInquiries();
              }}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-mono font-bold uppercase rounded-lg border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xs:inline">Sync</span>
            </button>
            <Link
              to="/app"
              className="hidden sm:inline-flex text-xs font-mono font-bold text-[#1F5A3A] hover:underline whitespace-nowrap"
            >
              Dashboard →
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 pt-8 space-y-6">
        {actionSuccess && (
          <div className="p-3.5 rounded-xl bg-[#EDF7ED] border border-[#1F5A3A]/30 text-xs font-mono font-bold text-[#1F5A3A] flex items-center gap-2 animate-in fade-in">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{actionSuccess}</span>
          </div>
        )}

        {/* Global KPI Stat Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          <div className="bg-white border border-[#DCD8CB] rounded-xl p-4 shadow-xs">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-mono uppercase font-bold text-[#6B675C]">Users</span>
              <Users className="w-4 h-4 text-[#0D0D0C]" />
            </div>
            <div className="text-2xl font-black font-mono text-[#0D0D0C]">
              {metrics?.totalUsers ?? '...'}
            </div>
          </div>

          <div className="bg-white border border-[#DCD8CB] rounded-xl p-4 shadow-xs">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-mono uppercase font-bold text-[#6B675C]">Projects</span>
              <Layers className="w-4 h-4 text-[#0D0D0C]" />
            </div>
            <div className="text-2xl font-black font-mono text-[#0D0D0C]">
              {metrics?.totalProjects ?? '...'}
            </div>
          </div>

          <div className="bg-white border border-[#DCD8CB] rounded-xl p-4 shadow-xs">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-mono uppercase font-bold text-[#6B675C]">Endpoints</span>
              <Server className="w-4 h-4 text-[#1F5A3A]" />
            </div>
            <div className="text-2xl font-black font-mono text-[#0D0D0C]">
              {metrics?.totalDependencies ?? '...'}
            </div>
          </div>

          <div className="bg-white border border-[#DCD8CB] rounded-xl p-4 shadow-xs">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-mono uppercase font-bold text-[#6B675C]">Drifts</span>
              <Activity className="w-4 h-4 text-[#D8341B]" />
            </div>
            <div className="text-2xl font-black font-mono text-[#0D0D0C]">
              {metrics?.totalDrifts ?? '...'}
            </div>
          </div>

          <div className="bg-white border border-[#DCD8CB] rounded-xl p-4 shadow-xs">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-mono uppercase font-bold text-[#6B675C]">Alerts Sent</span>
              <Mail className="w-4 h-4 text-[#E56D00]" />
            </div>
            <div className="text-2xl font-black font-mono text-[#0D0D0C]">
              {metrics?.totalAlertsSent ?? '...'}
            </div>
          </div>

          <div className="bg-white border border-[#DCD8CB] rounded-xl p-4 shadow-xs">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-mono uppercase font-bold text-[#6B675C]">Inquiries</span>
              <Inbox className="w-4 h-4 text-[#0D0D0C]" />
            </div>
            <div className="text-2xl font-black font-mono text-[#0D0D0C] flex items-center gap-2">
              <span>{metrics?.newInquiriesCount ?? 0}</span>
              {(metrics?.newInquiriesCount || 0) > 0 && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#D8341B] text-white">New</span>
              )}
            </div>
          </div>
        </div>

        {/* Plan Tiers Counter Strip */}
        {metrics?.plans && (
          <div className="bg-[#0D0D0C] text-[#F3F1EA] rounded-xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-4 font-mono text-xs">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#C8F031]" />
              <span className="font-bold uppercase tracking-wider text-white">Active Plan Subscriptions:</span>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <span>Free: <strong className="text-white">{metrics.plans.free || 0}</strong></span>
              <span>Developer: <strong className="text-[#C8F031]">{metrics.plans.developer || 0}</strong></span>
              <span>Team: <strong className="text-[#C8F031]">{metrics.plans.team || 0}</strong></span>
              <span>Pro: <strong className="text-[#C8F031]">{metrics.plans.pro || 0}</strong></span>
              <span>Enterprise: <strong className="text-[#C8F031]">{metrics.plans.enterprise || 0}</strong></span>
            </div>
          </div>
        )}

        {/* Tab Controls */}
        <div className="flex items-center gap-3 border-b border-[#DCD8CB] pb-px">
          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`flex items-center gap-2 px-4 py-2.5 font-mono text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer border-b-2 -mb-px ${
              activeTab === 'users'
                ? 'border-[#0D0D0C] text-[#0D0D0C] bg-white rounded-t-lg border-t border-x border-[#DCD8CB]'
                : 'border-transparent text-[#6B675C] hover:text-[#0D0D0C]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Users & Quotas ({usersData?.total || 0})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('inquiries')}
            className={`flex items-center gap-2 px-4 py-2.5 font-mono text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer border-b-2 -mb-px ${
              activeTab === 'inquiries'
                ? 'border-[#0D0D0C] text-[#0D0D0C] bg-white rounded-t-lg border-t border-x border-[#DCD8CB]'
                : 'border-transparent text-[#6B675C] hover:text-[#0D0D0C]'
            }`}
          >
            <Inbox className="w-3.5 h-3.5" />
            <span>Contact Inquiries ({inquiries?.length || 0})</span>
          </button>
        </div>

        {/* TAB 1: USERS MANAGEMENT */}
        {activeTab === 'users' && (
          <div className="space-y-4">
            {/* Filter bar */}
            <div className="bg-white border border-[#DCD8CB] rounded-xl p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-[#9A978B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search user by email or name..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3.5 py-2 text-xs font-mono bg-[#F3F1EA]/60 border border-[#DCD8CB] rounded-lg text-[#0D0D0C] placeholder-[#9A978B] focus:outline-hidden focus:border-[#0D0D0C]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={planFilter}
                  onChange={(e) => setPlanFilter(e.target.value)}
                  className="text-xs font-mono px-3 py-2 rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden cursor-pointer"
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
                  className="text-xs font-mono px-3 py-2 rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden cursor-pointer"
                >
                  <option value="all">All Statuses</option>
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>
            </div>

            {/* Users Table */}
            {loadingUsers && !usersData ? (
              <Spinner label="Loading user registry..." />
            ) : usersError ? (
              <ErrorBox message={usersError} onRetry={reloadUsers} />
            ) : !usersData || usersData.users.length === 0 ? (
              <div className="p-10 rounded-xl bg-white border border-[#DCD8CB] text-center font-mono text-xs text-[#6B675C]">
                No users found matching your filters.
              </div>
            ) : (
              <div className="bg-white border border-[#DCD8CB] rounded-xl overflow-hidden shadow-xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs">
                    <thead className="bg-[#F3F1EA] border-b border-[#DCD8CB] text-[10px] uppercase font-bold tracking-wider text-[#6B675C]">
                      <tr>
                        <th className="py-3 px-4">User</th>
                        <th className="py-3 px-4">Auth Provider</th>
                        <th className="py-3 px-4">Active Plan</th>
                        <th className="py-3 px-4">Projects</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Joined</th>
                        <th className="py-3 px-4 text-right">Controls</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DCD8CB]">
                      {usersData.users.map((u) => {
                        const isSuperAdmin = u.email.toLowerCase() === 'satyaravi612@gmail.com';
                        return (
                          <tr key={u._id} className="hover:bg-[#F3F1EA]/40 transition-colors">
                            <td className="py-3 px-4">
                              <div className="font-bold text-[#0D0D0C] flex items-center gap-1.5">
                                <span>{u.name || u.email.split('@')[0]}</span>
                                {isSuperAdmin && (
                                  <span className="text-[9px] font-black uppercase px-1.5 py-0.2 rounded bg-[#0D0D0C] text-[#C8F031]">
                                    Owner
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-[#6B675C]">{u.email}</div>
                            </td>

                            <td className="py-3 px-4">
                              <div className="flex flex-wrap gap-1">
                                {(u.providers || ['password']).map((p) => (
                                  <span
                                    key={p}
                                    className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#F3F1EA] text-[#6B675C] border border-[#DCD8CB]"
                                  >
                                    {p}
                                  </span>
                                ))}
                              </div>
                            </td>

                            <td className="py-3 px-4">
                              <span
                                className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                                  u.plan === 'enterprise'
                                    ? 'bg-[#0D0D0C] text-[#C8F031]'
                                    : u.plan === 'pro'
                                    ? 'bg-[#1F5A3A] text-white'
                                    : u.plan === 'team'
                                    ? 'bg-[#C8F031] text-[#0D0D0C]'
                                    : u.plan === 'developer'
                                    ? 'bg-[#E8F4FD] text-[#0A66C2]'
                                    : 'bg-[#ECE9DF] text-[#6B675C]'
                                }`}
                              >
                                {u.plan}
                              </span>
                            </td>

                            <td className="py-3 px-4 text-[#0D0D0C] font-bold">
                              {u.projectsCount}
                            </td>

                            <td className="py-3 px-4">
                              <span
                                className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                                  u.status === 'suspended'
                                    ? 'bg-[#FDE7E2] text-[#D8341B]'
                                    : 'bg-[#E3EFE7] text-[#1F5A3A]'
                                }`}
                              >
                                {u.status || 'active'}
                              </span>
                            </td>

                            <td className="py-3 px-4 text-[#6B675C] whitespace-nowrap">
                              <TimeAgo date={u.createdAt} />
                            </td>

                            <td className="py-3 px-4 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                {/* Change Plan */}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingPlanUser(u);
                                    setTargetPlan(u.plan);
                                  }}
                                  className="px-2 py-1 rounded border border-[#DCD8CB] hover:border-[#0D0D0C] hover:bg-white text-[11px] font-bold text-[#0D0D0C] inline-flex items-center gap-1 cursor-pointer"
                                  title="Change Plan"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span>Plan</span>
                                </button>

                                {/* Suspend / Activate */}
                                {!isSuperAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleStatus(u)}
                                    className={`p-1 rounded border text-[11px] cursor-pointer ${
                                      u.status === 'suspended'
                                        ? 'border-[#1F5A3A] text-[#1F5A3A] hover:bg-[#E3EFE7]'
                                        : 'border-[#D8341B]/40 text-[#D8341B] hover:bg-[#FDE7E2]'
                                    }`}
                                    title={u.status === 'suspended' ? 'Activate User' : 'Suspend User'}
                                  >
                                    {u.status === 'suspended' ? (
                                      <UserCheck className="w-3.5 h-3.5" />
                                    ) : (
                                      <UserX className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                )}

                                {/* Delete User */}
                                {!isSuperAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => setDeletingUser(u)}
                                    className="p-1 rounded text-[#9A978B] hover:text-[#D8341B] hover:bg-[#FDE7E2] cursor-pointer"
                                    title="Delete User"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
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

        {/* TAB 2: INQUIRIES MANAGEMENT */}
        {activeTab === 'inquiries' && (
          <div className="space-y-4">
            {!inquiries || inquiries.length === 0 ? (
              <div className="p-10 rounded-xl bg-white border border-[#DCD8CB] text-center font-mono text-xs text-[#6B675C]">
                No messages submitted through landing page yet.
              </div>
            ) : (
              <div className="space-y-3">
                {inquiries.map((inq) => (
                  <div
                    key={inq._id}
                    className="p-5 rounded-xl border border-[#DCD8CB] bg-white shadow-xs space-y-3 font-mono text-xs"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#DCD8CB]/60 pb-2.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-[#0D0D0C] font-sans">{inq.name}</span>
                        <a
                          href={`mailto:${inq.email}`}
                          className="text-[#1F5A3A] underline text-xs"
                        >
                          {inq.email}
                        </a>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="text-[11px] text-[#6B675C]">
                          <TimeAgo date={inq.createdAt} />
                        </span>
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                            inq.status === 'new'
                              ? 'bg-[#D8341B] text-white'
                              : inq.status === 'reviewed'
                              ? 'bg-[#E56D00] text-white'
                              : 'bg-[#1F5A3A] text-white'
                          }`}
                        >
                          {inq.status}
                        </span>
                      </div>
                    </div>

                    <p className="text-[#33312C] leading-relaxed whitespace-pre-wrap bg-[#F3F1EA]/50 p-3 rounded-lg border border-[#DCD8CB]/50">
                      {inq.message}
                    </p>

                    <div className="flex items-center justify-between pt-1">
                      <a
                        href={`mailto:${inq.email}?subject=Regarding%20your%20${siteConfig.name}%20inquiry`}
                        className="text-xs font-bold text-[#0D0D0C] hover:text-[#1F5A3A] underline inline-flex items-center gap-1.5"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>Reply via Email</span>
                      </a>

                      <div className="flex items-center gap-2">
                        {inq.status !== 'reviewed' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateInquiryStatus(inq._id, 'reviewed')}
                            className="px-2.5 py-1 rounded border border-[#DCD8CB] hover:bg-[#F3F1EA] text-[11px] font-bold text-[#6B675C] cursor-pointer"
                          >
                            Mark Reviewed
                          </button>
                        )}
                        {inq.status !== 'resolved' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateInquiryStatus(inq._id, 'resolved')}
                            className="px-2.5 py-1 rounded bg-[#0D0D0C] text-[#C8F031] text-[11px] font-bold cursor-pointer"
                          >
                            Mark Resolved
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Change Plan Modal */}
      {editingPlanUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D0D0C]/50 backdrop-blur-xs">
          <div className="bg-white border border-[#DCD8CB] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-5 animate-in fade-in">
            <h3 className="text-base font-bold uppercase font-sans text-[#0D0D0C]">
              Override User Plan
            </h3>
            <p className="text-xs font-mono text-[#6B675C]">
              Manually change active subscription tier for{' '}
              <strong className="text-[#0D0D0C]">{editingPlanUser.email}</strong>:
            </p>

            <form onSubmit={handleChangePlan} className="space-y-4">
              <select
                value={targetPlan}
                onChange={(e) => setTargetPlan(e.target.value as any)}
                className="w-full px-3.5 py-2.5 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden cursor-pointer"
              >
                <option value="free">Free (1 Project, 3 Endpoints)</option>
                <option value="developer">Developer (5 Projects, 20 Endpoints)</option>
                <option value="team">Team (20 Projects, 100 Endpoints)</option>
                <option value="pro">Pro (100 Projects, 500 Endpoints)</option>
                <option value="enterprise">Enterprise (Unlimited Projects & Endpoints)</option>
              </select>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingPlanUser(null)}
                  className="px-4 py-2 rounded-lg border border-[#DCD8CB] text-xs font-mono text-[#6B675C]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPlan}
                  className="px-4 py-2 rounded-lg bg-[#0D0D0C] text-[#C8F031] text-xs font-mono font-bold uppercase cursor-pointer disabled:opacity-50"
                >
                  {savingPlan ? 'Updating...' : 'Save Plan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete User Confirmation Modal */}
      <ConfirmDialog
        isOpen={!!deletingUser}
        title="Delete User & Workspaces"
        message={`Are you sure you want to permanently delete user "${deletingUser?.email}"? All of their registered projects, MCP dependencies, schema snapshots, and change records will be erased.`}
        confirmLabel="Permanently Delete"
        confirmVariant="danger"
        loading={isDeleting}
        onConfirm={handleDeleteUser}
        onCancel={() => setDeletingUser(null)}
      />
    </div>
  );
}
