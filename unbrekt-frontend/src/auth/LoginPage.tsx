import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth, type TwoFactorChallenge } from './AuthContext';
import { Input } from '../shared/ui/Input';
import { Button } from '../shared/ui/Button';
import { DependencyGraphBg } from '../shared/ui/DependencyGraphBg';
import { AlertCircle, ArrowLeft, Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react';
import { SocialAuthButtons } from './components/SocialAuthButtons';
import { siteConfig } from '../config/site';
import { BrandLogo } from '../shared/ui/BrandLogo';
import { TurnstileWidget } from '../shared/ui/TurnstileWidget';
import { usePublicConfig } from '../shared/hooks/usePublicConfig';
import { peekPostLoginRedirect, savePostLoginRedirect } from './redirectTarget';

/** Editorial login page for user authentication with optional Authenticator 2FA verification. */
export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [localChallenge, setLocalChallenge] = useState<TwoFactorChallenge | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');

  const {
    login,
    verifyTwoFactorLogin,
    pendingTwoFactor,
    clearPendingTwoFactor,
    clearOAuthError
  } = useAuth();
  const { publicConfig } = usePublicConfig();
  const navigate = useNavigate();
  const location = useLocation();

  const activeChallenge = localChallenge || pendingTwoFactor;

  useEffect(() => {
    const stateFrom = (location.state as { from?: any } | null)?.from;
    if (stateFrom) {
      savePostLoginRedirect(stateFrom);
    }
  }, [location.state]);

  const turnstileRequired =
    publicConfig.turnstileEnabled &&
    Boolean(publicConfig.turnstileSiteKey || siteConfig.auth.turnstileSiteKey);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    clearOAuthError();

    if (!email || !password) {
      setError('Please provide both email and password.');
      return;
    }

    if (turnstileRequired && !turnstileToken) {
      setError('Please complete the Cloudflare security check before signing in.');
      return;
    }

    try {
      setLoading(true);
      const result = await login(email, password, turnstileToken || undefined);
      if (result.status === 'requires_2fa') {
        setLocalChallenge({
          challengeToken: result.challengeToken,
          emailMasked: result.emailMasked
        });
        setTwoFactorCode('');
        return;
      }
      navigate(peekPostLoginRedirect(location.state, '/app'), { replace: true });
    } catch (err: any) {
      setError(err.message || 'Invalid email or password.');
      if (turnstileRequired) {
        setTurnstileToken(null);
        setTurnstileResetKey((k) => k + 1);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChallenge) return;
    setError(null);

    const cleanedCode = twoFactorCode.trim();
    if (!cleanedCode || cleanedCode.length < 6) {
      setError('Enter your 6-digit authenticator code or an 8-character recovery code.');
      return;
    }

    try {
      setLoading(true);
      await verifyTwoFactorLogin(activeChallenge.challengeToken, cleanedCode);
      setLocalChallenge(null);
      clearPendingTwoFactor();
      navigate(peekPostLoginRedirect(location.state, '/app'), { replace: true });
    } catch (err: any) {
      setError(err.message || 'Invalid authenticator or recovery code.');
    } finally {
      setLoading(false);
    }
  };

  const handleCancelTwoFactor = () => {
    setLocalChallenge(null);
    clearPendingTwoFactor();
    setTwoFactorCode('');
    setError(null);
    if (turnstileRequired) {
      setTurnstileToken(null);
      setTurnstileResetKey((k) => k + 1);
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
          <Link to="/" className="inline-flex mb-3 group">
            <BrandLogo size="lg" />
          </Link>
          <p className="text-sm font-mono text-[#6B675C]">
            {publicConfig.appTagline || siteConfig.tagline}
          </p>
        </div>

        {/* Main Card */}
        <div className="w-full max-w-md bg-white border border-[#DCD8CB] rounded-xl p-6 sm:p-8 shadow-sm pointer-events-auto space-y-5">
          {activeChallenge ? (
            <div className="space-y-5 animate-in fade-in duration-150">
              <button
                type="button"
                onClick={handleCancelTwoFactor}
                className="flex items-center gap-1.5 text-xs font-mono text-[#6B675C] hover:text-[#0D0D0C] transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Sign In</span>
              </button>

              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#0D0D0C] text-[#C8F031] flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h1 className="text-xl font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
                    Two-Factor Verification
                  </h1>
                  <p className="text-xs text-[#6B675C] mt-1 font-mono leading-relaxed">
                    Account{' '}
                    <span className="font-bold text-[#0D0D0C]">
                      {activeChallenge.emailMasked || 'protected workspace'}
                    </span>{' '}
                    requires your authenticator app code.
                  </p>
                </div>
              </div>

              <form onSubmit={handleVerifyTwoFactor} className="space-y-4">
                <Input
                  label="Authenticator or Backup Code"
                  type="text"
                  autoComplete="one-time-code"
                  autoFocus
                  required
                  placeholder="123456 or XXXX-XXXX"
                  value={twoFactorCode}
                  onChange={(e) => setTwoFactorCode(e.target.value.toUpperCase())}
                  rightElement={<KeyRound className="w-4 h-4 text-[#6B675C]" />}
                />

                {error && (
                  <div className="p-3 rounded-md bg-[#FDE7E2] border border-[#D8341B]/30 flex items-start gap-2.5 text-xs text-[#D8341B]">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <Button
                  type="submit"
                  variant="primary"
                  loading={loading}
                  className="w-full font-mono uppercase tracking-wider text-xs py-3"
                >
                  Verify & Sign In
                </Button>
              </form>
            </div>
          ) : (
            <>
              <div>
                <h1 className="text-2xl font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
                  Sign In
                </h1>
                <p className="text-xs text-[#6B675C] mt-1 font-mono">
                  Enter your credentials to access your dashboard.
                </p>
              </div>

              {/* Social Auth (Google & GitHub) */}
              <SocialAuthButtons
                mode="login"
                onRequiresTwoFactor={(challenge) => {
                  setError(null);
                  setLocalChallenge(challenge);
                  setTwoFactorCode('');
                }}
              />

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

                <TurnstileWidget
                  onTokenChange={setTurnstileToken}
                  resetKey={turnstileResetKey}
                />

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
                {publicConfig.enablePublicSignup ? (
                  <>
                    <span>New to {siteConfig.name}? </span>
                    <Link
                      to="/signup"
                      state={location.state}
                      className="font-semibold text-[#0D0D0C] hover:text-[#1F5A3A] underline underline-offset-2 transition-colors"
                    >
                      Create an account
                    </Link>
                  </>
                ) : (
                  <span>New signups are invitation-only.</span>
                )}
              </div>
            </>
          )}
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
