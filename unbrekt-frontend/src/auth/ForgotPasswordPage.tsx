import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Input } from '../shared/ui/Input';
import { Button } from '../shared/ui/Button';
import { DependencyGraphBg } from '../shared/ui/DependencyGraphBg';
import { api } from '../shared/lib/api';
import { AlertCircle, ArrowLeft, Mail } from 'lucide-react';
import { BrandLogo } from '../shared/ui/BrandLogo';
import { TurnstileWidget } from '../shared/ui/TurnstileWidget';
import { usePublicConfig } from '../shared/hooks/usePublicConfig';
import { siteConfig } from '../config/site';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const { publicConfig } = usePublicConfig();
  const turnstileRequired =
    publicConfig.turnstileEnabled &&
    Boolean(publicConfig.turnstileSiteKey || siteConfig.auth.turnstileSiteKey);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email) {
      setError('Please provide your registered email address.');
      return;
    }

    if (turnstileRequired && !turnstileToken) {
      setError('Please complete the Cloudflare security check before requesting a reset link.');
      return;
    }

    try {
      setLoading(true);
      setError(null);
      await api('/auth/forgot-password', {
        method: 'POST',
        body: {
          email: email.trim().toLowerCase(),
          ...(turnstileToken ? { turnstileToken } : {})
        }
      });
      setSubmitted(true);
    } catch (err: any) {
      setError(err.message || 'Failed to send password reset link.');
      if (turnstileRequired) {
        setTurnstileToken(null);
        setTurnstileResetKey((k) => k + 1);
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
        <div className="text-center mb-8 pointer-events-auto">
          <Link to="/" className="inline-flex mb-3 group">
            <BrandLogo size="lg" />
          </Link>
          <p className="text-sm font-mono text-[#6B675C]">
            {publicConfig.appTagline || 'AI Agent Dependency & Change Intelligence'}
          </p>
        </div>

        {/* Main Card */}
        <div className="w-full max-w-md bg-white border border-[#DCD8CB] rounded-xl p-6 sm:p-8 shadow-sm pointer-events-auto">
          {!submitted ? (
            <>
              <div className="mb-6">
                <h1 className="text-2xl font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
                  Reset Password
                </h1>
                <p className="text-xs text-[#6B675C] mt-1 font-mono">
                  Enter your email address to receive a secure password reset link.
                </p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <Input
                  label="Registered Email"
                  type="email"
                  required
                  placeholder="you@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />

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
                  Send Reset Link
                </Button>
              </form>

              <div className="mt-6 pt-5 border-t border-[#DCD8CB] text-center">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-[#0D0D0C] hover:text-[#1F5A3A] transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Sign In</span>
                </Link>
              </div>
            </>
          ) : (
            <div className="text-center space-y-4 py-2">
              <div className="w-12 h-12 bg-[#F3F1EA] text-[#1F5A3A] rounded-full flex items-center justify-center mx-auto border border-[#DCD8CB]">
                <Mail className="w-6 h-6" />
              </div>

              <div>
                <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight">
                  Check Your Inbox
                </h2>
                <p className="text-xs text-[#6B675C] font-mono mt-2 leading-relaxed">
                  A password reset link has been sent to <strong className="text-[#0D0D0C]">{email}</strong>. The link is valid for 30 minutes.
                </p>
              </div>

              <div className="p-3 bg-[#F3F1EA] rounded-lg border border-[#DCD8CB] text-[11px] font-mono text-[#6B675C] text-left">
                💡 <strong>Tip:</strong> If you don't see the email in your inbox, please check your <em>Spam or Junk</em> folder.
              </div>

              <div className="pt-3 space-y-2">
                <Button
                  variant="outline"
                  onClick={() => setSubmitted(false)}
                  className="w-full text-xs font-mono py-2.5"
                >
                  Try another email
                </Button>

                <Link
                  to="/login"
                  className="block text-center text-xs font-mono font-semibold text-[#0D0D0C] hover:underline pt-1"
                >
                  Back to Sign In
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
