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
  business: {
    phone: string;
    address: string;
    jurisdiction: string;
  };
  links: {
    docs: string;
  };
  auth: {
    googleClientId: string;
    githubClientId: string;
    turnstileSiteKey: string;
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
    'Automated schema drift sentinel and contract intelligence for MCP servers and AI tool stacks. Detect breaking API changes before production breaks.',
  url: resolveAppUrl(),
  apiUrl: resolveApiUrl(),
  supportEmail: import.meta.env.VITE_SUPPORT_EMAIL || 'support@unbrekt.com',
  company: import.meta.env.VITE_LEGAL_ENTITY_NAME || 'Unbrekt',
  business: {
    phone: (import.meta.env.VITE_BUSINESS_PHONE || '').trim(),
    address: (import.meta.env.VITE_BUSINESS_ADDRESS || '').trim(),
    jurisdiction: (import.meta.env.VITE_BUSINESS_JURISDICTION || 'India').trim()
  },
  links: {
    docs: import.meta.env.VITE_DOCS_URL || '/docs'
  },
  auth: {
    googleClientId:
      import.meta.env.VITE_GOOGLE_CLIENT_ID ||
      '708100394373-4jtgg9kcvqagidssti7itrl594bo1f70.apps.googleusercontent.com',
    githubClientId: import.meta.env.VITE_GITHUB_CLIENT_ID || 'Ov23liuAzRxUXB9LvxfY',
    turnstileSiteKey: import.meta.env.VITE_TURNSTILE_SITE_KEY || '',
    enableGoogle: import.meta.env.VITE_ENABLE_GOOGLE_AUTH !== 'false',
    enableGithub: import.meta.env.VITE_ENABLE_GITHUB_AUTH !== 'false',
    enableSignup: import.meta.env.VITE_ENABLE_PUBLIC_SIGNUP !== 'false'
  }
};
