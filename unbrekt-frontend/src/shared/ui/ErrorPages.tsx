import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  AlertTriangle,
  ShieldAlert,
  ServerCrash,
  Wrench,
  ArrowLeft,
  RefreshCw,
  Home,
  Terminal,
  Lock
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { siteConfig } from '../../config/site';

interface ErrorPageProps {
  code?: '404' | '403' | '500' | '503' | '429';
  title?: string;
  subtitle?: string;
  detail?: string;
  onRetry?: () => void;
}

/** Shared Neo-Brutalist Error Screen layout matching Unbrekt's Cream, Ink Black & Neon Lime aesthetic. */
export function ErrorScreenLayout({
  code = '404',
  title,
  subtitle,
  detail,
  onRetry
}: ErrorPageProps) {
  const location = useLocation();

  const metaByCode = {
    '404': {
      badge: '404 // ROUTE_SCHEMA_NOT_FOUND',
      badgeColor: 'bg-[#C8F031] text-[#0D0D0C]',
      icon: Terminal,
      defaultTitle: 'Contract Route Missing.',
      defaultSubtitle:
        'The endpoint or page you requested has drifted from the routing baseline or does not exist.',
      expectedLine: 'expected: valid_application_route ("/app", "/pricing", "/login")',
      receivedLine: `received: "${location.pathname}" (HTTP_404_NOT_FOUND)`
    },
    '403': {
      badge: '403 // CLEARANCE_DENIED',
      badgeColor: 'bg-[#D8341B] text-white',
      icon: ShieldAlert,
      defaultTitle: 'Access Restricted.',
      defaultSubtitle:
        'You do not have sufficient security clearance or Super-Administrator privileges to access this resource.',
      expectedLine: 'required_role: "admin" | verified_workspace_owner',
      receivedLine: `access_check: DENIED on "${location.pathname}" (HTTP_403_FORBIDDEN)`
    },
    '500': {
      badge: '500 // UPSTREAM_RUNTIME_FAULT',
      badgeColor: 'bg-[#D8341B] text-white',
      icon: ServerCrash,
      defaultTitle: 'Unexpected System Fault.',
      defaultSubtitle:
        'Unbrekt Fault Guard intercepted an unhandled runtime exception before it could corrupt your session state.',
      expectedLine: 'status: "operational" (clean_execution_frame)',
      receivedLine: `fault: "${detail || 'RUNTIME_EXCEPTION_INTERCEPTED'}" (HTTP_500_FAULT)`
    },
    '503': {
      badge: '503 // GOVERNANCE_MAINTENANCE',
      badgeColor: 'bg-[#F59E0B] text-[#0D0D0C]',
      icon: Wrench,
      defaultTitle: 'Scheduled System Upgrade.',
      defaultSubtitle:
        'Unbrekt is currently applying security patches and schema surveillance upgrades. We will be back shortly.',
      expectedLine: 'service_state: "online"',
      receivedLine: 'service_state: "maintenance_window_active" (HTTP_503_UNAVAILABLE)'
    },
    '429': {
      badge: '429 // RATE_LIMIT_THROTTLED',
      badgeColor: 'bg-[#F59E0B] text-[#0D0D0C]',
      icon: Lock,
      defaultTitle: 'Too Many Requests.',
      defaultSubtitle:
        'Our DDoS and brute-force sentinel has temporarily throttled requests from your IP address. Please wait a moment.',
      expectedLine: 'request_rate: <= allowed_window_quota',
      receivedLine: 'status: "THROTTLED_BY_SENTINEL" (HTTP_429_RATE_LIMITED)'
    }
  }[code];

  const IconComponent = metaByCode.icon;

  return (
    <div className="min-h-screen bg-[#F3F1EA] text-[#0D0D0C] flex flex-col justify-between selection:bg-[#C8F031] selection:text-[#0D0D0C]">
      {/* Top Bar */}
      <header className="border-b border-[#DCD8CB] bg-[#FDFCF7]/90 backdrop-blur-md px-6 h-16 flex items-center justify-between">
        <Link to="/" className="inline-flex items-center">
          <BrandLogo size="sm" />
        </Link>
        <div className="flex items-center gap-2 font-mono text-xs text-[#6B675C]">
          <span className="w-2 h-2 rounded-full bg-[#D8341B] animate-pulse" />
          <span className="uppercase tracking-wider font-bold">Fault Telemetry Active</span>
        </div>
      </header>

      {/* Main Diagnostic Card */}
      <main className="max-w-3xl w-full mx-auto px-4 sm:px-6 py-12 my-auto">
        <div className="rounded-2xl border-2 border-[#0D0D0C] bg-white shadow-[6px_6px_0px_#0D0D0C] overflow-hidden">
          {/* Terminal Window Header */}
          <div className="bg-[#0D0D0C] text-[#F3F1EA] px-4 sm:px-6 py-3 flex items-center justify-between border-b border-[#0D0D0C]">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#D8341B]" />
              <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B]" />
              <span className="w-2.5 h-2.5 rounded-full bg-[#C8F031]" />
              <span className="ml-2 font-mono text-[11px] uppercase tracking-widest text-[#A8A59A]">
                unbrekt-sentinel // http_{code}_diagnostic
              </span>
            </div>
            <span
              className={`font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded ${metaByCode.badgeColor}`}
            >
              HTTP {code}
            </span>
          </div>

          {/* Card Content */}
          <div className="p-6 sm:p-10 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md border border-[#DCD8CB] bg-[#F3F1EA] font-mono text-xs font-bold uppercase tracking-wider text-[#0D0D0C]">
              <IconComponent className="w-4 h-4 text-[#1F5A3A]" />
              <span>{metaByCode.badge}</span>
            </div>

            <div className="space-y-2">
              <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight font-sans text-[#0D0D0C]">
                {title || metaByCode.defaultTitle}
              </h1>
              <p className="text-sm sm:text-base text-[#6B675C] leading-relaxed max-w-xl">
                {subtitle || metaByCode.defaultSubtitle}
              </p>
            </div>

            {/* Schema Diff Diagnostic Box */}
            <div className="rounded-xl bg-[#0D0D0C] text-[#F3F1EA] p-4 sm:p-5 font-mono text-xs space-y-1.5 overflow-x-auto border border-[#2A2A27]">
              <div className="text-[#8E8A7E] pb-1 border-b border-[#262623] mb-2 flex items-center justify-between">
                <span>diff --git a/contract/request b/contract/response</span>
                <span>ts={new Date().toISOString().slice(0, 19)}Z</span>
              </div>
              <div className="text-[#4ADE80] flex items-start gap-2">
                <span className="select-none shrink-0">-</span>
                <span className="break-all">{metaByCode.expectedLine}</span>
              </div>
              <div className="text-[#F87171] flex items-start gap-2">
                <span className="select-none shrink-0">+</span>
                <span className="break-all">{detail || metaByCode.receivedLine}</span>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="pt-2 flex flex-wrap items-center gap-3">
              {onRetry ? (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] border border-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Retry Request</span>
                </button>
              ) : (
                <Link
                  to="/app"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] border border-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Go to Dashboard</span>
                </Link>
              )}

              <Link
                to="/"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-white hover:bg-[#F3F1EA] text-[#0D0D0C] border border-[#DCD8CB] font-mono text-xs font-bold uppercase tracking-wider transition-colors"
              >
                <Home className="w-4 h-4" />
                <span>Return Home</span>
              </Link>

              <a
                href={`mailto:${siteConfig.supportEmail}?subject=${encodeURIComponent(`[Unbrekt HTTP ${code}] Diagnostic Report`)}`}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-mono text-[#6B675C] hover:text-[#0D0D0C] underline underline-offset-4 ml-auto"
              >
                <span>Report Issue →</span>
              </a>
            </div>
          </div>
        </div>
      </main>

      {/* Bottom Footer Bar */}
      <footer className="border-t border-[#DCD8CB] py-4 px-6 text-center font-mono text-xs text-[#6B675C]">
        {siteConfig.name} Contract Intelligence Sentinel · {siteConfig.url}
      </footer>
    </div>
  );
}

