import React, { useState, useRef, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { Input } from '../shared/ui/Input';
import { Button } from '../shared/ui/Button';
import { DependencyGraphBg } from '../shared/ui/DependencyGraphBg';
import { AlertCircle, Eye, EyeOff, Mail, ArrowLeft, RotateCw, CheckCircle2 } from 'lucide-react';
import { SocialAuthButtons } from './components/SocialAuthButtons';
import { siteConfig } from '../config/site';
import { BrandLogo } from '../shared/ui/BrandLogo';
import { TurnstileWidget } from '../shared/ui/TurnstileWidget';
import { usePublicConfig } from '../shared/hooks/usePublicConfig';
import { peekPostLoginRedirect } from './redirectTarget';

/** Multi-step signup page with 6-digit email OTP verification. */
export default function SignupPage() {
  const [step, setStep] = useState<'form' | 'otp'>('form');

  // Form State
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  // OTP State
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [resendCooldown, setResendCooldown] = useState(60);
  const [resendTurnstileToken, setResendTurnstileToken] = useState<string | null>(null);
  const [resendTurnstileResetKey, setResendTurnstileResetKey] = useState(0);

  // Status State
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const { sendSignupOtp, verifySignupOtp } = useAuth();
  const { publicConfig, loadingPublicConfig } = usePublicConfig();
  const navigate = useNavigate();
  const location = useLocation();
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const turnstileRequired =
    publicConfig.turnstileEnabled &&
    Boolean(publicConfig.turnstileSiteKey || siteConfig.auth.turnstileSiteKey);

  // Cooldown countdown timer for resend
  useEffect(() => {
    if (step !== 'otp' || resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [step, resendCooldown]);

  // Handle Form Submit: Validate and Dispatch OTP
  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!name.trim()) {
      setError('Please provide your full name.');
      return;
    }

    if (!email.trim() || !password) {
      setError('Please provide email and password.');
      return;
    }

    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match. Please verify your confirm password.');
      return;
    }

    if (!agreeTerms) {
      setError('You must accept the Terms of Service to create an account.');
      return;
    }

    if (turnstileRequired && !turnstileToken) {
      setError('Please complete the Cloudflare security check before continuing.');
      return;
    }

    try {
      setLoading(true);
      await sendSignupOtp(name.trim(), email.trim(), password, turnstileToken || undefined);
      setStep('otp');
      setResendCooldown(60);
      setResendTurnstileToken(null);
      setSuccessMsg('Verification code sent to your email.');
      setTimeout(() => inputRefs.current[0]?.focus(), 100);
    } catch (err: any) {
      setError(err.message || 'Failed to send verification code. Please try again.');
      if (turnstileRequired) {
        setTurnstileToken(null);
        setTurnstileResetKey((k) => k + 1);
      }
    } finally {
      setLoading(false);
    }
  };

  // Handle individual OTP digit change
  const handleDigitChange = (index: number, val: string) => {
    const clean = val.replace(/\D/g, ''); // only digits
    if (!clean) {
      const next = [...otpDigits];
      next[index] = '';
      setOtpDigits(next);
      return;
    }

    // Single digit entry
    const char = clean.slice(-1);
    const next = [...otpDigits];
    next[index] = char;
    setOtpDigits(next);

    // Auto-focus next input
    if (index < 5 && char) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  // Handle Backspace navigation
  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  // Handle Paste
  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pasteData = e.clipboardData.getData('text').trim().replace(/\D/g, '');
    if (!pasteData) return;

    const next = [...otpDigits];
    for (let i = 0; i < 6; i++) {
      if (i < pasteData.length) {
        next[i] = pasteData[i];
      }
    }
    setOtpDigits(next);
    const focusIndex = Math.min(pasteData.length, 5);
    inputRefs.current[focusIndex]?.focus();
  };

  // Handle OTP Verification
  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const fullOtp = otpDigits.join('');
    if (fullOtp.length !== 6) {
      setError('Please enter all 6 digits of the verification code.');
      return;
    }

    try {
      setLoading(true);
      await verifySignupOtp(email.trim(), fullOtp);
      navigate(peekPostLoginRedirect(location.state, '/app'), { replace: true });
    } catch (err: any) {
      setError(err.message || 'Verification failed. Please check your code.');
    } finally {
      setLoading(false);
    }
  };

  // Handle Resend OTP
  const handleResend = async () => {
    if (resendCooldown > 0 || loading) return;
    setError(null);
    setSuccessMsg(null);

    if (turnstileRequired && !resendTurnstileToken) {
      setError('Please complete the Cloudflare security check below before resending.');
      return;
    }

    try {
      setLoading(true);
      await sendSignupOtp(name.trim(), email.trim(), password, resendTurnstileToken || undefined);
      setResendCooldown(60);
      setResendTurnstileToken(null);
      setResendTurnstileResetKey((k) => k + 1);
      setSuccessMsg('A new verification code has been dispatched.');
    } catch (err: any) {
      setError(err.message || 'Failed to resend verification code.');
      if (turnstileRequired) {
        setResendTurnstileToken(null);
        setResendTurnstileResetKey((k) => k + 1);
      }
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
        <div className="text-center mb-6 pointer-events-auto">
          <Link to="/" className="inline-flex mb-3 group">
            <BrandLogo size="lg" />
          </Link>
          <p className="text-sm font-mono text-[#6B675C]">
            {publicConfig.appTagline || siteConfig.tagline}
          </p>
        </div>

        {/* Main Card */}
        <div className="w-full max-w-md bg-white border border-[#DCD8CB] rounded-2xl p-6 sm:p-8 shadow-sm pointer-events-auto space-y-5">
          {!loadingPublicConfig && !publicConfig.enablePublicSignup ? (
            <div className="text-center space-y-4 py-2">
              <h1 className="text-xl font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
                Signups Currently Paused
              </h1>
              <p className="text-xs font-mono text-[#6B675C] leading-relaxed">
                New workspace registrations are currently invitation-only. Existing members can sign in normally, or contact{' '}
                <a
                  href={`mailto:${publicConfig.supportEmail || siteConfig.supportEmail}`}
                  className="text-[#1F5A3A] underline font-semibold"
                >
                  {publicConfig.supportEmail || siteConfig.supportEmail}
                </a>{' '}
                for early access.
              </p>
              <Link
                to="/login"
                state={location.state}
                className="inline-flex items-center justify-center w-full py-2.5 rounded-lg bg-[#0D0D0C] text-[#F3F1EA] font-mono text-xs uppercase tracking-wider font-bold hover:bg-[#262522] transition-colors"
              >
                Go to Sign In
              </Link>
            </div>
          ) : step === 'form' ? (
            <>
              <div>
                <h1 className="text-2xl font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
                  Create Account
                </h1>
                <p className="text-xs text-[#6B675C] mt-1 font-mono">
                  Get instant early access to schema drift detection.
                </p>
              </div>

              {/* Social Auth (Google & GitHub) */}
              <SocialAuthButtons mode="signup" />

              <form onSubmit={handleFormSubmit} className="space-y-4">
                <Input
                  label="Full Name"
                  type="text"
                  required
                  placeholder="e.g. Alex Johnson"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />

                <Input
                  label="Work Email"
                  type="email"
                  required
                  placeholder="you@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />

                <Input
                  label="Password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="At least 8 characters"
                  hint="Use 8 or more characters"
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
                  label="Confirm Password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  placeholder="Re-type your password"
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

                {/* Terms of Service Checkbox */}
                <div className="flex items-start gap-2.5 pt-1">
                  <input
                    id="agreeTerms"
                    type="checkbox"
                    checked={agreeTerms}
                    onChange={(e) => setAgreeTerms(e.target.checked)}
                    className="mt-0.5 rounded border-[#DCD8CB] text-[#0D0D0C] focus:ring-[#1F5A3A] cursor-pointer"
                  />
                  <div className="text-xs text-[#6B675C] leading-snug select-none">
                    <label htmlFor="agreeTerms" className="cursor-pointer">
                      I agree to the{' '}
                    </label>
                    <Link
                      to="/terms"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline underline-offset-2 font-semibold text-[#0D0D0C] hover:text-[#1F5A3A]"
                    >
                      Terms of Service
                    </Link>
                    <label htmlFor="agreeTerms" className="cursor-pointer">
                      {' '}
                      and{' '}
                    </label>
                    <Link
                      to="/privacy"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline underline-offset-2 font-semibold text-[#0D0D0C] hover:text-[#1F5A3A]"
                    >
                      Privacy Policy
                    </Link>
                    .
                  </div>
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
                  Continue & Verify Email
                </Button>
              </form>

              <div className="mt-6 pt-5 border-t border-[#DCD8CB] text-center text-xs text-[#6B675C]">
                <span>Already have an account? </span>
                <Link
                  to="/login"
                  state={location.state}
                  className="font-semibold text-[#0D0D0C] hover:text-[#1F5A3A] underline underline-offset-2 transition-colors"
                >
                  Sign in
                </Link>
              </div>
            </>
          ) : (
            /* STEP 2: OTP VERIFICATION SCREEN */
            <div className="space-y-5 animate-in fade-in duration-200">
              <button
                type="button"
                onClick={() => {
                  setStep('form');
                  setError(null);
                  setSuccessMsg(null);
                  if (turnstileRequired) {
                    setTurnstileToken(null);
                    setTurnstileResetKey((k) => k + 1);
                  }
                }}
                className="flex items-center gap-1.5 text-xs font-mono text-[#6B675C] hover:text-[#0D0D0C] transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to edit details</span>
              </button>

              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#C8F031] text-[#0D0D0C] flex items-center justify-center shrink-0">
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-xl font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
                    Verify Your Email
                  </h2>
                  <p className="text-xs text-[#6B675C] font-mono mt-0.5">
                    We sent a 6-digit code to <span className="font-bold text-[#0D0D0C]">{email}</span>
                  </p>
                </div>
              </div>

              {/* Success Notification */}
              {successMsg && (
                <div className="p-3 rounded-md bg-[#EDF7ED] border border-[#1F5A3A]/30 flex items-center gap-2 text-xs text-[#1F5A3A] animate-in fade-in duration-150">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              {/* 6-Digit OTP Input Boxes */}
              <form onSubmit={handleVerifyOtp} className="space-y-5">
                <div className="flex justify-between gap-2 on-paste" onPaste={handlePaste}>
                  {otpDigits.map((digit, idx) => (
                    <input
                      key={idx}
                      ref={(el) => { inputRefs.current[idx] = el; }}
                      type="text"
                      inputMode="numeric"
                      maxLength={1}
                      value={digit}
                      onChange={(e) => handleDigitChange(idx, e.target.value)}
                      onKeyDown={(e) => handleKeyDown(idx, e)}
                      className={`w-12 h-13 text-center text-xl font-mono font-bold rounded-xl border transition-all focus:outline-none ${
                        digit
                          ? 'border-[#0D0D0C] bg-white text-[#0D0D0C] shadow-2xs'
                          : 'border-[#DCD8CB] bg-[#F3F1EA]/60 focus:border-[#0D0D0C] focus:bg-white text-[#0D0D0C]'
                      }`}
                    />
                  ))}
                </div>

                {/* Error Box */}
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
                  className="w-full font-mono uppercase tracking-wider text-xs py-3"
                >
                  Verify & Launch Console
                </Button>

                {/* Resend Code Section */}
                <div className="text-center pt-2 space-y-3">
                  {resendCooldown > 0 ? (
                    <span className="text-xs font-mono text-[#6B675C]">
                      Resend code in <strong className="text-[#0D0D0C]">{resendCooldown}s</strong>
                    </span>
                  ) : (
                    <>
                      {turnstileRequired && (
                        <TurnstileWidget
                          onTokenChange={setResendTurnstileToken}
                          resetKey={resendTurnstileResetKey}
                        />
                      )}
                      <button
                        type="button"
                        onClick={handleResend}
                        disabled={loading}
                        className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-[#0D0D0C] hover:text-[#1F5A3A] underline transition-colors cursor-pointer"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                        <span>Resend Verification Code</span>
                      </button>
                    </>
                  )}
                </div>
              </form>
            </div>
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
