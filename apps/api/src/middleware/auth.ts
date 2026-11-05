import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { User } from '../models/User.js';

export interface AuthUserPayload {
  id: string;
  email: string;
  plan: 'free' | 'developer' | 'team' | 'pro' | 'enterprise';
  role: 'user' | 'admin';
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUserPayload;
    }
  }
}

/** Validates JWT token from Authorization Bearer header and verifies live user state in MongoDB. */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Login required' });
    return;
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, config.JWT_SECRET) as AuthUserPayload;
    const dbUser = await User.findById(decoded.id).select('_id email plan role status').lean();
    if (!dbUser) {
      res.status(401).json({ error: 'Account no longer exists or session invalidated' });
      return;
    }

    if (dbUser.status === 'suspended') {
      res.status(403).json({ error: 'Your account has been suspended. Please contact support.' });
      return;
    }

    // Auto-promote satyaravi612@gmail.com or superadmin email to admin if not already
    const isSuperAdminEmail = dbUser.email.toLowerCase() === 'satyaravi612@gmail.com';
    const effectiveRole = isSuperAdminEmail ? 'admin' : (dbUser.role || 'user');

    req.user = {
      id: dbUser._id.toString(),
      email: dbUser.email,
      plan: dbUser.plan,
      role: effectiveRole
    };
    next();
  } catch (err) {
    res.status(401).json({ error: 'Invalid or expired token' });
    return;
  }
}
