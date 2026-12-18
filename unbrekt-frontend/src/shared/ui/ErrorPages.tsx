import React from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ShieldAlert,
  ServerCrash,
  Wrench,
  Home,
  Compass,
  Lock,
  RotateCcw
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
 * Clean Editorial Error Screen matching Unbrekt's Cream & Stone surface system.
 * Uses calm, user-friendly messaging without internal telemetry or raw status tokens.
 */
export function ErrorScreenLayout({
  code = '404',
  title,
  subtitle
}: ErrorPageProps) {
  const metaByCode = {
    '404': {
      badge: 'Page Not Found',
      pillClass: 'bg-[#E3EFE7] text-[#1F5A3A] border-[#1F5A3A]/20',
      icon: Compass,
      defaultTitle: 'We could not find that page.',
      defaultSubtitle:
        'The page you are looking for does not exist or may have been moved.'
    },
    '403': {
      badge: 'Access Restricted',
      pillClass: 'bg-[#FDE7E2] text-[#D8341B] border-[#D8341B]/20',
      icon: ShieldAlert,
      defaultTitle: 'You do not have access to this page.',
      defaultSubtitle:
        'Check that you are signed in with the right workspace account or ask a project admin for access.'
    },
    '500': {
      badge: 'Unexpected Error',
      pillClass: 'bg-[#FDE7E2] text-[#D8341B] border-[#D8341B]/20',
      icon: ServerCrash,
      defaultTitle: 'Something went wrong on our side.',
      defaultSubtitle:
        'Your projects and data are safe. Please reload the page or head back to your dashboard.'
    },
    '503': {
      badge: 'Maintenance',
      pillClass: 'bg-[#F6EFCF] text-[#8A6D00] border-[#8A6D00]/20',
      icon: Wrench,
      defaultTitle: 'Briefly offline for updates.',
      defaultSubtitle: `${siteConfig.name} is undergoing scheduled maintenance and will be back shortly.`
    },
    '429': {
      badge: 'Rate Limit',
      pillClass: 'bg-[#FBEBDD] text-[#C2570C] border-[#C2570C]/20',
      icon: Lock,
      defaultTitle: 'Too many requests.',
      defaultSubtitle:
        'Please wait a few seconds and try your request again.'
    }
  }[code];

  const IconComponent = metaByCode.icon;

  return (
    <div className="relative min-h-screen bg-[#F3F1EA] text-[#0D0D0C] flex flex-col justify-between selection:bg-[#C8F031] selection:text-[#0D0D0C] overflow-x-clip">
      <DependencyGraphBg variant="auth" className="hidden lg:block opacity-35" />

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

      <main className="relative z-10 max-w-xl w-full mx-auto px-4 sm:px-6 py-12 my-auto">
        <div className="rounded-2xl border border-[#DCD8CB] bg-white shadow-sm p-6 sm:p-10 space-y-6">
          <div
            className={`inline-flex items-center gap-2 px-3 py-1 rounded-full border text-xs font-semibold ${metaByCode.pillClass}`}
          >
            <IconComponent className="w-3.5 h-3.5" />
            <span>{metaByCode.badge}</span>
          </div>

          <div className="space-y-2.5">
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight font-sans text-[#0D0D0C]">
              {title || metaByCode.defaultTitle}
            </h1>
            <p className="text-sm sm:text-base text-[#6B675C] leading-relaxed">
              {subtitle || metaByCode.defaultSubtitle}
            </p>
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-3">
            <Link
              to="/"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] text-xs font-bold uppercase tracking-wider transition-colors"
            >
              <Home className="w-4 h-4" />
              <span>Return Home</span>
            </Link>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-[#0D0D0C] text-xs font-semibold transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reload Page</span>
            </button>
          </div>
        </div>
      </main>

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
  errorMessage?: string;
}

/** Global React Error Boundary that catches unhandled UI crashes and lets users recover cleanly. */
export class GlobalErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: undefined };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message ? error.message.slice(0, 180) : undefined
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error(`[${siteConfig.name}]`, error, errorInfo);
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
            <div className="rounded-2xl border border-[#DCD8CB] bg-white shadow-sm p-6 sm:p-10 space-y-6">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border bg-[#FDE7E2] text-[#D8341B] border-[#D8341B]/20 text-xs font-semibold">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Something Went Wrong</span>
              </div>

              <div className="space-y-2.5">
                <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight font-sans text-[#0D0D0C]">
                  This screen ran into an unexpected error.
                </h1>
                <p className="text-sm sm:text-base text-[#6B675C] leading-relaxed">
                  {this.state.errorMessage ||
                    'Your workspace data is safe. Reload the page or return to the dashboard.'}
                </p>
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-3">
                <a
                  href="/"
                  onClick={() => this.setState({ hasError: false, errorMessage: undefined })}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] text-xs font-bold uppercase tracking-wider transition-colors"
                >
                  <Home className="w-4 h-4" />
                  <span>Return Home</span>
                </a>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-[#0D0D0C] text-xs font-semibold transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reload Page</span>
                </button>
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
