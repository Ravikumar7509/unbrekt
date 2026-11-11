import crypto from 'node:crypto';
import { safePinnedRequest, validateSafeTargetUrlAsync } from '@unbrekt/core';
import { config } from '../config.js';
import { decryptToken, encryptToken } from '../lib/crypto.js';
import type { IDependency } from '../models/Dependency.js';

export interface DiscoveredOAuthMetadata {
  issuer?: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint?: string;
  scopesSupported?: string[];
  clientId?: string;
  clientSecret?: string;
}

function getSsrfOptions(requireHttpsForToken = false) {
  const isProd = config.NODE_ENV === 'production';
  return {
    blockPrivate: isProd,
    requireHttps: isProd && requireHttpsForToken
  };
}

/** Generates a standards-compliant RFC 7636 PKCE verifier + SHA-256 `S256` challenge pair. */
export function generatePkcePair(): {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
} {
  const codeVerifier = crypto.randomBytes(48).toString('base64url');
  const codeChallenge = crypto
    .createHash('sha256')
    .update(codeVerifier, 'ascii')
    .digest('base64url');
  return {
    codeVerifier,
    codeChallenge,
    codeChallengeMethod: 'S256'
  };
}

async function fetchWellKnownJson(url: string): Promise<Record<string, any> | null> {
  try {
    const ssrfOpts = getSsrfOptions(false);
    await validateSafeTargetUrlAsync(url, ssrfOpts);
    const res = await safePinnedRequest(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      timeoutMs: 8_000,
      blockPrivate: ssrfOpts.blockPrivate,
      requireHttps: ssrfOpts.requireHttps
    });
    if (res.status < 200 || res.status >= 300) return null;
    const parsed = JSON.parse(res.text);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Discovers MCP OAuth 2.1 Authorization Server metadata via:
 * 1) Explicit endpoint overrides (if both authorizationEndpoint & tokenEndpoint supplied)
 * 2) RFC 9728 Protected Resource Metadata (`/.well-known/oauth-protected-resource`)
 * 3) RFC 8414 Authorization Server Metadata (`/.well-known/oauth-authorization-server`)
 * 4) OpenID Connect Discovery fallback (`/.well-known/openid-configuration`)
 * If no `clientId` is supplied and the server exposes a RFC 7591 `registration_endpoint`,
 * performs Dynamic Client Registration automatically.
 */
