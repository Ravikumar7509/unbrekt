import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { siteConfig } from '../../config/site';
import {
  DEFAULT_PUBLIC_CONFIG,
  PublicConfigContext,
  type PublicRuntimeConfig
} from './usePublicConfig';

export function PublicConfigProvider({ children }: { children: React.ReactNode }) {
  const [publicConfig, setPublicConfig] = useState<PublicRuntimeConfig>(DEFAULT_PUBLIC_CONFIG);
  const [loadingPublicConfig, setLoadingPublicConfig] = useState<boolean>(true);

  const refreshPublicConfig = useCallback(async () => {
    try {
      const data = await api<Partial<PublicRuntimeConfig>>('/auth/public-config');
      if (data && typeof data === 'object') {
        setPublicConfig({
          turnstileEnabled: Boolean(data.turnstileEnabled),
          turnstileSiteKey:
            (data.turnstileSiteKey || '').trim() || siteConfig.auth.turnstileSiteKey || '',
          enablePublicSignup:
            typeof data.enablePublicSignup === 'boolean'
              ? data.enablePublicSignup
              : siteConfig.auth.enableSignup,
          enableGoogleAuth:
            typeof data.enableGoogleAuth === 'boolean'
              ? data.enableGoogleAuth
              : siteConfig.auth.enableGoogle,
          enableGithubAuth:
            typeof data.enableGithubAuth === 'boolean'
              ? data.enableGithubAuth
              : siteConfig.auth.enableGithub,
          googleClientId: (data.googleClientId || '').trim() || siteConfig.auth.googleClientId,
          githubClientId: (data.githubClientId || '').trim() || siteConfig.auth.githubClientId,
          supportEmail: (data.supportEmail || '').trim() || siteConfig.supportEmail,
          appTagline: (data.appTagline || '').trim() || siteConfig.tagline,
          maintenanceMode: Boolean(data.maintenanceMode),
          maintenanceMessage: data.maintenanceMessage || ''
        });
      }
    } catch {
      // Keep siteConfig fallback gracefully if API is temporarily unreachable
    } finally {
      setLoadingPublicConfig(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api<Partial<PublicRuntimeConfig>>('/auth/public-config')
      .then((data) => {
        if (!active || !data || typeof data !== 'object') return;
        setPublicConfig({
          turnstileEnabled: Boolean(data.turnstileEnabled),
          turnstileSiteKey:
            (data.turnstileSiteKey || '').trim() || siteConfig.auth.turnstileSiteKey || '',
          enablePublicSignup:
            typeof data.enablePublicSignup === 'boolean'
              ? data.enablePublicSignup
              : siteConfig.auth.enableSignup,
          enableGoogleAuth:
            typeof data.enableGoogleAuth === 'boolean'
              ? data.enableGoogleAuth
              : siteConfig.auth.enableGoogle,
          enableGithubAuth:
            typeof data.enableGithubAuth === 'boolean'
              ? data.enableGithubAuth
              : siteConfig.auth.enableGithub,
          googleClientId: (data.googleClientId || '').trim() || siteConfig.auth.googleClientId,
          githubClientId: (data.githubClientId || '').trim() || siteConfig.auth.githubClientId,
          supportEmail: (data.supportEmail || '').trim() || siteConfig.supportEmail,
          appTagline: (data.appTagline || '').trim() || siteConfig.tagline,
          maintenanceMode: Boolean(data.maintenanceMode),
          maintenanceMessage: data.maintenanceMessage || ''
        });
      })
      .catch(() => {
        // Keep siteConfig fallback gracefully if API is temporarily unreachable
      })
      .finally(() => {
        if (active) setLoadingPublicConfig(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <PublicConfigContext.Provider
      value={{
        publicConfig,
        loadingPublicConfig,
        refreshPublicConfig
      }}
    >
      {children}
    </PublicConfigContext.Provider>
  );
}
