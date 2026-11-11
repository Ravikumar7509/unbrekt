import { createContext, useContext } from 'react';
import { siteConfig } from '../../config/site';

export interface PublicRuntimeConfig {
  turnstileEnabled: boolean;
  turnstileSiteKey: string;
  enablePublicSignup: boolean;
  enableGoogleAuth: boolean;
  enableGithubAuth: boolean;
  googleClientId: string;
  githubClientId: string;
  supportEmail: string;
  appTagline: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
}

export const DEFAULT_PUBLIC_CONFIG: PublicRuntimeConfig = {
  turnstileEnabled: false,
  turnstileSiteKey: siteConfig.auth.turnstileSiteKey || '',
  enablePublicSignup: siteConfig.auth.enableSignup,
  enableGoogleAuth: siteConfig.auth.enableGoogle,
  enableGithubAuth: siteConfig.auth.enableGithub,
  googleClientId: siteConfig.auth.googleClientId,
  githubClientId: siteConfig.auth.githubClientId,
  supportEmail: siteConfig.supportEmail,
  appTagline: siteConfig.tagline,
  maintenanceMode: false,
  maintenanceMessage: ''
};

export interface PublicConfigContextType {
  publicConfig: PublicRuntimeConfig;
  loadingPublicConfig: boolean;
  refreshPublicConfig: () => Promise<void>;
}

export const PublicConfigContext = createContext<PublicConfigContextType>({
  publicConfig: DEFAULT_PUBLIC_CONFIG,
  loadingPublicConfig: true,
  refreshPublicConfig: async () => {}
});

export function usePublicConfig(): PublicConfigContextType {
  return useContext(PublicConfigContext);
}
