import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { Input } from '../shared/ui/Input';
import { Button } from '../shared/ui/Button';
import { DependencyGraphBg } from '../shared/ui/DependencyGraphBg';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';
import { SocialAuthButtons } from './components/SocialAuthButtons';
import { siteConfig } from '../config/site';

/** Editorial login page for user authentication. */
export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email || !password) {
      setError('Please provide both email and password.');
      return;
    }

    try {
      setLoading(true);
      await login(email, password);
      navigate('/app');
    } catch (err: any) {
      setError(err.message || 'Invalid email or password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-[#F3F1EA] text-[#0D0D0C] flex flex-col justify-center items-center px-4 py-12 selection:bg-[#C8F031] selection:text-[#0D0D0C] overflow-hidden">
      {/* Background Animated Dependency Graph - Hidden below 1024px (lg) with 0.4 opacity */}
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
            {siteConfig.tagline}
          </p>
        </div>

        {/* Main Card */}
        <div className="w-full max-w-md bg-white border border-[#DCD8CB] rounded-xl p-6 sm:p-8 shadow-sm pointer-events-auto space-y-5">
          <div>
            <h1 className="text-2xl font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
              Sign In
            </h1>
            <p className="text-xs text-[#6B675C] mt-1 font-mono">
              Enter your credentials to access your dashboard.
            </p>
          </div>

          {/* Social Auth (Google & GitHub) */}
          <SocialAuthButtons mode="login" />

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="Work Email"
              type="email"
              required
              placeholder="you@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />

            <div>
              <Input
                label="Password"
                type={showPassword ? 'text' : 'password'}
                required
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                labelAction={
                  <Link
                    to="/forgot-password"
                    className="text-[11px] font-mono text-[#6B675C] hover:text-[#0D0D0C] hover:underline"
                  >
                    Forgot password?
                  </Link>
                }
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
            </div>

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
              className="w-full mt-2 font-mono uppercase tracking-wider text-xs py-3"
            >
              Sign In
            </Button>
          </form>

          <div className="mt-6 pt-5 border-t border-[#DCD8CB] text-center text-xs text-[#6B675C]">
            <span>New to {siteConfig.name}? </span>
            <Link
              to="/signup"
              className="font-semibold text-[#0D0D0C] hover:text-[#1F5A3A] underline underline-offset-2 transition-colors"
            >
              Create an account
            </Link>
          </div>
        </div>

        {/* Back to Home Link */}
        <div className="mt-6 text-center pointer-events-auto">
          <Link
            to="/"
            className="text-xs font-mono text-[#6B675C] hover:text-[#0D0D0C] transition-colors"
          >
            ← Back to homepage
          </Link>
        </div>
      </div>
    </div>
  );
}
