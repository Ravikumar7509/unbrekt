/**
 * Master Site Configuration (Hybrid Pattern)
 * Reads dynamic environment variables with runtime production domain protection.
 * Automatically enforces unbrekt.com & api.unbrekt.com when served on the live domain.
 */

export interface SiteConfig {
  name: string;
  tagline: string;
  description: string;
  url: string;
  apiUrl: string;
  supportEmail: string;
  company: string;
  adminEmail: string;
  links: {
    github: string;
    docs: string;
    status: string;
  };
  auth: {
    googleClientId: string;
    githubClientId: string;
    enableGoogle: boolean;
    enableGithub: boolean;
    enableSignup: boolean;
  };
}

const hostname = typeof window !== 'undefined' ? window.location.hostname.toLowerCase() : '';
const isProductionDomain =
  hostname === 'unbrekt.com' ||
  hostname === 'www.unbrekt.com' ||
  hostname.endsWith('.unbrekt.com');

function resolveAppUrl(): string {
  if (isProductionDomain) return 'https://unbrekt.com';
  return (import.meta.env.VITE_APP_URL || 'http://localhost:7509').replace(/\/+$/, '');
}

function resolveApiUrl(): string {
  if (isProductionDomain) return 'https://api.unbrekt.com';
  return (import.meta.env.VITE_API_URL || 'http://localhost:4730').replace(/\/+$/, '');
}

export const siteConfig: SiteConfig = {
  name: import.meta.env.VITE_APP_NAME || 'Unbrekt',
  tagline: import.meta.env.VITE_APP_TAGLINE || 'Catch breaking changes before your AI agents do.',
  description:
    import.meta.env.VITE_APP_DESCRIPTION ||
    'Real-time schema drift sentinel and contract intelligence for MCP servers and AI tool stacks. Detect breaking API changes before production breaks.',
  url: resolveAppUrl(),
  apiUrl: resolveApiUrl(),
  supportEmail: import.meta.env.VITE_SUPPORT_EMAIL || 'satyaravi612@gmail.com',
  company: import.meta.env.VITE_LEGAL_ENTITY_NAME || 'Unbrekt Technologies',
  adminEmail: import.meta.env.VITE_ADMIN_EMAIL || 'satyaravi612@gmail.com',
  links: {
    github: import.meta.env.VITE_GITHUB_REPO_URL || 'https://github.com/SATYAMAHI321/unbrekt',
    docs: import.meta.env.VITE_DOCS_URL || 'https://github.com/SATYAMAHI321/unbrekt#readme',
    status: 'All systems operational'
  },
  auth: {
    googleClientId:
      import.meta.env.VITE_GOOGLE_CLIENT_ID ||
      '708100394373-4jtgg9kcvqagidssti7itrl594bo1f70.apps.googleusercontent.com',
    githubClientId: import.meta.env.VITE_GITHUB_CLIENT_ID || 'Ov23liuAzRxUXB9LvxfY',
    enableGoogle: import.meta.env.VITE_ENABLE_GOOGLE_AUTH !== 'false',
    enableGithub: import.meta.env.VITE_ENABLE_GITHUB_AUTH !== 'false',
    enableSignup: import.meta.env.VITE_ENABLE_PUBLIC_SIGNUP !== 'false'
  }
};
