import React, { useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { Input } from '../shared/ui/Input';
import { Button } from '../shared/ui/Button';
import { DependencyGraphBg } from '../shared/ui/DependencyGraphBg';
import { api } from '../shared/lib/api';
import { CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { BrandLogo } from '../shared/ui/BrandLogo';
import { HeadingBackButton } from '../shared/ui/HeadingBackButton';
import { usePublicConfig } from '../shared/hooks/usePublicConfig';
import { siteConfig } from '../config/site';
import { useToast } from '../shared/ui/useToast';

export default function ResetPasswordPage() {
  const { publicConfig } = usePublicConfig();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const navigate = useNavigate();
  const toast = useToast();

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!token) {
      toast.error('Password reset token missing or invalid. Please request a new link.');
      return;
    }

    if (!password || !confirmPassword) {
      toast.error('Please fill in both password fields.');
      return;
    }

    if (password.length < 8) {
      toast.error('Password must be at least 8 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      toast.error('Passwords do not match. Please re-enter.');
      return;
    }

    try {
      setLoading(true);
      await api('/auth/reset-password', {
        method: 'POST',
        body: { token, password }
      });
      setSuccess(true);
      toast.success('Password updated! Redirecting to Sign In...');
      setTimeout(() => {
        navigate('/login');
      }, 2500);
    } catch (err: any) {
      toast.error(err.message || 'Failed to reset password. The link might be expired.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-[#F3F1EA] text-[#0D0D0C] flex flex-col justify-center items-center px-4 py-12 selection:bg-[#C8F031] selection:text-[#0D0D0C] overflow-x-clip">
      {/* Background Animated Dependency Graph */}
      <DependencyGraphBg variant="auth" className="hidden lg:block opacity-40" />

      {/* Foreground Content */}
      <div className="relative z-10 w-full flex flex-col items-center pointer-events-none">
        {/* Brand Header */}
        <div className="text-center mb-8 pointer-events-auto">
          <Link to="/" className="inline-flex mb-3 group">
            <BrandLogo size="lg" />
          </Link>
          <p className="text-sm font-mono text-[#6B675C]">
            {publicConfig.appTagline || siteConfig.tagline}
          </p>
        </div>

        {/* Main Card */}
        <div className="w-full max-w-md bg-white border border-[#DCD8CB] rounded-xl p-6 sm:p-8 shadow-sm pointer-events-auto">
          {!success ? (
            <>
              <div className="mb-6 space-y-2.5">
                <HeadingBackButton fallback="/login" label="Back to Sign In" />
                <div>
                  <h1 className="text-2xl font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
                    Set New Password
                  </h1>
                  <p className="text-xs text-[#6B675C] mt-1 font-mono">
                    Create a strong password for your account.
                  </p>
                </div>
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
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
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
                        aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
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

                  <Button
                    type="submit"
                    variant="primary"
                    loading={loading}
                    disabled={!token}
                    className="w-full mt-2 font-mono uppercase tracking-wider text-xs py-3 whitespace-nowrap"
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
                  <h1 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
                    Password Updated!
                  </h1>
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
