import React, { useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { Input } from '../shared/ui/Input';
import { Button } from '../shared/ui/Button';
import { DependencyGraphBg } from '../shared/ui/DependencyGraphBg';
import { api } from '../shared/lib/api';
import { AlertCircle, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { siteConfig } from '../config/site';

export default function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const navigate = useNavigate();

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!token) {
      setError('Password reset token missing or invalid. Please request a new link.');
      return;
    }

    if (!password || !confirmPassword) {
      setError('Please fill in both password fields.');
      return;
    }

    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match. Please re-enter.');
      return;
    }

    try {
      setLoading(true);
      await api('/auth/reset-password', {
        method: 'POST',
        body: { token, password }
      });
      setSuccess(true);
      setTimeout(() => {
        navigate('/login');
      }, 2500);
    } catch (err: any) {
      setError(err.message || 'Failed to reset password. The link might be expired.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-[#F3F1EA] text-[#0D0D0C] flex flex-col justify-center items-center px-4 py-12 selection:bg-[#C8F031] selection:text-[#0D0D0C] overflow-hidden">
      {/* Background Animated Dependency Graph */}
      <DependencyGraphBg variant="auth" className="hidden lg:block opacity-40" />

      {/* Foreground Content */}
      <div className="relative z-10 w-full flex flex-col items-center pointer-events-none">
        {/* Brand Header */}
        <div className="text-center mb-8 pointer-events-auto">
          <Link to="/" className="inline-flex items-center gap-2 mb-3 group">
            <span className="w-4 h-4 bg-[#C8F031] group-hover:scale-110 transition-transform inline-block" />
            <span className="font-extrabold text-2xl tracking-tight uppercase font-sans text-[#0D0D0C]">
              {siteConfig.name}
            </span>
          </Link>
          <p className="text-sm font-mono text-[#6B675C]">
            AI Agent Dependency & Change Intelligence
          </p>
        </div>

        {/* Main Card */}
        <div className="w-full max-w-md bg-white border border-[#DCD8CB] rounded-xl p-6 sm:p-8 shadow-sm pointer-events-auto">
          {!success ? (
            <>
              <div className="mb-6">
                <h1 className="text-2xl font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
                  Set New Password
                </h1>
                <p className="text-xs text-[#6B675C] mt-1 font-mono">
                  Create a strong password for your account.
                </p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <Input
                  label="New Password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="At least 8 characters"
                  hint="Use at least 8 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  rightElement={
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="p-1 text-[#6B675C] hover:text-[#0D0D0C] transition-colors cursor-pointer"
                      title={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  }
                />

                <Input
                  label="Confirm New Password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  placeholder="Re-enter password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  rightElement={
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="p-1 text-[#6B675C] hover:text-[#0D0D0C] transition-colors cursor-pointer"
                      title={showConfirmPassword ? 'Hide password' : 'Show password'}
                    >
                      {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  }
                />

                {!token && (
                  <div className="p-3 rounded-md bg-[#FDE7E2] border border-[#D8341B]/30 text-xs text-[#D8341B] font-mono">
                    Missing reset token. Please open the link received in your email or{' '}
                    <Link to="/forgot-password" className="underline font-bold">
                      request a new reset link
                    </Link>
                    .
                  </div>
                )}

                {/* Error Alert placed at bottom */}
                {error && (
                  <div className="p-3 rounded-md bg-[#FDE7E2] border border-[#D8341B]/30 flex items-start gap-2.5 text-xs text-[#D8341B] animate-in fade-in duration-150">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <Button
                  type="submit"
                  variant="primary"
                  loading={loading}
                  disabled={!token}
                  className="w-full mt-2 font-mono uppercase tracking-wider text-xs py-3"
                >
                  Update Password
                </Button>
              </form>
            </>
          ) : (
            <div className="text-center space-y-4 py-4">
              <div className="w-12 h-12 bg-[#C8F031] text-[#0D0D0C] rounded-full flex items-center justify-center mx-auto shadow-xs">
                <CheckCircle2 className="w-6 h-6" />
              </div>

              <div>
                <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
                  Password Updated!
                </h2>
                <p className="text-xs text-[#6B675C] font-mono mt-1">
                  Your password has been successfully updated. Redirecting to Sign In...
                </p>
              </div>

              <div className="pt-2">
                <Button
                  variant="primary"
                  onClick={() => navigate('/login')}
                  className="w-full text-xs font-mono py-2.5"
                >
                  Go to Sign In
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
