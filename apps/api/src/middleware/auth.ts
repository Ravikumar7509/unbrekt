import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config, isSuperAdminEmail } from '../config.js';
import { ApiKey } from '../models/ApiKey.js';
import { User } from '../models/User.js';
import {
  clearSessionCookies,
  parseCookieValue,
  SESSION_COOKIE_NAME
} from '../lib/authCookies.js';

export interface AuthUserPayload {
  id: string;
  email: string;
  plan: 'free' | 'developer' | 'team' | 'pro' | 'enterprise';
  role: 'user' | 'admin';
  tv?: number;
  authMethod?: 'jwt' | 'api_key';
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUserPayload;
      authTransport?: 'bearer' | 'cookie';
      authMethod?: 'jwt' | 'api_key';
      apiKeyId?: string;
    }
  }
}

/** Extracts JWT session token and transport method from Bearer header or HttpOnly cookie. */
export function extractSessionToken(req: Request): {
  token: string | null;
  transport: 'bearer' | 'cookie' | null;
} {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearerToken = authHeader.slice(7).trim();
    if (bearerToken) {
      return { token: bearerToken, transport: 'bearer' };
    }
  }

  const cookieToken = parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
  if (cookieToken && cookieToken.trim()) {
    return { token: cookieToken.trim(), transport: 'cookie' };
  }

  return { token: null, transport: null };
}

/** Resolves an active authenticated user without rejecting anonymous callers (useful for optional auth or logout). */
export async function tryResolveAuth(req: Request): Promise<AuthUserPayload | null> {
  const { token, transport } = extractSessionToken(req);
  if (!token || !transport) return null;

  try {
    const decoded = jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'] }) as AuthUserPayload;
    if (!decoded?.id) return null;

    const dbUser = await User.findById(decoded.id)
      .select('_id email plan role status tokenVersion')
      .lean();
    if (!dbUser || dbUser.status === 'suspended') return null;
    if ((decoded.tv ?? 0) !== (dbUser.tokenVersion ?? 0)) return null;

    const effectiveRole = isSuperAdminEmail(dbUser.email) ? 'admin' : dbUser.role || 'user';
    req.authTransport = transport;
    return {
      id: dbUser._id.toString(),
      email: dbUser.email,
      plan: dbUser.plan,
      role: effectiveRole,
      tv: dbUser.tokenVersion ?? 0
    };
  } catch {
    return null;
  }
}

/** Validates JWT session token OR scoped `ubk_` CLI API Key and verifies live user state in MongoDB. */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const { token, transport } = extractSessionToken(req);

  if (!token || !transport) {
    res.status(401).json({ error: 'Login required' });
    return;
  }

  // Scoped CLI/CI/CD API key authentication (`Authorization: Bearer ubk_...`)
  if (transport === 'bearer' && token.startsWith('ubk_')) {
    try {
      const keyHash = crypto.createHash('sha256').update(token, 'utf8').digest('hex');
      const now = new Date();
      const apiKeyDoc = await ApiKey.findOne({
        keyHash,
        revokedAt: null,
        $or: [
          { expiresAt: null },
          { expiresAt: { $exists: false } },
          { expiresAt: { $gt: now } }
        ]
      })
        .select('_id userId expiresAt revokedAt')
        .lean();

      if (!apiKeyDoc) {
        res.status(401).json({ error: 'Invalid, revoked, or expired API key.' });
        return;
      }

      const dbUser = await User.findById(apiKeyDoc.userId)
        .select('_id email plan role status tokenVersion')
        .lean();

      if (!dbUser) {
        res.status(401).json({
          error: 'Account associated with this API key no longer exists.',
          code: 'SESSION_REVOKED'
        });
        return;
      }

      if (dbUser.status === 'suspended') {
        res.status(403).json({
          error: 'Your account has been suspended. Please contact Us.',
          code: 'ACCOUNT_SUSPENDED'
        });
        return;
      }

      const effectiveRole = isSuperAdminEmail(dbUser.email) ? 'admin' : dbUser.role || 'user';
      req.authTransport = 'bearer';
      req.authMethod = 'api_key';
      req.apiKeyId = apiKeyDoc._id.toString();
      req.user = {
        id: dbUser._id.toString(),
        email: dbUser.email,
        plan: dbUser.plan,
        role: effectiveRole,
        authMethod: 'api_key'
      };

      ApiKey.updateOne({ _id: apiKeyDoc._id }, { $set: { lastUsedAt: now } }).then(
        () => {},
        () => {}
      );
      next();
      return;
    } catch {
      res.status(401).json({ error: 'API key authentication failed.' });
      return;
    }
  }

  try {
    const decoded = jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'] }) as AuthUserPayload;
    const dbUser = await User.findById(decoded.id)
      .select('_id email plan role status tokenVersion')
      .lean();
    if (!dbUser) {
      if (transport === 'cookie') clearSessionCookies(req, res);
      res.status(401).json({
        error: 'Account no longer exists or session invalidated',
        code: 'SESSION_REVOKED'
      });
      return;
    }

    if ((decoded.tv ?? 0) !== (dbUser.tokenVersion ?? 0)) {
      if (transport === 'cookie') clearSessionCookies(req, res);
      res.status(401).json({
        error: 'Session has been revoked or password was changed. Please sign in again.',
        code: 'SESSION_REVOKED'
      });
      return;
    }

    if (dbUser.status === 'suspended') {
      if (transport === 'cookie') clearSessionCookies(req, res);
      res.status(403).json({
        error: 'Your account has been suspended. Please contact Us.',
        code: 'ACCOUNT_SUSPENDED'
      });
      return;
    }

    // Auto-promote configured superadmin email to admin if not already
    const effectiveRole = isSuperAdminEmail(dbUser.email) ? 'admin' : dbUser.role || 'user';

    req.authTransport = transport;
    req.authMethod = 'jwt';
    req.user = {
      id: dbUser._id.toString(),
      email: dbUser.email,
      plan: dbUser.plan,
      role: effectiveRole,
      tv: dbUser.tokenVersion ?? 0,
      authMethod: 'jwt'
    };
    next();
  } catch {
    if (transport === 'cookie') clearSessionCookies(req, res);
    res.status(401).json({ error: 'Invalid or expired token' });
    return;
  }
}

/** Rejects scoped CLI API keys (`ubk_...`) on sensitive account, billing, key-management, and admin routes. */
export function requireInteractiveSession(req: Request, res: Response, next: NextFunction): void {
  if (req.authMethod === 'api_key') {
    res.status(403).json({
      error:
        'Scoped CLI API keys cannot access interactive account, billing, key-management, or admin routes.',
      code: 'API_KEY_SCOPE_FORBIDDEN'
    });
    return;
  }
  next();
}
