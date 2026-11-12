import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { siteConfig } from '../../config/site';
import { usePublicConfig } from '../hooks/usePublicConfig';

interface RouteMetadata {
  title: string;
  description: string;
  canonicalPath?: string;
  robots: 'index, follow' | 'noindex, follow' | 'noindex, nofollow';
  includeStructuredData?: boolean;
}

function resolveRouteMetadata(
  pathname: string,
  tagline: string,
  defaultDescription: string
): RouteMetadata {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;

  if (normalized === '/') {
    return {
      title: `${siteConfig.name} — ${tagline}`,
      description: defaultDescription,
      canonicalPath: '/',
      robots: 'index, follow',
      includeStructuredData: true
    };
  }

  if (normalized === '/landing') {
    return {
      title: `${siteConfig.name} — ${tagline}`,
      description: defaultDescription,
      canonicalPath: '/',
      robots: 'noindex, follow',
      includeStructuredData: true
    };
  }

  if (normalized === '/about') {
    return {
      title: `About Us — ${siteConfig.name}`,
      description: `Learn about ${siteConfig.name} (${siteConfig.company}), our MCP schema drift & tool-poisoning intelligence platform, products, and security-first design.`,
      canonicalPath: '/about',
      robots: 'index, follow'
    };
  }

  if (normalized === '/pricing' || normalized === '/products') {
    return {
      title: `Pricing & Plans — ${siteConfig.name}`,
      description: `Compare ${siteConfig.name} SaaS plans across Free, Developer, Team, Pro, and Enterprise tiers with transparent digital delivery and cancellation terms.`,
      canonicalPath: '/pricing',
      robots: 'index, follow'
    };
  }

  if (normalized === '/contact') {
    return {
      title: `Contact Us — ${siteConfig.name}`,
      description: `Official contact channels, billing & refund support, and enterprise inquiry form for ${siteConfig.name}.`,
      canonicalPath: '/contact',
      robots: 'index, follow'
    };
  }

  if (normalized === '/docs') {
    return {
      title: `Documentation — ${siteConfig.name}`,
      description: `${siteConfig.name} documentation: MCP server contract monitoring, CLI scanning, stdio pushes, recursive schema drift rules, tool-poisoning detection, and automated remediation PRs.`,
      canonicalPath: '/docs',
      robots: 'index, follow'
    };
  }

  if (normalized === '/login') {
    return {
      title: `Log In — ${siteConfig.name}`,
      description: `Log in to ${siteConfig.name} to monitor MCP servers, inspect schema drift alerts, and track AI agent blast radius.`,
      canonicalPath: '/login',
      robots: 'index, follow'
    };
  }

  if (normalized === '/signup') {
    return {
      title: `Create Free Account — ${siteConfig.name}`,
      description: `Start monitoring MCP servers and AI agent tool contracts free with ${siteConfig.name}.`,
      canonicalPath: '/signup',
      robots: 'index, follow'
    };
  }

  if (normalized === '/privacy') {
    return {
      title: `Privacy Policy — ${siteConfig.name}`,
      description: `${siteConfig.name} Privacy Policy covering telemetry minimization, read-only MCP contract metadata storage, and encrypted credentials.`,
      canonicalPath: '/privacy',
      robots: 'index, follow'
    };
  }

  if (normalized === '/terms' || normalized === '/terms-and-conditions') {
    return {
      title: `Terms & Conditions — ${siteConfig.name}`,
      description: `${siteConfig.name} Terms & Conditions (Terms of Service) governing cloud MCP monitoring, CLI snapshot pushes, digital delivery, and billing subscriptions.`,
      canonicalPath: '/terms',
      robots: 'index, follow'
    };
  }

  if (normalized === '/refund-policy') {
    return {
      title: `Refund Policy — ${siteConfig.name}`,
      description: `${siteConfig.name} Subscription Cancellation and Refund Policy.`,
      canonicalPath: '/refund-policy',
      robots: 'index, follow'
    };
  }

  if (normalized === '/cookie-policy') {
    return {
      title: `Cookie & Storage Policy — ${siteConfig.name}`,
      description: `${siteConfig.name} Cookie Policy detailing strictly necessary session/CSRF cookies and functional workspace storage preferences.`,
      canonicalPath: '/cookie-policy',
      robots: 'index, follow'
    };
  }

  if (normalized === '/forgot-password' || normalized === '/reset-password') {
    return {
      title: `Account Recovery — ${siteConfig.name}`,
      description: `Reset your ${siteConfig.name} account password securely.`,
      robots: 'noindex, nofollow'
    };
  }

  if (normalized === '/welcome') {
    return {
      title: `Welcome — ${siteConfig.name}`,
      description: `Complete your ${siteConfig.name} onboarding.`,
      robots: 'noindex, nofollow'
    };
  }

  if (normalized === '/app' || normalized.startsWith('/app/')) {
    let sectionTitle = 'Dashboard';
    if (normalized.startsWith('/app/projects/')) {
      sectionTitle = 'Project Details';
    } else if (normalized === '/app/projects') {
      sectionTitle = 'Projects';
    } else if (normalized.startsWith('/app/changes/')) {
      sectionTitle = 'Change Analysis';
    } else if (normalized === '/app/changes') {
      sectionTitle = 'Changes & Drift';
    } else if (normalized === '/app/alerts') {
      sectionTitle = 'Alerts & Webhooks';
    } else if (normalized === '/app/settings') {
      sectionTitle = 'Workspace Settings';
    } else if (normalized === '/app/billing') {
      sectionTitle = 'Plans & Billing';
    } else if (normalized === '/app/support') {
      sectionTitle = 'Support';
    }

    return {
      title: `${sectionTitle} — ${siteConfig.name}`,
      description: `${siteConfig.name} workspace dashboard for MCP contract monitoring and remediation.`,
      robots: 'noindex, nofollow'
    };
  }

  if (normalized === '/admin' || normalized.startsWith('/admin/')) {
    return {
      title: `Admin Console — ${siteConfig.name}`,
      description: `${siteConfig.name} system administration console.`,
      robots: 'noindex, nofollow'
    };
  }

  if (normalized === '/403') {
    return {
      title: `403 Access Forbidden — ${siteConfig.name}`,
      description: defaultDescription,
      robots: 'noindex, nofollow'
    };
  }
  if (normalized === '/429') {
    return {
      title: `429 Too Many Requests — ${siteConfig.name}`,
      description: defaultDescription,
      robots: 'noindex, nofollow'
    };
  }
  if (normalized === '/500') {
    return {
      title: `500 Server Error — ${siteConfig.name}`,
      description: defaultDescription,
      robots: 'noindex, nofollow'
    };
  }
  if (normalized === '/maintenance') {
    return {
      title: `Scheduled Maintenance — ${siteConfig.name}`,
      description: defaultDescription,
      robots: 'noindex, nofollow'
    };
  }

  return {
    title: `Page Not Found — ${siteConfig.name}`,
    description: defaultDescription,
    robots: 'noindex, nofollow'
  };
}