export async function discoverMcpOAuthMetadata(params: {
  mcpUrl: string;
  redirectUri: string;
  clientId?: string;
  clientSecret?: string;
  authorizationEndpoint?: string;
  tokenEndpoint?: string;
}): Promise<DiscoveredOAuthMetadata> {
  const { url: parsedMcp } = await validateSafeTargetUrlAsync(params.mcpUrl, getSsrfOptions(false));
  const origin = parsedMcp.origin;

  let issuer: string | undefined;
  let authorizationEndpoint = params.authorizationEndpoint?.trim() || '';
  let tokenEndpoint = params.tokenEndpoint?.trim() || '';
  let registrationEndpoint: string | undefined;
  let scopesSupported: string[] | undefined;

  if (!authorizationEndpoint || !tokenEndpoint) {
    // Step 1: Try RFC 9728 protected-resource metadata on MCP origin
    const protectedMeta = await fetchWellKnownJson(`${origin}/.well-known/oauth-protected-resource`);
    let authOrigin = origin;

    if (
      Array.isArray(protectedMeta?.authorization_servers) &&
      typeof protectedMeta.authorization_servers[0] === 'string'
    ) {
      const { url: authServerUrl } = await validateSafeTargetUrlAsync(
        protectedMeta.authorization_servers[0],
        getSsrfOptions(false)
      );
      authOrigin = authServerUrl.origin;
      issuer = authServerUrl.toString().replace(/\/+$/, '');
      if (Array.isArray(protectedMeta.scopes_supported)) {
        scopesSupported = protectedMeta.scopes_supported.map(String);
      }
    }

    // Step 2: Try RFC 8414 Authorization Server metadata -> OIDC fallback
    const authMeta =
      (await fetchWellKnownJson(`${authOrigin}/.well-known/oauth-authorization-server`)) ||
      (await fetchWellKnownJson(`${authOrigin}/.well-known/openid-configuration`));

    if (authMeta) {
      issuer = typeof authMeta.issuer === 'string' ? authMeta.issuer : issuer;
      authorizationEndpoint =
        authorizationEndpoint ||
        (typeof authMeta.authorization_endpoint === 'string' ? authMeta.authorization_endpoint : '');
      tokenEndpoint =
        tokenEndpoint ||
        (typeof authMeta.token_endpoint === 'string' ? authMeta.token_endpoint : '');
      registrationEndpoint =
        typeof authMeta.registration_endpoint === 'string'
          ? authMeta.registration_endpoint
          : undefined;
      if (Array.isArray(authMeta.scopes_supported) && !scopesSupported) {
        scopesSupported = authMeta.scopes_supported.map(String);
      }
      if (
        Array.isArray(authMeta.code_challenge_methods_supported) &&
        !authMeta.code_challenge_methods_supported.includes('S256')
      ) {
        throw new Error(
          'Upstream OAuth authorization server does not advertise PKCE S256 support required by MCP OAuth 2.1.'
        );
      }
    }
  }

  if (!authorizationEndpoint || !tokenEndpoint) {
    throw new Error(
      'Could not auto-discover MCP OAuth 2.1 metadata (/.well-known/oauth-protected-resource or oauth-authorization-server). Enter Authorization & Token URLs manually.'
    );
  }

  await validateSafeTargetUrlAsync(authorizationEndpoint, getSsrfOptions(true));
  await validateSafeTargetUrlAsync(tokenEndpoint, getSsrfOptions(true));

  let resolvedClientId = params.clientId?.trim() || '';
  let resolvedClientSecret = params.clientSecret?.trim() || undefined;

  // Step 3: Optional RFC 7591 Dynamic Client Registration when Client ID was omitted
  if (!resolvedClientId && registrationEndpoint) {
    const regSsrf = getSsrfOptions(true);
    await validateSafeTargetUrlAsync(registrationEndpoint, regSsrf);
    const regRes = await safePinnedRequest(registrationEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({
        client_name: 'Unbrekt MCP Contract Sentinel',
        redirect_uris: [params.redirectUri],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none'
      }),
      timeoutMs: 10_000,
      blockPrivate: regSsrf.blockPrivate,
      requireHttps: regSsrf.requireHttps
    });

    if (regRes.status >= 200 && regRes.status < 300) {
      let regData: Record<string, any> = {};
      try {
        regData = JSON.parse(regRes.text || '{}');
      } catch {
        regData = {};
      }
      if (typeof regData?.client_id === 'string' && regData.client_id.trim()) {
        resolvedClientId = regData.client_id.trim();
        if (typeof regData.client_secret === 'string' && regData.client_secret.trim()) {
          resolvedClientSecret = regData.client_secret.trim();
        }
      }
    }
  }

  if (!resolvedClientId) {
    throw new Error(
      'An OAuth Client ID is required (server did not expose or complete RFC 7591 Dynamic Client Registration).'
    );
  }

  return {
    issuer,
    authorizationEndpoint,
    tokenEndpoint,
    registrationEndpoint,
    scopesSupported,
    clientId: resolvedClientId,
    clientSecret: resolvedClientSecret
  };
}

/** Builds the RFC 6749 + PKCE S256 authorization consent URL redirecting to Unbrekt's callback. */
export function buildMcpOAuthAuthorizationUrl(params: {
  authorizationEndpoint: string;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  scopes?: string[];
  resourceUrl?: string;
}): string {
  const url = new URL(params.authorizationEndpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('state', params.state);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  if (params.scopes && params.scopes.length > 0) {
    url.searchParams.set('scope', params.scopes.join(' '));
  }
  if (params.resourceUrl) {
    url.searchParams.set('resource', params.resourceUrl);
  }
  return url.toString();
}

export interface OAuthTokenExchangeResult {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: Date;
  scope?: string;
}

function parseTokenEndpointResponse(rawBody: string, status: number): OAuthTokenExchangeResult {
  let data: Record<string, any> = {};
  try {
    data = JSON.parse(rawBody);
  } catch {
    throw new Error(`Invalid JSON from OAuth token endpoint (HTTP ${status}).`);
  }

  if (status < 200 || status >= 300 || typeof data.access_token !== 'string' || !data.access_token) {
    const detail = data.error_description || data.error || `HTTP ${status}`;
    throw new Error(`OAuth token exchange failed: ${detail}`);
  }

  const expiresInSec = Number(data.expires_in);
  const expiresAt =
    Number.isFinite(expiresInSec) && expiresInSec > 0
      ? new Date(Date.now() + expiresInSec * 1000)
      : undefined;

  return {
    accessToken: data.access_token,
    refreshToken: typeof data.refresh_token === 'string' && data.refresh_token ? data.refresh_token : undefined,
    expiresAt,
    scope: typeof data.scope === 'string' ? data.scope : undefined
  };
}

/** Exchanges an authorization code + PKCE verifier for encrypted upstream MCP OAuth access/refresh tokens. */
export async function exchangeMcpOAuthCode(params: {
  tokenEndpoint: string;
  code: string;
  redirectUri: string;
  clientId: string;
  clientSecret?: string;
  codeVerifier: string;
}): Promise<OAuthTokenExchangeResult> {
  const ssrfOpts = getSsrfOptions(true);
  await validateSafeTargetUrlAsync(params.tokenEndpoint, ssrfOpts);

  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    code: params.code,
    redirect_uri: params.redirectUri,
    client_id: params.clientId,
    code_verifier: params.codeVerifier
  });
  if (params.clientSecret) {
    form.set('client_secret', params.clientSecret);
  }

  const res = await safePinnedRequest(params.tokenEndpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json'
    },
    body: form.toString(),
    timeoutMs: 12_000,
    blockPrivate: ssrfOpts.blockPrivate,
    requireHttps: ssrfOpts.requireHttps
  });

  return parseTokenEndpointResponse(res.text, res.status);
}

