import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { config } from '../config.js';
import { encryptToken } from '../lib/crypto.js';
import { safeErrorMessage } from '../lib/security.js';
import { logger } from '../lib/logger.js';
import { Dependency } from '../models/Dependency.js';
import { McpOAuthState } from '../models/McpOAuthState.js';
import { exchangeMcpOAuthCode } from '../services/mcpOAuth.js';
import { enqueueScanJob } from '../services/queue.js';
import { runDependencyScan } from '../services/scan.js';

function sanitizeOAuthFeedback(raw: string, fallback: string, maxLen = 300): string {
  const cleaned = raw.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen)}...` : cleaned;
}

const mcpOAuthCallbackRouter = Router();

const callbackLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: 429,
  message: { error: 'Too many OAuth callback attempts. Please try again briefly.' }
});

/** Handles upstream MCP OAuth 2.1 + PKCE authorization code redirect callback. */
mcpOAuthCallbackRouter.get(
  '/callback',
  callbackLimiter,
  async (req: Request, res: Response): Promise<void> => {
    const fallbackErrorRedirect = (msg: string, projectId?: string) => {
      const safeMsg = sanitizeOAuthFeedback(msg, 'MCP OAuth authorization failed.');
      const base = projectId
        ? `${config.APP_URL}/app/projects/${encodeURIComponent(projectId)}?tab=dependencies`
        : `${config.APP_URL}/app/projects`;
      const sep = base.includes('?') ? '&' : '?';
      res.redirect(`${base}${sep}oauth_error=${encodeURIComponent(safeMsg)}`);
    };

    try {
      const { code, state, error, error_description } = req.query;
      if (typeof state !== 'string' || !state.trim()) {
        fallbackErrorRedirect('Missing OAuth state parameter.');
        return;
      }

      const stateHash = crypto.createHash('sha256').update(state.trim(), 'utf8').digest('hex');
      const stateDoc = await McpOAuthState.findOneAndDelete({
        stateHash,
        expiresAt: { $gt: new Date() }
      });

      if (!stateDoc) {
        fallbackErrorRedirect('OAuth session expired or invalid. Please restart Connect OAuth.');
        return;
      }

      const projectIdStr = stateDoc.projectId.toString();
      const dependency = await Dependency.findOne({
        _id: stateDoc.dependencyId,
        projectId: stateDoc.projectId
      });

      if (!dependency) {
        fallbackErrorRedirect('Associated MCP dependency was not found.', projectIdStr);
        return;
      }

      if (typeof error === 'string' && error.trim()) {
        const desc = sanitizeOAuthFeedback(
          typeof error_description === 'string' && error_description.trim()
            ? error_description.trim()
            : error.trim(),
          'Upstream authorization was denied.'
        );
        dependency.oauthStatus = 'error';
        dependency.oauthLastError = desc;
        await dependency.save();
        fallbackErrorRedirect(`Upstream OAuth denied: ${desc}`, projectIdStr);
        return;
      }

      if (typeof code !== 'string' || !code.trim()) {
        dependency.oauthStatus = 'error';
        dependency.oauthLastError = 'Upstream OAuth server did not return an authorization code.';
        await dependency.save();
        fallbackErrorRedirect(dependency.oauthLastError, projectIdStr);
        return;
      }

      let codeVerifier: string;
      let clientSecret: string | undefined;
      try {
        const { decryptToken } = await import('../lib/crypto.js');
        codeVerifier = decryptToken(stateDoc.codeVerifierEncrypted);
        if (stateDoc.clientSecretEncrypted) {
          clientSecret = decryptToken(stateDoc.clientSecretEncrypted);
        }
      } catch {
        dependency.oauthStatus = 'error';
        dependency.oauthLastError = 'Failed to decrypt PKCE verifier state.';
        await dependency.save();
        fallbackErrorRedirect(dependency.oauthLastError, projectIdStr);
        return;
      }

      const tokens = await exchangeMcpOAuthCode({
        tokenEndpoint: stateDoc.tokenEndpoint,
        code: code.trim(),
        redirectUri: stateDoc.redirectUri,
        clientId: stateDoc.clientId,
        clientSecret,
        codeVerifier
      });

      dependency.authType = 'oauth2';
      dependency.encryptedOAuthAccessToken = encryptToken(tokens.accessToken);
      if (tokens.refreshToken) {
        dependency.encryptedOAuthRefreshToken = encryptToken(tokens.refreshToken);
      } else {
        dependency.encryptedOAuthRefreshToken = undefined;
      }
      dependency.oauthTokenExpiresAt = tokens.expiresAt;
      dependency.oauthStatus = 'connected';
      dependency.oauthLastError = undefined;
      dependency.oauthConfig = {
        issuer: stateDoc.issuer,
        authorizationEndpoint: stateDoc.authorizationEndpoint,
        tokenEndpoint: stateDoc.tokenEndpoint,
        registrationEndpoint: stateDoc.registrationEndpoint,
        clientId: stateDoc.clientId,
        ...(stateDoc.clientSecretEncrypted
          ? { encryptedClientSecret: stateDoc.clientSecretEncrypted }
          : dependency.oauthConfig?.encryptedClientSecret
          ? { encryptedClientSecret: dependency.oauthConfig.encryptedClientSecret }
          : {}),
        scopes: stateDoc.scopes
      };
      await dependency.save();

      // Enqueue high-priority initial/refresh scan via durable queue without blocking OAuth redirect
      if (mongoose.connection.readyState === 1) {
        await enqueueScanJob({
          dependencyId: dependency._id,
          projectId: dependency.projectId,
          tenantUserId: stateDoc.userId,
          trigger: 'oauth_callback'
        }).catch((err) => {
          logger.warn('mcp_oauth.enqueue_fallback', { error: err?.message });
          void runDependencyScan(dependency._id.toString()).catch(() => {});
        });
      } else {
        void runDependencyScan(dependency._id.toString()).catch(() => {});
      }

      res.redirect(
        `${config.APP_URL}/app/projects/${projectIdStr}?tab=dependencies&oauth=connected&dep=${encodeURIComponent(
          dependency.name
        )}`
      );
    } catch (err: any) {
      fallbackErrorRedirect(safeErrorMessage(err, 'MCP OAuth authorization callback failed.'));
    }
  }
);

export default mcpOAuthCallbackRouter;