function upsertMetaTag(attributeName: 'name' | 'property', attributeValue: string, content: string) {
  let tag = document.querySelector<HTMLMetaElement>(`meta[${attributeName}="${attributeValue}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attributeName, attributeValue);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
}

function upsertCanonicalLink(href: string) {
  let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

const JSONLD_SCRIPT_ID = 'unbrekt-structured-data';

function syncStructuredData(
  include: boolean,
  baseUrl: string,
  description: string,
  supportEmail: string
) {
  const existing = document.getElementById(JSONLD_SCRIPT_ID);
  if (!include) {
    if (existing) existing.remove();
    return;
  }

  const schemaGraph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        name: siteConfig.company,
        url: baseUrl,
        logo: `${baseUrl}/logo.png`,
        contactPoint: {
          '@type': 'ContactPoint',
          email: supportEmail,
          contactType: 'customer support'
        }
      },
      {
        '@type': 'SoftwareApplication',
        name: siteConfig.name,
        applicationCategory: 'DeveloperApplication',
        operatingSystem: 'Web, Linux, macOS, Windows CLI',
        url: baseUrl,
        description,
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD'
        }
      }
    ]
  };

  let script = existing as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = JSONLD_SCRIPT_ID;
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(schemaGraph);
}

/** Synchronizes document title, meta tags, canonical link, robots directives, and landing JSON-LD per route. */
export function RouteSeo() {
  const { pathname } = useLocation();
  const { publicConfig } = usePublicConfig();

  useEffect(() => {
    const tagline = (publicConfig.appTagline || siteConfig.tagline).trim();
    const description = siteConfig.description;
    const supportEmail = (publicConfig.supportEmail || siteConfig.supportEmail).trim();
    const meta = resolveRouteMetadata(pathname, tagline, description);
    const baseUrl = siteConfig.url.replace(/\/+$/, '');
    const canonicalUrl = `${baseUrl}${meta.canonicalPath ?? pathname}`;

    document.title = meta.title;
    upsertMetaTag('name', 'description', meta.description);
    upsertMetaTag('name', 'robots', meta.robots);

    upsertMetaTag('property', 'og:site_name', siteConfig.name);
    upsertMetaTag('property', 'og:title', meta.title);
    upsertMetaTag('property', 'og:description', meta.description);
    upsertMetaTag('property', 'og:url', canonicalUrl);

    upsertMetaTag('name', 'twitter:title', meta.title);
    upsertMetaTag('name', 'twitter:description', meta.description);
    upsertMetaTag('name', 'twitter:url', canonicalUrl);

    if (meta.canonicalPath) {
      upsertCanonicalLink(canonicalUrl);
    }

    syncStructuredData(
      Boolean(meta.includeStructuredData),
      baseUrl,
      description,
      supportEmail
    );
  }, [pathname, publicConfig.appTagline, publicConfig.supportEmail]);

  useEffect(() => {
    if (typeof window !== 'undefined' && !window.location.hash) {
      window.scrollTo({ top: 0 });
    }
  }, [pathname]);

  return null;
}
