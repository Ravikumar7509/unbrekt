import React from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ShieldAlert,
  ServerCrash,
  Wrench,
  Home,
  Compass,
  Lock
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { DependencyGraphBg } from './DependencyGraphBg';
import { siteConfig } from '../../config/site';

interface ErrorPageProps {
  code?: '404' | '403' | '500' | '503' | '429';
  title?: string;
  subtitle?: string;
}

/**
 * Shared Editorial Error Screen matching Unbrekt's Cream & Stone surface system.
 * Uses security-safe, non-leaky copy (no internal roles, routes, emails, or stack traces).
 */
export function ErrorScreenLayout({
  code = '404',
  title,
  subtitle
}: ErrorPageProps) {
  const metaByCode = {
    '404': {
      badge: 'HTTP 404 · NOT FOUND',
      pillClass: 'bg-[#E3EFE7] text-[#1F5A3A] border-[#1F5A3A]/20',
      icon: Compass,
      defaultTitle: 'Page Not Found.',
      defaultSubtitle:
        'The page you are looking for does not exist or may have been moved.',
      statusSummary: 'status: HTTP_404_NOT_FOUND',
      actionHint: 'action: route_unresolved'
    },
    '403': {
      badge: 'HTTP 403 · ACCESS DENIED',
      pillClass: 'bg-[#FDE7E2] text-[#D8341B] border-[#D8341B]/20',
      icon: ShieldAlert,
      defaultTitle: 'Access Restricted.',
      defaultSubtitle:
        'You do not have permission to access this resource. Please verify you are signed in to the right account.',
      statusSummary: 'status: HTTP_403_FORBIDDEN',
      actionHint: 'action: request_blocked'
    },
    '500': {
      badge: 'HTTP 500 · SERVER ERROR',
      pillClass: 'bg-[#FDE7E2] text-[#D8341B] border-[#D8341B]/20',
      icon: ServerCrash,
      defaultTitle: 'Something Went Wrong.',
      defaultSubtitle:
        'An unexpected error occurred on our end. Your workspace data remains safe—please reload the page or return home.',
      statusSummary: 'status: HTTP_500_INTERNAL_ERROR',
      actionHint: 'action: safe_recovery_mode'
    },
    '503': {
      badge: 'HTTP 503 · MAINTENANCE',
      pillClass: 'bg-[#F6EFCF] text-[#8A6D00] border-[#8A6D00]/20',
      icon: Wrench,
      defaultTitle: 'Scheduled Maintenance.',
      defaultSubtitle: `${siteConfig.name} is currently undergoing brief system updates and will be back online shortly.`,
      statusSummary: 'status: HTTP_503_UNAVAILABLE',
      actionHint: 'action: maintenance_active'
    },
    '429': {
      badge: 'HTTP 429 · RATE LIMITED',
      pillClass: 'bg-[#FBEBDD] text-[#C2570C] border-[#C2570C]/20',
      icon: Lock,
      defaultTitle: 'Too Many Requests.',
      defaultSubtitle:
        'You have made too many requests in a short period. Please wait a moment and try again.',
      statusSummary: 'status: HTTP_429_TOO_MANY_REQUESTS',
      actionHint: 'action: retry_shortly'
    }
  }[code];

  const IconComponent = metaByCode.icon;

  return (
    <div className="relative min-h-screen bg-[#F3F1EA] text-[#0D0D0C] flex flex-col justify-between selection:bg-[#C8F031] selection:text-[#0D0D0C] overflow-x-clip">
      {/* Subtle Background Dependency Graph matching Hero & Auth screens */}
      <DependencyGraphBg variant="auth" className="hidden lg:block opacity-35" />

      {/* Top Sticky Bar matching NavBar */}
      <header className="relative z-10 border-b border-[#DCD8CB] bg-[#F3F1EA]/85 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-[62px] flex items-center justify-between gap-3">
          <Link to="/" className="inline-flex items-center shrink-0">
            <BrandLogo size="md" />
          </Link>
          <span className="font-mono text-xs text-[#6B675C] truncate">
            {siteConfig.url.replace(/^https?:\/\//, '')}
          </span>
        </div>
      </header>

      {/* Main Editorial Card matching LoginPage & Legal Cards */}
      <main className="relative z-10 max-w-xl w-full mx-auto px-4 sm:px-6 py-12 my-auto">
        <div className="rounded-xl border border-[#DCD8CB] bg-white shadow-sm p-6 sm:p-10 space-y-6">
          {/* Status Pill */}
          <div
            className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-md border font-mono text-[11px] font-bold uppercase tracking-wider ${metaByCode.pillClass}`}
          >
            <IconComponent className="w-3.5 h-3.5" />
            <span>{metaByCode.badge}</span>
          </div>

          {/* Headline & Safe Subtitle */}
          <div className="space-y-2.5">
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight font-sans text-[#0D0D0C]">
              {title || metaByCode.defaultTitle}
            </h1>
            <p className="text-sm sm:text-base text-[#6B675C] leading-relaxed">
              {subtitle || metaByCode.defaultSubtitle}
            </p>
          </div>

          {/* Clean Cream Status Strip (Security-safe, no stack trace / role / route leaks) */}
          <div className="rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] px-4 py-3 flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-[#6B675C]">
            <span>{metaByCode.statusSummary}</span>
            <span className="font-semibold text-[#0D0D0C]">{metaByCode.actionHint}</span>
          </div>

          {/* Primary Return Home Action (automatically routes logged-in users to /app & guests to /) */}
          <div className="pt-1">
            <Link
              to="/"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider transition-colors"
            >
              <Home className="w-4 h-4" />
              <span>Return Home</span>
            </Link>
          </div>
        </div>
      </main>

      {/* Bottom Footer Bar */}
      <footer className="relative z-10 border-t border-[#DCD8CB] bg-[#F3F1EA] py-4 px-6 text-center font-mono text-xs text-[#6B675C]">
        {siteConfig.company} · {siteConfig.url.replace(/^https?:\/\//, '')}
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

export function ServerErrorPage() {
  return <ErrorScreenLayout code="500" />;
}

export function MaintenancePage({ message }: { message?: string }) {
  return <ErrorScreenLayout code="503" subtitle={message} />;
}

export function RateLimitPage() {
  return <ErrorScreenLayout code="429" />;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/** Global React Error Boundary that catches unhandled UI crashes and renders a safe 500 screen. */
export class GlobalErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error(`[${siteConfig.name} Fault Guard]`, error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="relative min-h-screen bg-[#F3F1EA] text-[#0D0D0C] flex flex-col justify-between selection:bg-[#C8F031] selection:text-[#0D0D0C] overflow-x-clip">
          <DependencyGraphBg variant="auth" className="hidden lg:block opacity-35" />

          <header className="relative z-10 border-b border-[#DCD8CB] bg-[#F3F1EA]/85 backdrop-blur-md">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 h-[62px] flex items-center justify-between gap-3">
              <a href="/" className="inline-flex items-center shrink-0">
                <BrandLogo size="md" />
              </a>
              <span className="font-mono text-xs text-[#6B675C] truncate">
                {siteConfig.url.replace(/^https?:\/\//, '')}
              </span>
            </div>
          </header>

          <main className="relative z-10 max-w-xl w-full mx-auto px-4 sm:px-6 py-12 my-auto">
            <div className="rounded-xl border border-[#DCD8CB] bg-white shadow-sm p-6 sm:p-10 space-y-6">
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md border bg-[#FDE7E2] text-[#D8341B] border-[#D8341B]/20 font-mono text-[11px] font-bold uppercase tracking-wider">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>HTTP 500 · SERVER ERROR</span>
              </div>

              <div className="space-y-2.5">
                <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight font-sans text-[#0D0D0C]">
                  Something Went Wrong.
                </h1>
                <p className="text-sm sm:text-base text-[#6B675C] leading-relaxed">
                  An unexpected error occurred on our end. Your workspace data remains safe—please reload the page or return home.
                </p>
              </div>

              <div className="rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] px-4 py-3 flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-[#6B675C]">
                <span>status: HTTP_500_INTERNAL_ERROR</span>
                <span className="font-semibold text-[#0D0D0C]">action: safe_recovery_mode</span>
              </div>

              <div className="pt-1">
                <a
                  href="/"
                  onClick={() => this.setState({ hasError: false })}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider transition-colors"
                >
                  <Home className="w-4 h-4" />
                  <span>Return Home</span>
                </a>
              </div>
            </div>
          </main>

          <footer className="relative z-10 border-t border-[#DCD8CB] bg-[#F3F1EA] py-4 px-6 text-center font-mono text-xs text-[#6B675C]">
            {siteConfig.company} · {siteConfig.url.replace(/^https?:\/\//, '')}
          </footer>
        </div>
      );
    }

    return this.props.children;
  }
}