export function NotFoundPage() {
  return <ErrorScreenLayout code="404" />;
}

export function ForbiddenPage() {
  return <ErrorScreenLayout code="403" />;
}

export function ServerErrorPage({ detail }: { detail?: string }) {
  return (
    <ErrorScreenLayout
      code="500"
      detail={detail}
      onRetry={() => window.location.reload()}
    />
  );
}

export function MaintenancePage({ message }: { message?: string }) {
  return (
    <ErrorScreenLayout
      code="503"
      subtitle={message}
      onRetry={() => window.location.reload()}
    />
  );
}

export function RateLimitPage() {
  return (
    <ErrorScreenLayout
      code="429"
      onRetry={() => window.location.reload()}
    />
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/** Global React Error Boundary that catches unhandled UI crashes and renders the 500 Fault Screen. */
export class GlobalErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unhandled React rendering fault'
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error('[Unbrekt Fault Guard]', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F3F1EA] text-[#0D0D0C] flex items-center justify-center p-6">
          <div className="max-w-2xl w-full rounded-2xl border-2 border-[#0D0D0C] bg-white shadow-[6px_6px_0px_#0D0D0C] overflow-hidden">
            <div className="bg-[#0D0D0C] text-[#F3F1EA] px-6 py-3 flex items-center justify-between">
              <span className="font-mono text-xs uppercase tracking-widest text-[#C8F031]">
                unbrekt // fault_guard_boundary
              </span>
              <span className="bg-[#D8341B] text-white font-mono text-[10px] font-bold px-2 py-0.5 rounded">
                HTTP 500
              </span>
            </div>
            <div className="p-8 space-y-5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded bg-[#F3F1EA] border border-[#DCD8CB] font-mono text-xs font-bold uppercase text-[#D8341B]">
                <AlertTriangle className="w-4 h-4" />
                <span>500 // CLIENT_RUNTIME_EXCEPTION</span>
              </div>
              <h1 className="text-3xl font-extrabold font-sans text-[#0D0D0C]">
                Application State Recovered.
              </h1>
              <p className="text-sm text-[#6B675C]">
                An unexpected rendering error was caught by Unbrekt Fault Guard. Your workspace data is safe.
              </p>
              <div className="rounded-xl bg-[#0D0D0C] text-[#F87171] p-4 font-mono text-xs overflow-x-auto">
                + fault_trace: {this.state.errorMessage}
              </div>
              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    this.setState({ hasError: false, errorMessage: '' });
                    window.location.reload();
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] border border-[#0D0D0C] font-mono text-xs font-bold uppercase cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Reload Application</span>
                </button>
                <a
                  href="/"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-white hover:bg-[#F3F1EA] text-[#0D0D0C] border border-[#DCD8CB] font-mono text-xs font-bold uppercase"
                >
                  <Home className="w-4 h-4" />
                  <span>Return Home</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
