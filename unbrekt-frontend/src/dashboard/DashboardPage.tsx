import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button } from '../shared/ui/Button';
import { ConfirmDialog } from './components/ConfirmDialog';
import { LogOut, ShieldCheck, Box, Server, Sparkles } from 'lucide-react';
import { siteConfig } from '../config/site';

/** Protected dashboard home page displaying user credentials and active plan. */
export default function DashboardPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  const handleConfirmLogout = () => {
    setShowLogoutConfirm(false);
    logout();
    navigate('/');
  };

  return (
    <div className="min-h-screen bg-[#F3F1EA] text-[#0D0D0C] selection:bg-[#C8F031] selection:text-[#0D0D0C]">
      {/* Top Bar */}
      <header className="bg-white border-b border-[#DCD8CB] px-6 py-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link to="/" className="flex items-center gap-2">
              <span className="w-3.5 h-3.5 bg-[#C8F031] inline-block" />
              <span className="font-extrabold text-lg tracking-tight uppercase font-sans">
                {siteConfig.name}
              </span>
            </Link>
            <span className="text-[#DCD8CB]">/</span>
            <span className="text-xs font-mono uppercase tracking-wider text-[#6B675C]">
              Console
            </span>
          </div>

          <div className="flex items-center gap-4">
            <div className="hidden sm:flex items-center gap-2 text-xs font-mono bg-[#F3F1EA] border border-[#DCD8CB] px-3 py-1.5 rounded-md">
              <span className="text-[#6B675C]">{user?.email}</span>
              <span className="text-[#DCD8CB]">·</span>
              <span className="font-semibold text-[#1F5A3A] uppercase tracking-wider">
                {user?.plan || 'free'} plan
              </span>
            </div>

            <Button
              variant="outline"
              onClick={() => setShowLogoutConfirm(true)}
              className="text-xs py-1.5 px-3 flex items-center gap-1.5 border-[#DCD8CB]"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log out</span>
            </Button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-6 py-10">
        <div className="mb-8">
          <p className="font-mono text-xs uppercase tracking-widest text-[#1F5A3A] font-semibold mb-1">
            Authenticated Workspace
          </p>
          <h1 className="text-3xl font-extrabold uppercase tracking-tight text-[#0D0D0C]">
            Welcome, {user?.email?.split('@')[0]}
          </h1>
          <p className="text-sm text-[#6B675C] mt-1 font-mono">
            User ID: {user?.id} · Active Plan: {user?.plan?.toUpperCase()}
          </p>
        </div>

        {/* Status Card */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-10">
          <div className="bg-white border border-[#DCD8CB] rounded-xl p-6 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <span className="font-mono text-xs uppercase tracking-wider text-[#6B675C]">
                Auth Status
              </span>
              <ShieldCheck className="w-5 h-5 text-[#1F5A3A]" />
            </div>
            <div className="text-2xl font-bold font-sans text-[#0D0D0C]">Active</div>
            <p className="text-xs text-[#6B675C] mt-1">
              Verified via JWT Bearer token
            </p>
          </div>

          <div className="bg-white border border-[#DCD8CB] rounded-xl p-6 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <span className="font-mono text-xs uppercase tracking-wider text-[#6B675C]">
                Monitored Projects
              </span>
              <Box className="w-5 h-5 text-[#0D0D0C]" />
            </div>
            <div className="text-2xl font-bold font-sans text-[#0D0D0C]">0 / 1</div>
            <p className="text-xs text-[#6B675C] mt-1">
              Free plan limit (1 project)
            </p>
          </div>

          <div className="bg-white border border-[#DCD8CB] rounded-xl p-6 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <span className="font-mono text-xs uppercase tracking-wider text-[#6B675C]">
                Dependencies
              </span>
              <Server className="w-5 h-5 text-[#0D0D0C]" />
            </div>
            <div className="text-2xl font-bold font-sans text-[#0D0D0C]">0 / 3</div>
            <p className="text-xs text-[#6B675C] mt-1">
              Free plan limit (3 MCP endpoints)
            </p>
          </div>
        </div>

        {/* Placeholder Information Banner */}
        <div className="rounded-xl border border-[#DCD8CB] bg-white p-8">
          <div className="flex items-center gap-3 mb-3">
            <Sparkles className="w-5 h-5 text-[#1F5A3A]" />
            <h2 className="text-lg font-bold font-sans uppercase tracking-tight text-[#0D0D0C]">
              Frontend Auth Verified
            </h2>
          </div>
          <p className="text-sm text-[#6B675C] leading-relaxed max-w-2xl">
            Token storage, route guard, session hydration from <code className="bg-[#F3F1EA] px-1 py-0.5 rounded font-mono text-xs">/api/auth/me</code>, and logout flow are fully working. The complete project dashboard pages will be connected in <strong>06. Dashboard</strong>.
          </p>
        </div>
      </main>

      {/* Logout Confirmation Modal */}
      <ConfirmDialog
        isOpen={showLogoutConfirm}
        title="Confirm Sign Out"
        message={`Are you sure you want to sign out of ${siteConfig.name} console?`}
        confirmLabel="Log out"
        cancelLabel="Cancel"
        confirmVariant="danger"
        icon={<LogOut className="w-5 h-5 text-[#D8341B]" />}
        iconBg="bg-[#FDE7E2]"
        onConfirm={handleConfirmLogout}
        onCancel={() => setShowLogoutConfirm(false)}
      />
    </div>
  );
}
