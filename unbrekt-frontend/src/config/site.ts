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

function isLocalUrl(value: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(value);
}

function resolveUrl(
  envValue: string | undefined,
  prodFallback: string,
  devFallback: string
): string {
  const configured = (envValue || '').trim().replace(/\/+$/, '');
  if (configured && (!isProductionDomain || !isLocalUrl(configured))) {
    return configured;
  }
  return isProductionDomain ? prodFallback : configured || devFallback;
}

export const siteConfig: SiteConfig = {
  name: import.meta.env.VITE_APP_NAME || 'Unbrekt',
  tagline: import.meta.env.VITE_APP_TAGLINE || 'Nothing breaks in production.',
  description:
    import.meta.env.VITE_APP_DESCRIPTION ||
    'Automated schema drift sentinel and contract intelligence for MCP servers and AI tool stacks. Detect breaking API changes before production breaks.',
  url: resolveUrl(import.meta.env.VITE_APP_URL, 'https://unbrekt.com', 'http://localhost:7509'),
  apiUrl: resolveUrl(import.meta.env.VITE_API_URL, 'https://api.unbrekt.com', 'http://localhost:4730'),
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
