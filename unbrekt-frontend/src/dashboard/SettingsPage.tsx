import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useApi } from './hooks/useApi';
import { api } from '../shared/lib/api';
import { Button } from '../shared/ui/Button';
import { UpgradeModal } from './components/UpgradeModal';
import { siteConfig } from '../config/site';
import {
  User,
  Sparkles,
  Layers,
  AlertTriangle,
  Check,
  CreditCard
} from 'lucide-react';

interface PlanResponse {
  plan: string;
  limits: {
    maxProjects: number;
    maxDependencies: number;
    scanIntervalMinutes: number;
  };
  usage: {
    projects: number;
    dependencies: number;
  };
}

export default function SettingsPage() {
  const { user, logout, updateProfile } = useAuth();
  const { data: planData, reload: reloadPlan } = useApi<PlanResponse>('/plan');

  const [isUpgradeModalOpen, setIsUpgradeModalOpen] = useState(false);
  const [nameInput, setNameInput] = useState(user?.name || '');
  const [savingName, setSavingName] = useState(false);
  const [nameSuccess, setNameSuccess] = useState(false);

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);

  const plan = user?.plan || 'free';
  const displayName = user?.name?.trim() || user?.email?.split('@')[0] || 'Developer';

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingName(true);
      await updateProfile(nameInput.trim());
      setNameSuccess(true);
      setTimeout(() => setNameSuccess(false), 3000);
    } catch (err: any) {
      alert(err.message || 'Failed to update profile');
    } finally {
      setSavingName(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText !== 'DELETE') return;
    try {
      setDeleting(true);
      await api('/auth/me', { method: 'DELETE' }).catch(() => {});
      logout();
    } catch {
      logout();
    }
  };

  return (
    <div className="space-y-8 max-w-4xl animate-in fade-in duration-200">
      {/* Title Bar */}
      <div className="pb-2 border-b border-[#DCD8CB]/70">
        <h1 className="text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-[#0D0D0C] font-sans">
          Account & Plan Settings
        </h1>
        <p className="text-xs sm:text-sm text-[#6B675C] mt-1 font-mono">
          Manage your personal profile, active subscription plan, and workspace quotas.
        </p>
      </div>

      {/* 1. Profile Section */}
      <div className="bg-white border border-[#DCD8CB] rounded-xl p-6 shadow-xs space-y-5">
        <div className="flex items-center gap-2 border-b border-[#DCD8CB] pb-3">
          <User className="w-4 h-4 text-[#0D0D0C]" />
          <h2 className="font-mono font-bold text-sm uppercase tracking-wider text-[#0D0D0C]">
            Profile Information
          </h2>
        </div>

        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-[#0D0D0C] text-[#C8F031] font-mono font-extrabold text-xl flex items-center justify-center">
              {displayName.charAt(0).toUpperCase()}
            </div>
            <div>
              <span className="font-mono text-sm font-bold text-[#0D0D0C] block">
                {displayName}
              </span>
              <span className="font-mono text-xs text-[#6B675C]">
                {user?.email}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="block text-[11px] font-mono text-[#6B675C] uppercase mb-1">
                Full Name
              </label>
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono text-[#6B675C] uppercase mb-1">
                Email Address
              </label>
              <input
                type="email"
                disabled
                value={user?.email || ''}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-[#F3F1EA] text-[#6B675C] cursor-not-allowed"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[#DCD8CB]/50">
            {nameSuccess ? (
              <span className="text-xs font-mono font-bold text-[#1F5A3A] flex items-center gap-1.5 animate-in fade-in">
                <Check className="w-4 h-4" />
                Profile updated successfully
              </span>
            ) : (
              <span className="text-[11px] font-mono text-[#6B675C] truncate">
                Authentication powered by {siteConfig.name} OTP & JWT Engine
              </span>
            )}

            <Button type="submit" disabled={savingName} className="px-4 py-2 text-xs font-mono self-end sm:self-auto shrink-0 shadow-xs">
              {savingName ? 'Saving...' : 'Save Profile'}
            </Button>
          </div>
        </form>
      </div>

      {/* 2. Plan & Quotas Section */}
      <div className="bg-white border border-[#DCD8CB] rounded-xl p-6 shadow-xs space-y-5">
        <div className="flex items-center justify-between border-b border-[#DCD8CB] pb-3">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-[#0D0D0C]" />
            <h2 className="font-mono font-bold text-sm uppercase tracking-wider text-[#0D0D0C]">
              Subscription Plan & Usage
            </h2>
          </div>

          <span className="font-mono text-xs font-extrabold uppercase px-2.5 py-0.5 rounded-full bg-[#C8F031] text-[#0D0D0C] border border-[#0D0D0C]/20">
            {plan.toUpperCase()} TIER
          </span>
        </div>

        {/* Usage meters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Projects Meter */}
          <div className="p-4 rounded-xl border border-[#DCD8CB] bg-[#F3F1EA]/50 space-y-2">
            <div className="flex items-center justify-between font-mono text-xs">
              <span className="text-[#6B675C] flex items-center gap-1.5 font-bold">
                <Layers className="w-3.5 h-3.5 text-[#0D0D0C]" />
                Projects Capacity
              </span>
              <span className="font-extrabold text-[#0D0D0C]">
                {planData?.usage.projects ?? 0} / {planData?.limits.maxProjects ?? 1}
              </span>
            </div>
            <div className="w-full bg-[#DCD8CB] h-2 rounded-full overflow-hidden">
              <div
                className="bg-[#0D0D0C] h-full transition-all duration-300"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round(
                      ((planData?.usage.projects ?? 0) / (planData?.limits.maxProjects ?? 1)) * 100
                    )
                  )}%`
                }}
              />
            </div>
          </div>

          {/* Monitored Dependencies Meter */}
          <div className="p-4 rounded-xl border border-[#DCD8CB] bg-[#F3F1EA]/50 space-y-2">
            <div className="flex items-center justify-between font-mono text-xs">
              <span className="text-[#6B675C] flex items-center gap-1.5 font-bold">
                <Layers className="w-3.5 h-3.5 text-[#0D0D0C]" />
                Dependencies Monitored
              </span>
              <span className="font-extrabold text-[#0D0D0C]">
                {planData?.usage.dependencies ?? 0} / {planData?.limits.maxDependencies ?? 3}
              </span>
            </div>
            <div className="w-full bg-[#DCD8CB] h-2 rounded-full overflow-hidden">
              <div
                className="bg-[#C8F031] h-full transition-all duration-300"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round(
                      ((planData?.usage.dependencies ?? 0) / (planData?.limits.maxDependencies ?? 3)) * 100
                    )
                  )}%`
                }}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
          <div className="text-xs font-mono text-[#6B675C]">
            Scan Interval: <strong className="text-[#0D0D0C]">Every {planData?.limits.scanIntervalMinutes ?? 60} minutes</strong>
          </div>

          <Button onClick={() => setIsUpgradeModalOpen(true)} className="gap-2">
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              {(planData?.plan || user?.plan || 'free').toLowerCase() === 'enterprise'
                ? 'Manage Plan & Quotas'
                : 'Upgrade Subscription'}
            </span>
          </Button>
        </div>
      </div>

      {/* 3. Danger Zone */}
      <div className="bg-white border border-[#D8341B]/30 rounded-xl p-6 shadow-xs space-y-4">
        <div className="flex items-center gap-2 border-b border-[#D8341B]/20 pb-3">
          <AlertTriangle className="w-4 h-4 text-[#D8341B]" />
          <h2 className="font-mono font-bold text-sm uppercase tracking-wider text-[#D8341B]">
            Danger Zone
          </h2>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="font-mono text-xs font-bold text-[#0D0D0C] block">
              Delete Account & Workspaces
            </span>
            <p className="font-mono text-[11px] text-[#6B675C]">
              Permanently purges all monitored MCP dependencies, historical schema snapshots, and change records.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowDeleteModal(true)}
            className="px-4 py-2 rounded-lg border border-[#D8341B] bg-white text-[#D8341B] hover:bg-[#D8341B]/10 font-mono text-xs font-bold transition-colors cursor-pointer shrink-0"
          >
            Delete Account
          </button>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D0D0C]/60 backdrop-blur-xs">
          <div className="bg-white border border-[#DCD8CB] rounded-xl max-w-md w-full p-6 shadow-2xl space-y-4 animate-in fade-in">
            <h3 className="text-lg font-bold uppercase font-sans text-[#D8341B]">
              Confirm Account Deletion
            </h3>
            <p className="text-xs font-mono text-[#6B675C] leading-relaxed">
              This action cannot be undone. To confirm, type <strong>DELETE</strong> below:
            </p>
            <input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="DELETE"
              className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-white text-[#0D0D0C] focus:outline-hidden focus:border-[#D8341B]"
            />
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                className="px-3 py-2 rounded-lg border border-[#DCD8CB] text-xs font-mono text-[#6B675C] hover:text-[#0D0D0C]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteConfirmText !== 'DELETE' || deleting}
                onClick={handleDeleteAccount}
                className="px-4 py-2 rounded-lg bg-[#D8341B] text-white text-xs font-mono font-bold hover:bg-[#b52813] disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Permanently Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      <UpgradeModal
        isOpen={isUpgradeModalOpen}
        onClose={() => {
          setIsUpgradeModalOpen(false);
          reloadPlan();
        }}
      />
    </div>
  );
}
