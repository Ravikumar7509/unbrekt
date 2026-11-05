/**
 * Master Site Configuration (Hybrid Pattern)
 * Reads dynamic environment variables with reliable fallbacks.
 * Changes to branding, links, or emails can be made via .env without modifying code.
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

export const siteConfig: SiteConfig = {
  name: import.meta.env.VITE_APP_NAME || 'DepSense',
  tagline: import.meta.env.VITE_APP_TAGLINE || 'AI Agent & MCP Dependency Drift Sentinel',
  description:
    import.meta.env.VITE_APP_DESCRIPTION ||
    'Real-time dependency and change intelligence for AI agents, MCP servers, and LLM tool stacks.',
  url: import.meta.env.VITE_APP_URL || 'http://localhost:5174',
  apiUrl: import.meta.env.VITE_API_URL || 'http://localhost:4000',
  supportEmail: import.meta.env.VITE_SUPPORT_EMAIL || 'satyaravi612@gmail.com',
  company: import.meta.env.VITE_LEGAL_ENTITY_NAME || 'DepSense Technologies',
  adminEmail: 'satyaravi612@gmail.com',
  links: {
    github: import.meta.env.VITE_GITHUB_REPO_URL || 'https://github.com/SATYAMAHI321/snaplint',
    docs: import.meta.env.VITE_DOCS_URL || 'https://github.com/SATYAMAHI321/snaplint#readme',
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