/** Refreshes an expired MCP OAuth 2.1 access token transparently using the stored encrypted refresh token. */
export async function refreshMcpOAuthAccessToken(dependency: IDependency): Promise<string> {
  const tokenEndpoint = dependency.oauthConfig?.tokenEndpoint?.trim();
  const clientId = dependency.oauthConfig?.clientId?.trim();
  if (!tokenEndpoint || !clientId || !dependency.encryptedOAuthRefreshToken) {
    dependency.oauthStatus = 'expired';
    dependency.oauthLastError = 'No OAuth refresh token available. Reconnect OAuth.';
    await dependency.save();
    throw new Error(dependency.oauthLastError);
  }

  let refreshToken: string;
  let clientSecret: string | undefined;
  try {
    refreshToken = decryptToken(dependency.encryptedOAuthRefreshToken);
    if (dependency.oauthConfig?.encryptedClientSecret) {
      clientSecret = decryptToken(dependency.oauthConfig.encryptedClientSecret);
    }
  } catch {
    dependency.oauthStatus = 'error';
    dependency.oauthLastError = 'Failed to decrypt stored OAuth refresh credentials.';
    await dependency.save();
    throw new Error(dependency.oauthLastError);
  }

  const ssrfOpts = getSsrfOptions(true);
  await validateSafeTargetUrlAsync(tokenEndpoint, ssrfOpts);

  const form = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: clientId
  });
  if (clientSecret) {
    form.set('client_secret', clientSecret);
  }

  try {
    const res = await safePinnedRequest(tokenEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json'
      },
      body: form.toString(),
      timeoutMs: 12_000,
      blockPrivate: ssrfOpts.blockPrivate,
      requireHttps: ssrfOpts.requireHttps
    });

    const parsed = parseTokenEndpointResponse(res.text, res.status);
    dependency.encryptedOAuthAccessToken = encryptToken(parsed.accessToken);
    if (parsed.refreshToken) {
      dependency.encryptedOAuthRefreshToken = encryptToken(parsed.refreshToken);
    }
    if (parsed.expiresAt) {
      dependency.oauthTokenExpiresAt = parsed.expiresAt;
    }
    dependency.oauthStatus = 'connected';
    dependency.oauthLastError = undefined;
    await dependency.save();
    return parsed.accessToken;
  } catch (err: any) {
    dependency.oauthStatus = 'expired';
    dependency.oauthLastError = err?.message || 'OAuth refresh token rejected by upstream server.';
    await dependency.save();
    throw new Error(dependency.oauthLastError);
  }
}

/**
 * Resolves the outbound Authorization Bearer token for any dependency scan or canary:
 * - `oauth2`: returns valid access token, or transparently refreshes near expiry (< 60s remaining)
 * - `bearer` / legacy: decrypts `encryptedAuthToken`
 * - `none`: returns `undefined`
 */
export async function resolveDependencyAuthToken(
  dependency: IDependency
): Promise<string | undefined> {
  if (dependency.authType === 'oauth2') {
    const expiresAtMs = dependency.oauthTokenExpiresAt
      ? new Date(dependency.oauthTokenExpiresAt).getTime()
      : 0;
    const isNearExpiry = expiresAtMs > 0 && expiresAtMs - Date.now() <= 60_000;

    if (dependency.encryptedOAuthAccessToken && !isNearExpiry) {
      return decryptToken(dependency.encryptedOAuthAccessToken);
    }

    if (dependency.encryptedOAuthRefreshToken) {
      return await refreshMcpOAuthAccessToken(dependency);
    }

    if (dependency.encryptedOAuthAccessToken && isNearExpiry) {
      dependency.oauthStatus = 'expired';
      dependency.oauthLastError = 'OAuth access token expired and no refresh token was issued.';
      await dependency.save();
      throw new Error(dependency.oauthLastError);
    }

    throw new Error('MCP OAuth 2.1 connection incomplete. Click Connect OAuth to authorize this server.');
  }

  if (dependency.encryptedAuthToken) {
    return decryptToken(dependency.encryptedAuthToken);
  }

  return undefined;
}
