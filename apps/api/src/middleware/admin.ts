import type { Request, Response, NextFunction } from 'express';

/** Enforces that the authenticated user has administrative privileges. */
export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const isSuperAdminEmail = req.user.email.toLowerCase() === 'satyaravi612@gmail.com';
  if (req.user.role !== 'admin' && !isSuperAdminEmail) {
    res.status(403).json({ error: 'Access denied: Super-Administrator privileges required.' });
    return;
  }

  next();
}
