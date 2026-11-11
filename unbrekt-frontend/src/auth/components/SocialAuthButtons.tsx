import { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { siteConfig } from '../../config/site';
import { usePublicConfig } from '../../shared/hooks/usePublicConfig';
import { AlertCircle } from 'lucide-react';
import { peekPostLoginRedirect, savePostLoginRedirect } from '../redirectTarget';

interface SocialAuthButtonsProps {
  mode: 'login' | 'signup';
  onRequiresTwoFactor?: (challenge: { challengeToken: string; emailMasked: string }) => void;
}

declare global {
  interface Window {
    google?: any;
  }
}

const API_BASE = siteConfig.apiUrl;

export function SocialAuthButtons({ mode: _mode, onRequiresTwoFactor }: SocialAuthButtonsProps) {
  const { loginWithGoogle, oauthError: contextOAuthError, clearOAuthError } = useAuth();
  const { publicConfig } = usePublicConfig();
  const navigate = useNavigate();
  const location = useLocation();
  const [loadingProvider, setLoadingProvider] = useState<'google' | 'github' | null>(null);
  const [oauthError, setOauthError] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('oauth_error');
  });

  const displayedOAuthError = oauthError || contextOAuthError;

  const googleClientId = (publicConfig.googleClientId || siteConfig.auth.googleClientId || '').trim();
  const showGoogle = publicConfig.enableGoogleAuth && Boolean(googleClientId);
  const showGithub = publicConfig.enableGithubAuth;

  // Load Google Identity Services SDK for popup OAuth2 code flow and strip transient URL error param
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has('oauth_error')) {
      params.delete('oauth_error');
      const cleanSearch = params.toString();
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}`
      );
    }

    if (!showGoogle || !googleClientId || document.getElementById('google-gsi-script')) return;
    const script = document.createElement('script');
    script.id = 'google-gsi-script';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    document.head.appendChild(script);
  }, [showGoogle, googleClientId]);

  if (!showGoogle && !showGithub) {
    return null;
  }

  const persistRedirectBeforeOAuth = () => {
    const stateFrom = (location.state as { from?: any } | null)?.from;
    if (stateFrom) {
      savePostLoginRedirect(stateFrom);
    }
  };

  const handleGoogleAuth = () => {
    setOauthError(null);
    clearOAuthError();
    persistRedirectBeforeOAuth();
    setLoadingProvider('google');

    // If Google Identity Services SDK is loaded and client ID is present, use OAuth2 Popup Code flow
    // which verifies the code 100% server-side using GOOGLE_CLIENT_SECRET
    if (window.google?.accounts?.oauth2 && googleClientId) {
      try {
        const codeClient = window.google.accounts.oauth2.initCodeClient({
          client_id: googleClientId,
          scope: 'openid email profile',
          ux_mode: 'popup',
          callback: async (response: { code?: string; error?: string }) => {
            if (response.error || !response.code) {
              setLoadingProvider(null);
              if (response.error && response.error !== 'popup_closed_by_user') {
                setOauthError(`Google authentication failed: ${response.error}`);
              }
              return;
            }
            try {
              const result = await loginWithGoogle({ code: response.code, redirectUri: 'postmessage' });
              if (result.status === 'requires_2fa') {
                if (onRequiresTwoFactor) {
                  onRequiresTwoFactor({
                    challengeToken: result.challengeToken,
                    emailMasked: result.emailMasked
                  });
                } else {
                  navigate('/login', { state: location.state });
                }
                return;
              }
              navigate(peekPostLoginRedirect(location.state, '/app'), { replace: true });
            } catch (err: any) {
              setOauthError(err.message || 'Server failed to verify Google login.');
            } finally {
              setLoadingProvider(null);
            }
          },
          error_callback: () => {
            setLoadingProvider(null);
          }
        });
        codeClient.requestCode();
        return;
      } catch {
        // Fall through to full server-side redirect flow
      }
    }

    // Fallback: Full server-side OAuth2 redirect flow
    window.location.href = `${API_BASE}/api/auth/google`;
  };

  const handleGitHubAuth = () => {
    setOauthError(null);
    clearOAuthError();
    persistRedirectBeforeOAuth();
    setLoadingProvider('github');
    // Redirect to backend server-side GitHub OAuth flow (with signed CSRF state)
    window.location.href = `${API_BASE}/api/auth/github`;
  };

  return (
    <div className="space-y-3.5">
      {displayedOAuthError && (
        <div className="p-3 rounded-md bg-[#FDE7E2] border border-[#D8341B]/30 flex items-start gap-2.5 text-xs text-[#D8341B]">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{displayedOAuthError}</span>
        </div>
      )}

      {/* Social Buttons */}
      <div className={`grid grid-cols-1 ${showGoogle && showGithub ? 'sm:grid-cols-2' : ''} gap-2.5`}>
        {/* Google */}
        {showGoogle && (
          <button
            type="button"
            onClick={handleGoogleAuth}
            disabled={!!loadingProvider}
            className="flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-lg border border-[#DCD8CB] bg-white text-xs font-mono font-bold text-[#0D0D0C] hover:bg-[#F3F1EA] hover:border-[#0D0D0C]/40 transition-all cursor-pointer shadow-xs disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {loadingProvider === 'google' ? (
              <div className="w-4 h-4 border-2 border-[#0D0D0C] border-t-transparent rounded-full animate-spin" />
            ) : (
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                />
              </svg>
            )}
            <span>Google</span>
          </button>
        )}

        {/* GitHub */}
        {showGithub && (
          <button
            type="button"
            onClick={handleGitHubAuth}
            disabled={!!loadingProvider}
            className="flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-lg border border-[#DCD8CB] bg-white text-xs font-mono font-bold text-[#0D0D0C] hover:bg-[#F3F1EA] hover:border-[#0D0D0C]/40 transition-all cursor-pointer shadow-xs disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {loadingProvider === 'github' ? (
              <div className="w-4 h-4 border-2 border-[#0D0D0C] border-t-transparent rounded-full animate-spin" />
            ) : (
              <svg className="w-4 h-4 fill-current shrink-0" viewBox="0 0 24 24">
                <path
                  fillRule="evenodd"
                  clipRule="evenodd"
                  d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
                />
              </svg>
            )}
            <span>GitHub</span>
          </button>
        )}
      </div>

      {/* Hairline Divider */}
      <div className="relative flex items-center justify-center">
        <div className="w-full border-t border-[#DCD8CB]" />
        <span className="bg-white px-3 text-[10px] font-mono uppercase tracking-wider text-[#9A978B] absolute">
          Or continue with email
        </span>
      </div>
    </div>
  );
}
