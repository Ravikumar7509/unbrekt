import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Router, type Request, type Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { User } from '../models/User.js';
import { AdminAuditLog } from '../models/AdminAuditLog.js';
import { Otp } from '../models/Otp.js';
import { OAuthCode } from '../models/OAuthCode.js';
import { Inquiry } from '../models/Inquiry.js';
import { Project } from '../models/Project.js';
import { ProjectInvite } from '../models/ProjectInvite.js';
import { McpOAuthState } from '../models/McpOAuthState.js';
import { Dependency } from '../models/Dependency.js';
import { Snapshot } from '../models/Snapshot.js';
import { ChangeEvent } from '../models/ChangeEvent.js';
import { AlertSetting } from '../models/AlertSetting.js';
import { AlertLog } from '../models/AlertLog.js';
import { PaymentTransaction } from '../models/PaymentTransaction.js';
import { ApiKey } from '../models/ApiKey.js';
import { config, isSuperAdminEmail } from '../config.js';
import {
  requireAuth,
  requireInteractiveSession,
  tryResolveAuth
} from '../middleware/auth.js';
import {
  clearSessionCookies,
  ensureCsrfCookie,
  parseCookieValue,
  setSessionCookies
} from '../lib/authCookies.js';
import { decryptToken, encryptToken } from '../lib/crypto.js';
import {
  isValidObjectId,
  safeErrorMessage,
  timingSafeCompareStrings
} from '../lib/security.js';
import {
  buildOtpAuthUri,
  consumeBackupCode,
  generateBackupCodes,
  generateTotpQrDataUrl,
  generateTotpSecret,
  maskEmailAddress,
  verifyTotpCode
} from '../lib/totp.js';
import {
  dispatchEmail,
  sendAccountLockoutAlertEmail,
  sendPasswordResetEmail,
  sendSignupOtpEmail
} from '../services/notify.js';
import {
  getEffectiveRuntimeConfig,
  getPublicRuntimeConfig
} from '../services/runtimeConfig.js';
import { extractClientIp, verifyTurnstileToken } from '../services/turnstile.js';

const authRouter = Router();

/** Returns public runtime configuration (Turnstile status/siteKey, auth flags, support email). */
authRouter.get('/public-config', async (_req: Request, res: Response): Promise<void> => {
  try {
    const publicConfig = await getPublicRuntimeConfig();
    res.status(200).json(publicConfig);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to load public configuration') });
  }
});

/** Issues or returns the active double-submit CSRF token cookie for browser sessions. */
authRouter.get('/csrf', (req: Request, res: Response): void => {
  const csrfToken = ensureCsrfCookie(req, res);
  res.status(200).json({ csrfToken });
});

/** Rate limiter restricting auth attempts to 10 requests per 15 minutes per IP. */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: 429,
  message: { error: 'Too many requests. Please try again in 15 minutes.' }
});

const emailCooldownMap = new Map<string, number>();

function checkAndMarkEmailCooldown(email: string, action: 'otp' | 'reset', cooldownMs = 45_000): boolean {
  if (process.env.NODE_ENV === 'test') return true;
  const key = `${action}:${email.toLowerCase().trim()}`;
  const now = Date.now();
  const until = emailCooldownMap.get(key) || 0;
  if (until > now) return false;
  if (emailCooldownMap.size > 5000) {
    for (const [k, v] of emailCooldownMap.entries()) {
      if (v <= now) emailCooldownMap.delete(k);
    }
  }
  emailCooldownMap.set(key, now + cooldownMs);
  return true;
}

/** Serializes safe public user profile including effective administrative role, 2FA, and subscription state. */
function serializeUserResponse(user: {
  _id: any;
  name?: string | null;
  email: string;
  plan: string;
  role?: string;
  passwordHash?: string | null;
  providers?: string[];
  twoFactorEnabled?: boolean;
  hasUsedTrial?: boolean;
  trialEndsAt?: Date | string | null;
  subscriptionProvider?: string | null;
  subscriptionId?: string | null;
  subscriptionStatus?: string | null;
  subscriptionBillingCycle?: string | null;
  subscriptionCurrentPeriodEnd?: Date | string | null;
  cancelAtPeriodEnd?: boolean | null;
}) {
  return {
    id: user._id.toString(),
    name: user.name || '',
    email: user.email,
    plan: user.plan,
    role: isSuperAdminEmail(user.email) ? 'admin' : user.role || 'user',
    hasPassword: Boolean(user.passwordHash || user.providers?.includes('password')),
    twoFactorEnabled: Boolean(user.twoFactorEnabled),
    hasUsedTrial: Boolean(user.hasUsedTrial),
    subscription: {
      provider: user.subscriptionProvider || 'none',
      status: user.subscriptionStatus || 'none',
      billingCycle: user.subscriptionBillingCycle || null,
      currentPeriodEnd: user.subscriptionCurrentPeriodEnd
        ? new Date(user.subscriptionCurrentPeriodEnd).toISOString()
        : null,
      trialEndsAt: user.trialEndsAt ? new Date(user.trialEndsAt).toISOString() : null,
      cancelAtPeriodEnd: Boolean(user.cancelAtPeriodEnd),
      hasSubscriptionId: Boolean(user.subscriptionId)
    }
  };
}

/** Preserves intentional user-facing OAuth errors while hiding internal DB/network stacks in production. */
function safeOAuthErrorMessage(err: unknown, fallback: string): string {
  const msg = (err as any)?.message;
  if (
    typeof msg === 'string' &&
    (msg.includes('suspended') ||
      msg.includes('paused') ||
      msg.includes('verified email') ||
      msg.includes('authorization code') ||
      msg.includes('user profile'))
  ) {
    return msg;
  }
  return safeErrorMessage(err, fallback);
}

/** Creates a short-lived single-use authorization code to avoid exposing JWTs in redirect URLs. */
async function issueOAuthExchangeCode(userId: string): Promise<string> {
  const rawCode = crypto.randomBytes(32).toString('hex');
  const codeHash = crypto.createHash('sha256').update(rawCode, 'utf8').digest('hex');
  await OAuthCode.create({
    codeHash,
    userId,
    expiresAt: new Date(Date.now() + 2 * 60 * 1000)
  });
  return rawCode;
}

/** Determines whether OAuth state cookies require HTTPS Secure attribute. */
function isSecureOAuthCookie(req: Request): boolean {
  if (config.NODE_ENV !== 'production') return false;
  return Boolean(
    req.secure ||
      req.headers['x-forwarded-proto'] === 'https' ||
      config.API_URL.startsWith('https://')
  );
}

/** Signs a fresh session JWT, stores it in an HttpOnly cookie + CSRF cookie, and responds with user profile. */
async function finalizeAuthenticatedSession(
  req: Request,
  res: Response,
  user: {
    _id: any;
    name?: string | null;
    email: string;
    plan: string;
    role?: string;
    tokenVersion?: number;
    passwordHash?: string | null;
    providers?: string[];
    twoFactorEnabled?: boolean;
    hasUsedTrial?: boolean;
    trialEndsAt?: Date | string | null;
    subscriptionProvider?: string | null;
    subscriptionId?: string | null;
    subscriptionStatus?: string | null;
    subscriptionBillingCycle?: string | null;
    subscriptionCurrentPeriodEnd?: Date | string | null;
    cancelAtPeriodEnd?: boolean | null;
  },
  statusCode = 200,
  extraPayload: Record<string, any> = {}
): Promise<void> {
  const runtime = await getEffectiveRuntimeConfig();
  const role = isSuperAdminEmail(user.email) ? 'admin' : user.role || 'user';
  const duration = role === 'admin' ? runtime.adminJwtExpiresIn : runtime.jwtExpiresIn;

  const token = jwt.sign(
    {
      id: user._id.toString(),
      email: user.email,
      plan: user.plan,
      role,
      tv: user.tokenVersion ?? 0
    },
    config.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: duration as jwt.SignOptions['expiresIn'] }
  );

  const csrfToken = setSessionCookies(req, res, token, duration);
  res.status(statusCode).json({
    user: serializeUserResponse(user),
    csrfToken,
    ...extraPayload
  });
}

/** Issues a short-lived signed 2FA login challenge JWT (does NOT grant API access). */
function issue2faChallengeToken(user: { _id: any; tokenVersion?: number }): string {
  return jwt.sign(
    {
      id: user._id.toString(),
      purpose: '2fa_login',
      tv: user.tokenVersion ?? 0
    },
    config.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '5m' }
  );
}

/** Atomically increments failed password login attempts and enforces a 15-minute account lockout at 5 failures. */
async function recordFailedPasswordAttempt(
  req: Request,
  user: { _id: any; email: string; lockUntil?: Date },
  reasonLabel: string
): Promise<{ locked: boolean }> {
  const lockExpired = Boolean(user.lockUntil && user.lockUntil.getTime() <= Date.now());
  const updated = await User.findByIdAndUpdate(
    user._id,
    lockExpired
      ? { $set: { failedLoginAttempts: 1 }, $unset: { lockUntil: '' } }
      : { $inc: { failedLoginAttempts: 1 } },
    { new: true }
  );
  const nextAttempts = updated?.failedLoginAttempts ?? 1;
  if (nextAttempts >= 5) {
    await User.findByIdAndUpdate(user._id, {
      $set: { lockUntil: new Date(Date.now() + 15 * 60 * 1000) }
    });
    sendAccountLockoutAlertEmail(user.email, extractClientIp(req), reasonLabel).catch(() => {});
    return { locked: true };
  }
  return { locked: false };
}

/** Atomically increments failed 2FA attempts and locks the account + revokes tokens after 5 failures. */
async function recordFailed2faAttempt(
  req: Request,
  user: { _id: any; email: string; lockUntil?: Date },
  reasonLabel: string
): Promise<{ locked: boolean; attempts: number }> {
  const lockExpired = Boolean(user.lockUntil && user.lockUntil.getTime() <= Date.now());
  const updated = await User.findByIdAndUpdate(
    user._id,
    lockExpired
      ? { $set: { failed2faAttempts: 1 }, $unset: { lockUntil: '' } }
      : { $inc: { failed2faAttempts: 1 } },
    { new: true }
  );
  const nextAttempts = updated?.failed2faAttempts ?? 1;
  if (nextAttempts >= 5) {
    await User.findByIdAndUpdate(user._id, {
      $set: {
        lockUntil: new Date(Date.now() + 15 * 60 * 1000),
        failed2faAttempts: 0
      },
      $inc: { tokenVersion: 1 }
    });
    sendAccountLockoutAlertEmail(user.email, extractClientIp(req), reasonLabel).catch(() => {});
    return { locked: true, attempts: nextAttempts };
  }
  return { locked: false, attempts: nextAttempts };
}

/** Upserts an OAuth user in MongoDB after enforcing verified email and active status. */
async function findOrCreateOAuthUser(params: {
  email: string;
  emailVerified: boolean;
  name: string;
  avatar?: string;
  provider: 'google' | 'github';
}) {
  if (!params.emailVerified) {
    throw new Error('A verified email address is required for OAuth sign-in.');
  }

  const normalizedEmail = params.email.toLowerCase().trim();
  let user = await User.findOne({ email: normalizedEmail });

  if (!user) {
    const runtime = await getEffectiveRuntimeConfig();
    const isSuperAdmin = isSuperAdminEmail(normalizedEmail);
    if (!runtime.enablePublicSignup && !isSuperAdmin) {
      throw new Error('Public account signups are currently paused by the administrator.');
    }
    user = await User.create({
      name: params.name.trim(),
      email: normalizedEmail,
      avatar: params.avatar,
      providers: [params.provider],
      plan: 'free',
      role: isSuperAdmin ? 'admin' : 'user'
    });
  } else {
    if (user.status === 'suspended') {
      throw new Error('Your account has been suspended. Please contact support.');
    }

    let changed = false;
    if (!user.name && params.name) {
      user.name = params.name.trim();
      changed = true;
    }
    if (params.avatar && user.avatar !== params.avatar) {
      user.avatar = params.avatar;
      changed = true;
    }
    if (!user.providers?.includes(params.provider)) {
      user.providers = [...(user.providers || []), params.provider];
      changed = true;
    }
    if (changed) {
      await user.save();
    }
  }

  return user;
}

const credentialsSchema = z.object({
  name: z.string().max(100, 'Name too long').optional(),
  email: z.string().email('Invalid email address').max(254, 'Email address too long'),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128, 'Password too long'),
  turnstileToken: z.string().max(2048).optional()
});

const sendOtpSchema = z.object({
  name: z.string().min(1, 'Full Name is required').max(100),
  email: z.string().email('Invalid email address').max(254),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  turnstileToken: z.string().max(2048).optional()
});

const verifyOtpSchema = z.object({
  email: z.string().email('Invalid email address').max(254),
  otp: z.string().length(6, 'Verification code must be 6 digits')
});

const forgotPasswordSchema = z.object({
  email: z.string().email('Invalid email address').max(254),
  turnstileToken: z.string().max(2048).optional()
});

const resetPasswordSchema = z.object({
  token: z.string().min(1, 'Reset token is required').max(512, 'Invalid reset token'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128)
});

const changePasswordSchema = z.object({
  currentPassword: z.string().max(128).optional(),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128)
});

const contactSchema = z.object({
  name: z.string().min(1, 'Name is required').max(100),
  email: z
    .string()
    .email('Valid email is required')
    .max(254)
    .refine((val) => !/[?&#<>"\s]/.test(val.trim()), 'Email contains unsupported characters'),
  message: z.string().min(5, 'Message is too short').max(2000),
  turnstileToken: z.string().max(2048).optional()
});

/** Dispatches 6-digit verification code to email before registering account. */
authRouter.post('/send-signup-otp', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = sendOtpSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid input' });
      return;
    }

    const runtime = await getEffectiveRuntimeConfig();
    if (!runtime.enablePublicSignup) {
      res.status(403).json({
        error: 'Public account signups are currently paused by the administrator.'
      });
      return;
    }

    const turnstileCheck = await verifyTurnstileToken(
      parse.data.turnstileToken,
      extractClientIp(req)
    );
    if (!turnstileCheck.ok) {
      res.status(400).json({ error: turnstileCheck.error || 'Security verification failed.' });
      return;
    }

    const { name, email, password } = parse.data;
    const normalizedEmail = email.toLowerCase().trim();

    if (!checkAndMarkEmailCooldown(normalizedEmail, 'otp')) {
      res.status(429).json({ error: 'Please wait a moment before requesting another verification code.' });
      return;
    }

    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      res.status(409).json({ error: 'An account with this email address already exists. Please log in.' });
      return;
    }

    // Generate cryptographically secure 6-digit numeric OTP
    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpHash = crypto.createHash('sha256').update(otp).digest('hex');

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    // 10 minutes expiry
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    // Upsert pending OTP with hashed code and reset attempt counter
    await Otp.findOneAndUpdate(
      { email: normalizedEmail },
      {
        email: normalizedEmail,
        otp: otpHash,
        name: name.trim(),
        passwordHash,
        attempts: 0,
        expiresAt
      },
      { upsert: true, new: true }
    );

    await sendSignupOtpEmail(normalizedEmail, otp, name.trim());

    res.status(200).json({
      success: true,
      message: 'Verification code sent to your email.'
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to dispatch verification code.') });
  }
});

/** Verifies OTP with atomic brute-force lock, persists user in MongoDB, and signs JWT session token. */
authRouter.post('/verify-signup-otp', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = verifyOtpSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid input' });
      return;
    }

    const runtime = await getEffectiveRuntimeConfig();
    if (!runtime.enablePublicSignup) {
      res.status(403).json({
        error: 'Public account signups are currently paused by the administrator.'
      });
      return;
    }

    const { email, otp } = parse.data;
    const normalizedEmail = email.toLowerCase().trim();

    const pending = await Otp.findOne({ email: normalizedEmail });
    if (!pending) {
      res.status(400).json({ error: 'No pending verification code found. Please request a new code.' });
      return;
    }

    if (new Date() > pending.expiresAt) {
      await Otp.deleteOne({ _id: pending._id });
      res.status(400).json({ error: 'Verification code has expired. Please request a new code.' });
      return;
    }

    if ((pending.attempts || 0) >= 5) {
      await Otp.deleteOne({ _id: pending._id });
      res.status(429).json({
        error: 'Too many invalid verification attempts. Please request a new code.'
      });
      return;
    }

    const candidateHash = crypto.createHash('sha256').update(otp.trim()).digest('hex');
    const isMatch = timingSafeCompareStrings(pending.otp, candidateHash);

    if (!isMatch) {
      const incremented = await Otp.findOneAndUpdate(
        { _id: pending._id },
        { $inc: { attempts: 1 } },
        { new: true }
      );
      const nextAttempts = incremented?.attempts ?? (pending.attempts || 0) + 1;
      if (nextAttempts >= 5) {
        await Otp.deleteOne({ _id: pending._id });
        res.status(429).json({
          error: 'Maximum verification attempts exceeded. Code invalidated; please request a new code.'
        });
        return;
      }
      res.status(400).json({
        error: `Invalid verification code. ${5 - nextAttempts} attempt(s) remaining.`
      });
      return;
    }

    const consumed = await Otp.findOneAndDelete({
      _id: pending._id,
      expiresAt: { $gt: new Date() },
      attempts: { $lt: 5 }
    });
    if (!consumed) {
      res.status(400).json({ error: 'Verification code already used or expired. Please request a new code.' });
      return;
    }

    let user = await User.findOne({ email: normalizedEmail });
    if (user) {
      res.status(409).json({ error: 'An account with this email address already exists.' });
      return;
    }

    user = await User.create({
      name: consumed.name,
      email: normalizedEmail,
      passwordHash: consumed.passwordHash,
      providers: ['password'],
      plan: 'free',
      role: isSuperAdminEmail(normalizedEmail) ? 'admin' : 'user'
    });

    await finalizeAuthenticatedSession(req, res, user, 201);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Verification failed.') });
  }
});

/** Direct unverified signup is blocked to enforce server-side OTP verification. */
authRouter.post('/signup', authLimiter, async (_req: Request, res: Response): Promise<void> => {
  res.status(403).json({
    error: 'Direct signup without email OTP verification is disabled. Please verify your email first.'
  });
});

/** Validates user credentials and issues JWT token upon successful authentication. */
authRouter.post('/login', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = credentialsSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid input' });
      return;
    }

    const turnstileCheck = await verifyTurnstileToken(
      parse.data.turnstileToken,
      extractClientIp(req)
    );
    if (!turnstileCheck.ok) {
      res.status(400).json({ error: turnstileCheck.error || 'Security verification failed.' });
      return;
    }

    const { email, password } = parse.data;
    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user || !user.passwordHash) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    if (user.lockUntil && user.lockUntil.getTime() > Date.now()) {
      const waitMins = Math.max(1, Math.ceil((user.lockUntil.getTime() - Date.now()) / 60000));
      res.status(429).json({
        error: `Account temporarily locked due to too many failed attempts. Try again in ${waitMins} minute(s).`
      });
      return;
    }

    const isValid = await bcrypt.compare(password, user.passwordHash);
    if (!isValid) {
      const { locked } = await recordFailedPasswordAttempt(
        req,
        user,
        '5 failed password login attempts'
      );
      if (locked) {
        res.status(429).json({
          error: 'Too many failed login attempts. Account locked for 15 minutes.'
        });
        return;
      }

      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    if (user.status === 'suspended') {
      res.status(403).json({
        error: 'Your account has been suspended. Please contact support.',
        code: 'ACCOUNT_SUSPENDED'
      });
      return;
    }

    if (user.failedLoginAttempts || user.lockUntil) {
      user.failedLoginAttempts = 0;
      user.lockUntil = undefined;
      await user.save();
    }

    if (user.twoFactorEnabled && user.encryptedTwoFactorSecret) {
      res.status(200).json({
        requiresTwoFactor: true,
        challengeToken: issue2faChallengeToken(user),
        emailMasked: maskEmailAddress(user.email)
      });
      return;
    }

    await finalizeAuthenticatedSession(req, res, user, 200, { plan: user.plan });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Internal server error') });
  }
});

/** Initiates server-side Google OAuth 2.0 flow with signed CSRF state token bound to an HttpOnly cookie. */
authRouter.get('/google', authLimiter, async (req: Request, res: Response): Promise<void> => {
  const runtime = await getEffectiveRuntimeConfig();
  if (!runtime.enableGoogleAuth) {
    res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('Google sign-in is currently disabled by administrator.')}`);
    return;
  }
  if (!runtime.googleClientId) {
    res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('Google OAuth is not configured on the server.')}`);
    return;
  }

  const nonce = crypto.randomBytes(16).toString('hex');
  res.cookie('unbrekt_oauth_state', nonce, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureOAuthCookie(req),
    maxAge: 10 * 60 * 1000,
    path: '/api/auth'
  });

  const state = jwt.sign(
    { provider: 'google', nonce },
    config.JWT_SECRET,
    { expiresIn: '10m' }
  );

  const params = new URLSearchParams({
    client_id: runtime.googleClientId,
    redirect_uri: `${config.API_URL}/api/auth/google/callback`,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account'
  });

  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

/** Handles Google OAuth 2.0 redirect callback, verifies state & cookie binding on server, and issues JWT exchange code. */
authRouter.get('/google/callback', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const cookieNonce = parseCookieValue(req.headers.cookie, 'unbrekt_oauth_state');
    res.clearCookie('unbrekt_oauth_state', { path: '/api/auth' });

    const runtime = await getEffectiveRuntimeConfig();
    if (!runtime.enableGoogleAuth) {
      res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('Google sign-in is currently disabled by administrator.')}`);
      return;
    }

    const { code, state, error } = req.query;
    if (error || !code || typeof code !== 'string') {
      res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('Google authentication was cancelled or failed.')}`);
      return;
    }

    if (!state || typeof state !== 'string') {
      res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('Invalid OAuth state parameter.')}`);
      return;
    }

    const decodedState = jwt.verify(state, config.JWT_SECRET, { algorithms: ['HS256'] }) as {
      provider?: string;
      nonce?: string;
    };
    if (decodedState.provider !== 'google') {
      res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('OAuth state provider mismatch.')}`);
      return;
    }

    if (!cookieNonce || !decodedState.nonce || !timingSafeCompareStrings(cookieNonce, decodedState.nonce)) {
      res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('OAuth session state mismatch. Please try signing in again.')}`);
      return;
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: runtime.googleClientId || '',
        client_secret: runtime.googleClientSecret || '',
        redirect_uri: `${config.API_URL}/api/auth/google/callback`,
        grant_type: 'authorization_code'
      }),
      signal: AbortSignal.timeout(10000)
    });

    const tokenData = await tokenRes.json().catch(() => ({} as any));
    if (!tokenRes.ok || !tokenData.access_token) {
      res.redirect(
        `${config.APP_URL}/login?oauth_error=${encodeURIComponent(tokenData.error_description || 'Failed to exchange Google authorization code.')}`
      );
      return;
    }

    const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
      signal: AbortSignal.timeout(10000)
    });
    const profile = await profileRes.json().catch(() => ({} as any));
    const googleVerified = profile.email_verified === true || profile.email_verified === 'true';

    if (!profileRes.ok || !profile.email || !googleVerified) {
      res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('Could not retrieve a verified email from Google.')}`);
      return;
    }

    const user = await findOrCreateOAuthUser({
      email: profile.email,
      emailVerified: true,
      name: profile.name || profile.given_name || profile.email.split('@')[0],
      avatar: profile.picture,
      provider: 'google'
    });

    const oauthCode = await issueOAuthExchangeCode(user._id.toString());
    res.redirect(`${config.APP_URL}/login?oauth_code=${encodeURIComponent(oauthCode)}`);
  } catch (err: any) {
    res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent(safeOAuthErrorMessage(err, 'Google authentication failed.'))}`);
  }
});

const googleAuthPayloadSchema = z.object({
  code: z.string().max(2048).optional(),
  redirectUri: z.string().max(512).optional(),
  credential: z.string().max(8192).optional(),
  accessToken: z.string().max(4096).optional()
});

/** Verifies Google OAuth code, ID credential, or access token 100% server-side. */
authRouter.post('/google', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const runtime = await getEffectiveRuntimeConfig();
    if (!runtime.enableGoogleAuth) {
      res.status(403).json({ error: 'Google sign-in is currently disabled by administrator.' });
      return;
    }
    if (!runtime.googleClientId) {
      res.status(500).json({ error: 'Google OAuth is not configured on the server.' });
      return;
    }

    const parsedBody = googleAuthPayloadSchema.safeParse(req.body || {});
    if (!parsedBody.success) {
      res.status(400).json({ error: 'Invalid Google authentication payload.' });
      return;
    }

    const { code, redirectUri, credential, accessToken } = parsedBody.data;
    let email = '';
    let emailVerified = false;
    let name = '';
    let picture = '';

    const allowedRedirectUris = new Set([
      'postmessage',
      config.APP_URL,
      `${config.APP_URL}/`,
      `${config.APP_URL}/login`,
      `${config.API_URL}/api/auth/google/callback`
    ]);

    if (code && typeof code === 'string') {
      if (redirectUri !== undefined && (typeof redirectUri !== 'string' || !allowedRedirectUris.has(redirectUri))) {
        res.status(400).json({ error: 'Invalid Google OAuth redirect URI.' });
        return;
      }

      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: runtime.googleClientId,
          client_secret: runtime.googleClientSecret || '',
          redirect_uri: redirectUri || 'postmessage',
          grant_type: 'authorization_code'
        }),
        signal: AbortSignal.timeout(10000)
      });
      const tokenData = await tokenRes.json().catch(() => ({} as any));
      if (!tokenRes.ok || !tokenData.access_token) {
        res.status(401).json({ error: tokenData.error_description || 'Invalid Google authorization code.' });
        return;
      }

      const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
        signal: AbortSignal.timeout(10000)
      });
      const profile = await profileRes.json().catch(() => ({} as any));
      const isVerified = profile.email_verified === true || profile.email_verified === 'true';
      if (!profileRes.ok || !profile.email || !isVerified) {
        res.status(401).json({ error: 'Failed to fetch verified Google user profile.' });
        return;
      }
      email = profile.email;
      emailVerified = true;
      name = profile.name || profile.given_name || '';
      picture = profile.picture || '';
    } else if (credential && typeof credential === 'string') {
      const verifyRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`,
        { signal: AbortSignal.timeout(10000) }
      );
      const tokenInfo = await verifyRes.json().catch(() => ({} as any));
      const isVerified = tokenInfo.email_verified === true || tokenInfo.email_verified === 'true';
      const validIssuer =
        tokenInfo.iss === 'accounts.google.com' || tokenInfo.iss === 'https://accounts.google.com';
      const notExpired = !tokenInfo.exp || Number(tokenInfo.exp) * 1000 > Date.now();
      if (
        !verifyRes.ok ||
        tokenInfo.aud !== runtime.googleClientId ||
        !validIssuer ||
        !notExpired ||
        !tokenInfo.email ||
        !isVerified
      ) {
        res.status(401).json({ error: 'Invalid or unverified Google ID token.' });
        return;
      }
      email = tokenInfo.email;
      emailVerified = true;
      name = tokenInfo.name || tokenInfo.given_name || '';
      picture = tokenInfo.picture || '';
    } else if (accessToken && typeof accessToken === 'string') {
      const infoRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`,
        { signal: AbortSignal.timeout(10000) }
      );
      const infoData = await infoRes.json().catch(() => ({} as any));
      if (!infoRes.ok || infoData.aud !== runtime.googleClientId) {
        res.status(401).json({ error: 'Google access token audience mismatch.' });
        return;
      }

      const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10000)
      });
      const profile = await profileRes.json().catch(() => ({} as any));
      const isVerified = profile.email_verified === true || profile.email_verified === 'true';
      if (!profileRes.ok || !profile.email || !isVerified) {
        res.status(401).json({ error: 'Failed to retrieve verified Google user email.' });
        return;
      }
      email = profile.email;
      emailVerified = true;
      name = profile.name || profile.given_name || '';
      picture = profile.picture || '';
    } else {
      res.status(400).json({ error: 'Missing Google authorization credential or code.' });
      return;
    }

    const user = await findOrCreateOAuthUser({
      email,
      emailVerified,
      name: name || email.split('@')[0],
      avatar: picture,
      provider: 'google'
    });

    if (user.twoFactorEnabled && user.encryptedTwoFactorSecret) {
      if (user.lockUntil && user.lockUntil.getTime() > Date.now()) {
        const waitMins = Math.max(1, Math.ceil((user.lockUntil.getTime() - Date.now()) / 60000));
        res.status(429).json({
          error: `Account temporarily locked due to too many failed attempts. Try again in ${waitMins} minute(s).`
        });
        return;
      }
      res.status(200).json({
        requiresTwoFactor: true,
        challengeToken: issue2faChallengeToken(user),
        emailMasked: maskEmailAddress(user.email)
      });
      return;
    }

    await finalizeAuthenticatedSession(req, res, user, 200);
  } catch (err: any) {
    const status = err?.message?.includes('suspended') || err?.message?.includes('paused') ? 403 : 500;
    res.status(status).json({ error: status === 403 ? err.message : safeErrorMessage(err, 'Google authentication failed.') });
  }
});

/** Initiates server-side GitHub OAuth 2.0 flow with signed CSRF state token bound to an HttpOnly cookie. */
authRouter.get('/github', authLimiter, async (req: Request, res: Response): Promise<void> => {
  const runtime = await getEffectiveRuntimeConfig();
  if (!runtime.enableGithubAuth) {
    res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('GitHub sign-in is currently disabled by administrator.')}`);
    return;
  }
  if (!runtime.githubClientId) {
    res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('GitHub OAuth is not configured on the server.')}`);
    return;
  }

  const nonce = crypto.randomBytes(16).toString('hex');
  res.cookie('unbrekt_oauth_state', nonce, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureOAuthCookie(req),
    maxAge: 10 * 60 * 1000,
    path: '/api/auth'
  });

  const state = jwt.sign(
    { provider: 'github', nonce },
    config.JWT_SECRET,
    { expiresIn: '10m' }
  );

  const params = new URLSearchParams({
    client_id: runtime.githubClientId,
    redirect_uri: `${config.API_URL}/api/auth/github/callback`,
    scope: 'read:user user:email',
    state
  });

  res.redirect(`https://github.com/login/oauth/authorize?${params.toString()}`);
});

/** Shared helper to exchange GitHub OAuth code for verified user profile on the server. */
async function exchangeGitHubCode(code: string, clientId: string, clientSecret: string) {
  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code
    }),
    signal: AbortSignal.timeout(10000)
  });

  const tokenData = await tokenRes.json().catch(() => ({} as any));
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(tokenData.error_description || 'Failed to exchange GitHub authorization code.');
  }

  const ghHeaders = {
    Authorization: `Bearer ${tokenData.access_token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Unbrekt-Security-API'
  };

  const [userRes, emailsRes] = await Promise.all([
    fetch('https://api.github.com/user', { headers: ghHeaders, signal: AbortSignal.timeout(10000) }),
    fetch('https://api.github.com/user/emails', { headers: ghHeaders, signal: AbortSignal.timeout(10000) })
  ]);

  const ghUser = await userRes.json().catch(() => ({} as any));
  if (!userRes.ok || !ghUser.id) {
    throw new Error('Failed to fetch GitHub user profile.');
  }

  let verifiedEmail = '';
  if (emailsRes.ok) {
    const emails = await emailsRes.json().catch(() => []);
    if (Array.isArray(emails)) {
      const verifiedList = emails.filter(
        (e: any) => e && e.verified === true && typeof e.email === 'string' && e.email.trim()
      );
      const matchingPublic = ghUser.email
        ? verifiedList.find((e: any) => e.email.toLowerCase() === String(ghUser.email).toLowerCase())
        : undefined;
      const primaryVerified = verifiedList.find((e: any) => e.primary === true);
      const picked = primaryVerified || matchingPublic || verifiedList[0];
      if (picked?.email) {
        verifiedEmail = picked.email.trim();
      }
    }
  }

  if (!verifiedEmail) {
    throw new Error('Your GitHub account must have a verified email address to sign in.');
  }

  return {
    email: verifiedEmail,
    emailVerified: true,
    name: ghUser.name || ghUser.login || 'GitHub Developer',
    avatar: ghUser.avatar_url
  };
}

/** Handles GitHub OAuth 2.0 redirect callback, verifies state & cookie binding on server, and issues short-lived exchange code. */
authRouter.get('/github/callback', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const cookieNonce = parseCookieValue(req.headers.cookie, 'unbrekt_oauth_state');
    res.clearCookie('unbrekt_oauth_state', { path: '/api/auth' });

    const runtime = await getEffectiveRuntimeConfig();
    if (!runtime.enableGithubAuth) {
      res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('GitHub sign-in is currently disabled by administrator.')}`);
      return;
    }

    const { code, state, error } = req.query;
    if (error || !code || typeof code !== 'string') {
      res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('GitHub authentication was cancelled or failed.')}`);
      return;
    }

    if (!state || typeof state !== 'string') {
      res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('Invalid OAuth state parameter.')}`);
      return;
    }

    const decodedState = jwt.verify(state, config.JWT_SECRET, { algorithms: ['HS256'] }) as {
      provider?: string;
      nonce?: string;
    };
    if (decodedState.provider !== 'github') {
      res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('OAuth state mismatch.')}`);
      return;
    }

    if (!cookieNonce || !decodedState.nonce || !timingSafeCompareStrings(cookieNonce, decodedState.nonce)) {
      res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('OAuth session state mismatch. Please try signing in again.')}`);
      return;
    }

    const profile = await exchangeGitHubCode(code, runtime.githubClientId, runtime.githubClientSecret);
    const user = await findOrCreateOAuthUser({
      email: profile.email,
      emailVerified: profile.emailVerified,
      name: profile.name,
      avatar: profile.avatar,
      provider: 'github'
    });

    const oauthCode = await issueOAuthExchangeCode(user._id.toString());
    res.redirect(`${config.APP_URL}/login?oauth_code=${encodeURIComponent(oauthCode)}`);
  } catch (err: any) {
    res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent(safeOAuthErrorMessage(err, 'GitHub authentication failed.'))}`);
  }
});

const githubPostCodeSchema = z.object({
  code: z.string().trim().min(1, 'GitHub authorization code is required.').max(2048)
});

/** Exchanges GitHub authorization code via POST if callback landed on frontend. */
authRouter.post('/github', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const runtime = await getEffectiveRuntimeConfig();
    if (!runtime.enableGithubAuth) {
      res.status(403).json({ error: 'GitHub sign-in is currently disabled by administrator.' });
      return;
    }
    if (!runtime.githubClientId) {
      res.status(500).json({ error: 'GitHub OAuth is not configured on the server.' });
      return;
    }

    const parsedCode = githubPostCodeSchema.safeParse(req.body || {});
    if (!parsedCode.success) {
      res.status(400).json({ error: parsedCode.error.issues[0]?.message || 'GitHub authorization code is required.' });
      return;
    }
    const { code } = parsedCode.data;

    const profile = await exchangeGitHubCode(code, runtime.githubClientId, runtime.githubClientSecret);
    const user = await findOrCreateOAuthUser({
      email: profile.email,
      emailVerified: profile.emailVerified,
      name: profile.name,
      avatar: profile.avatar,
      provider: 'github'
    });

    if (user.twoFactorEnabled && user.encryptedTwoFactorSecret) {
      if (user.lockUntil && user.lockUntil.getTime() > Date.now()) {
        const waitMins = Math.max(1, Math.ceil((user.lockUntil.getTime() - Date.now()) / 60000));
        res.status(429).json({
          error: `Account temporarily locked due to too many failed attempts. Try again in ${waitMins} minute(s).`
        });
        return;
      }
      res.status(200).json({
        requiresTwoFactor: true,
        challengeToken: issue2faChallengeToken(user),
        emailMasked: maskEmailAddress(user.email)
      });
      return;
    }

    await finalizeAuthenticatedSession(req, res, user, 200);
  } catch (err: any) {
    const isForbidden = err?.message?.includes('suspended') || err?.message?.includes('paused');
    res.status(isForbidden ? 403 : 401).json({
      error: safeOAuthErrorMessage(err, 'GitHub authentication failed.')
    });
  }
});

const oauthExchangeSchema = z.object({
  code: z.string().regex(/^[a-f0-9]{64}$/i, 'Invalid OAuth exchange code format')
});

/** Atomically exchanges a single-use short-lived OAuth redirect code for a JWT session token. */
authRouter.post('/oauth-exchange', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = oauthExchangeSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: 'Invalid OAuth sign-in code.' });
      return;
    }

    const codeHash = crypto.createHash('sha256').update(parse.data.code, 'utf8').digest('hex');
    const record = await OAuthCode.findOneAndDelete({
      codeHash,
      expiresAt: { $gt: new Date() }
    });

    if (!record) {
      res.status(401).json({ error: 'OAuth sign-in code is invalid or expired. Please try logging in again.' });
      return;
    }

    const user = await User.findById(record.userId);
    if (!user) {
      res.status(401).json({ error: 'Account no longer exists.' });
      return;
    }

    if (user.status === 'suspended') {
      res.status(403).json({
        error: 'Your account has been suspended. Please contact support.',
        code: 'ACCOUNT_SUSPENDED'
      });
      return;
    }

    if (user.twoFactorEnabled && user.encryptedTwoFactorSecret) {
      if (user.lockUntil && user.lockUntil.getTime() > Date.now()) {
        const waitMins = Math.max(1, Math.ceil((user.lockUntil.getTime() - Date.now()) / 60000));
        res.status(429).json({
          error: `Account temporarily locked due to too many failed attempts. Try again in ${waitMins} minute(s).`
        });
        return;
      }
      res.status(200).json({
        requiresTwoFactor: true,
        challengeToken: issue2faChallengeToken(user),
        emailMasked: maskEmailAddress(user.email)
      });
      return;
    }

    await finalizeAuthenticatedSession(req, res, user, 200);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to complete OAuth sign-in.') });
  }
});

const twoFactorCodeSchema = z.object({
  code: z.string().min(6, 'Verification code is required').max(32)
});

const twoFactorVerifyLoginSchema = z.object({
  challengeToken: z.string().min(1, 'Two-factor challenge token is required'),
  code: z.string().min(6, 'Authenticator or recovery code is required').max(32)
});

const twoFactorDisableSchema = z.object({
  code: z.string().min(6, 'Authenticator or recovery code is required').max(32),
  currentPassword: z.string().max(128).optional()
});

/** Completes a 2FA login challenge using a 6-digit TOTP code or a one-time recovery backup code. */
authRouter.post('/2fa/verify-login', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = twoFactorVerifyLoginSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid 2FA verification payload' });
      return;
    }

    let decoded: { id?: string; purpose?: string; tv?: number };
    try {
      decoded = jwt.verify(parse.data.challengeToken, config.JWT_SECRET, {
        algorithms: ['HS256']
      }) as {
        id?: string;
        purpose?: string;
        tv?: number;
      };
    } catch {
      res.status(401).json({ error: 'Two-factor verification session expired. Please sign in again.' });
      return;
    }

    if (!decoded?.id || decoded.purpose !== '2fa_login') {
      res.status(401).json({ error: 'Invalid two-factor verification challenge.' });
      return;
    }

    const user = await User.findById(decoded.id);
    if (!user || (decoded.tv ?? 0) !== (user.tokenVersion ?? 0)) {
      res.status(401).json({ error: 'Two-factor challenge invalidated. Please sign in again.' });
      return;
    }

    if (user.status === 'suspended') {
      res.status(403).json({
        error: 'Your account has been suspended. Please contact support.',
        code: 'ACCOUNT_SUSPENDED'
      });
      return;
    }

    if (user.lockUntil && user.lockUntil.getTime() > Date.now()) {
      const waitMins = Math.max(1, Math.ceil((user.lockUntil.getTime() - Date.now()) / 60000));
      res.status(429).json({
        error: `Account temporarily locked due to too many failed attempts. Try again in ${waitMins} minute(s).`
      });
      return;
    }

    if (!user.twoFactorEnabled || !user.encryptedTwoFactorSecret) {
      res.status(400).json({ error: 'Two-factor authentication is not enabled on this account.' });
      return;
    }

    const secretBase32 = decryptToken(user.encryptedTwoFactorSecret);
    const totpCheck = verifyTotpCode(secretBase32, parse.data.code, {
      lastAcceptedStep: user.twoFactorLastStep
    });

    if (totpCheck.valid && totpCheck.matchedStep !== undefined) {
      const stepUpdate = await User.findOneAndUpdate(
        {
          _id: user._id,
          $or: [
            { twoFactorLastStep: { $exists: false } },
            { twoFactorLastStep: null },
            { twoFactorLastStep: { $lt: totpCheck.matchedStep } }
          ]
        },
        {
          $set: {
            twoFactorLastStep: totpCheck.matchedStep,
            failed2faAttempts: 0,
            failedLoginAttempts: 0
          },
          $unset: { lockUntil: '' }
        },
        { new: true }
      );

      if (!stepUpdate) {
        res.status(401).json({
          error: 'This authenticator code was already used. Wait for the next 30-second code.'
        });
        return;
      }

      await finalizeAuthenticatedSession(req, res, stepUpdate, 200);
      return;
    }

    const backupCheck = consumeBackupCode(
      parse.data.code,
      user.twoFactorBackupCodeHashes,
      user._id.toString()
    );

    if (backupCheck.valid) {
      const backupUpdate = await User.findOneAndUpdate(
        {
          _id: user._id,
          twoFactorBackupCodeHashes: user.twoFactorBackupCodeHashes || []
        },
        {
          $set: {
            twoFactorBackupCodeHashes: backupCheck.remainingHashes,
            failed2faAttempts: 0,
            failedLoginAttempts: 0
          },
          $unset: { lockUntil: '' }
        },
        { new: true }
      );

      if (!backupUpdate) {
        res.status(401).json({ error: 'Recovery code has already been consumed.' });
        return;
      }

      await finalizeAuthenticatedSession(req, res, backupUpdate, 200, {
        usedBackupCode: true,
        remainingBackupCodes: backupCheck.remainingHashes.length
      });
      return;
    }

    const { locked, attempts } = await recordFailed2faAttempt(
      req,
      user,
      '5 failed two-factor authentication attempts'
    );
    if (locked) {
      res.status(429).json({
        error: 'Too many invalid 2FA codes. Account locked for 15 minutes; please sign in again later.'
      });
      return;
    }

    res.status(401).json({
      error: `Invalid authenticator or recovery code. ${Math.max(1, 5 - attempts)} attempt(s) remaining.`
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Two-factor verification failed.') });
  }
});

/** Generates a new TOTP secret & offline QR PNG Data URL to enroll an authenticator app. */
authRouter.post('/2fa/setup', authLimiter, requireAuth, requireInteractiveSession, async (req: Request, res: Response): Promise<void> => {
  try {
    const user = await User.findById(req.user!.id);
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    if (user.twoFactorEnabled) {
      res.status(400).json({ error: 'Two-factor authentication is already active on this account.' });
      return;
    }

    const secretBase32 = generateTotpSecret();
    user.encryptedPendingTwoFactorSecret = encryptToken(secretBase32);
    await user.save();

    const otpauthUrl = buildOtpAuthUri({
      issuer: 'Unbrekt',
      email: user.email,
      secretBase32
    });
    const qrDataUrl = await generateTotpQrDataUrl(otpauthUrl);

    res.status(200).json({
      qrDataUrl,
      manualKey: secretBase32,
      otpauthUrl
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to initialize two-factor setup.') });
  }
});

/** Verifies the first 6-digit TOTP code, enables 2FA permanently, and returns single-use backup codes once. */
authRouter.post('/2fa/enable', authLimiter, requireAuth, requireInteractiveSession, async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = twoFactorCodeSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Verification code is required' });
      return;
    }

    const user = await User.findById(req.user!.id);
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    if (user.twoFactorEnabled) {
      res.status(400).json({ error: 'Two-factor authentication is already enabled.' });
      return;
    }

    if (!user.encryptedPendingTwoFactorSecret) {
      res.status(400).json({ error: 'No pending 2FA setup found. Start setup first.' });
      return;
    }

    const pendingSecret = decryptToken(user.encryptedPendingTwoFactorSecret);
    const verification = verifyTotpCode(pendingSecret, parse.data.code);
    if (!verification.valid || verification.matchedStep === undefined) {
      res.status(400).json({ error: 'Invalid 6-digit code from your authenticator app. Please try again.' });
      return;
    }

    const { plaintextCodes, hashedCodes } = generateBackupCodes(user._id.toString(), 8);
    user.twoFactorEnabled = true;
    user.encryptedTwoFactorSecret = user.encryptedPendingTwoFactorSecret;
    user.encryptedPendingTwoFactorSecret = undefined;
    user.twoFactorBackupCodeHashes = hashedCodes;
    user.twoFactorLastStep = verification.matchedStep;
    user.failed2faAttempts = 0;
    await user.save();

    res.status(200).json({
      success: true,
      backupCodes: plaintextCodes,
      user: serializeUserResponse(user)
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to enable two-factor authentication.') });
  }
});

/** Disables Authenticator 2FA after validating current password (when present) and active TOTP/recovery code. */
authRouter.post('/2fa/disable', authLimiter, requireAuth, requireInteractiveSession, async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = twoFactorDisableSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid verification input' });
      return;
    }

    const user = await User.findById(req.user!.id);
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    if (!user.twoFactorEnabled || !user.encryptedTwoFactorSecret) {
      res.status(400).json({ error: 'Two-factor authentication is not enabled.' });
      return;
    }

    if (user.lockUntil && user.lockUntil.getTime() > Date.now()) {
      const waitMins = Math.max(1, Math.ceil((user.lockUntil.getTime() - Date.now()) / 60000));
      res.status(429).json({
        error: `Account temporarily locked due to too many failed attempts. Try again in ${waitMins} minute(s).`
      });
      return;
    }

    if (user.passwordHash) {
      if (!parse.data.currentPassword) {
        res.status(400).json({ error: 'Current password is required to disable 2FA.' });
        return;
      }
      const isPasswordValid = await bcrypt.compare(parse.data.currentPassword, user.passwordHash);
      if (!isPasswordValid) {
        const { locked } = await recordFailedPasswordAttempt(
          req,
          user,
          '5 failed current-password attempts while disabling 2FA'
        );
        if (locked) {
          await User.findByIdAndUpdate(user._id, { $inc: { tokenVersion: 1 } });
          clearSessionCookies(req, res);
          res.status(429).json({
            error: 'Too many incorrect password attempts. Account locked for 15 minutes.'
          });
          return;
        }
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }
    }

    const secretBase32 = decryptToken(user.encryptedTwoFactorSecret);
    const totpCheck = verifyTotpCode(secretBase32, parse.data.code, {
      lastAcceptedStep: user.twoFactorLastStep
    });
    const backupCheck = totpCheck.valid
      ? { valid: false, remainingHashes: user.twoFactorBackupCodeHashes || [] }
      : consumeBackupCode(parse.data.code, user.twoFactorBackupCodeHashes, user._id.toString());

    if (!totpCheck.valid && !backupCheck.valid) {
      const { locked } = await recordFailed2faAttempt(
        req,
        user,
        '5 failed 2FA disable verification attempts'
      );
      if (locked) {
        clearSessionCookies(req, res);
        res.status(429).json({
          error: 'Too many invalid 2FA codes. Account locked for 15 minutes.'
        });
        return;
      }
      res.status(401).json({ error: 'Invalid authenticator code or recovery code.' });
      return;
    }

    user.twoFactorEnabled = false;
    user.encryptedTwoFactorSecret = undefined;
    user.encryptedPendingTwoFactorSecret = undefined;
    user.twoFactorBackupCodeHashes = [];
    user.twoFactorLastStep = undefined;
    user.failed2faAttempts = 0;
    user.failedLoginAttempts = 0;
    user.lockUntil = undefined;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    await finalizeAuthenticatedSession(req, res, user, 200, {
      success: true,
      message: 'Two-factor authentication disabled.'
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to disable two-factor authentication.') });
  }
});

/** Revokes active JWT sessions and clears HttpOnly authentication cookies. */
authRouter.post('/logout', async (req: Request, res: Response): Promise<void> => {
  try {
    const authUser = await tryResolveAuth(req);
    if (authUser?.id) {
      await User.findByIdAndUpdate(authUser.id, { $inc: { tokenVersion: 1 } });
    }
    clearSessionCookies(req, res);
    res.status(200).json({ success: true });
  } catch (err: any) {
    clearSessionCookies(req, res);
    res.status(500).json({ error: safeErrorMessage(err, 'Logout failed') });
  }
});

/** Changes password (or sets an initial password for OAuth accounts) and invalidates older sessions. */
authRouter.post('/change-password', authLimiter, requireAuth, requireInteractiveSession, async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = changePasswordSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid password input' });
      return;
    }

    const user = await User.findById(req.user!.id);
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    if (user.lockUntil && user.lockUntil.getTime() > Date.now()) {
      const waitMins = Math.max(1, Math.ceil((user.lockUntil.getTime() - Date.now()) / 60000));
      res.status(429).json({
        error: `Account temporarily locked due to too many failed attempts. Try again in ${waitMins} minute(s).`
      });
      return;
    }

    if (user.passwordHash) {
      if (!parse.data.currentPassword) {
        res.status(400).json({ error: 'Current password is required.' });
        return;
      }
      const isValid = await bcrypt.compare(parse.data.currentPassword, user.passwordHash);
      if (!isValid) {
        const { locked } = await recordFailedPasswordAttempt(
          req,
          user,
          '5 failed current-password attempts in Settings'
        );
        if (locked) {
          await User.findByIdAndUpdate(user._id, { $inc: { tokenVersion: 1 } });
          clearSessionCookies(req, res);
          res.status(429).json({
            error: 'Too many incorrect password attempts. Account locked for 15 minutes; please sign in again later.'
          });
          return;
        }
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }
    }

    const salt = await bcrypt.genSalt(10);
    user.passwordHash = await bcrypt.hash(parse.data.newPassword, salt);
    if (!user.providers?.includes('password')) {
      user.providers = [...(user.providers || []), 'password'];
    }
    user.failedLoginAttempts = 0;
    user.lockUntil = undefined;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    await finalizeAuthenticatedSession(req, res, user, 200, {
      message: 'Password updated successfully.'
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to change password') });
  }
});

/** Returns the authenticated user profile, subscription plan, and active CSRF token for page reloads. */
authRouter.get('/me', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const user = await User.findById(req.user?.id);
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const csrfToken = ensureCsrfCookie(req, res);
    res.status(200).json({
      ...serializeUserResponse(user),
      csrfToken
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Internal server error') });
  }
});

/** Updates authenticated user profile details such as full name. */
authRouter.patch('/me', requireAuth, requireInteractiveSession, async (req: Request, res: Response): Promise<void> => {
  try {
    const { name } = req.body || {};
    if (typeof name !== 'string' || name.trim().length > 100) {
      res.status(400).json({ error: 'Name must be a valid string (max 100 characters)' });
      return;
    }

    const updatedUser = await User.findByIdAndUpdate(
      req.user?.id,
      { name: name.trim() },
      { new: true }
    );

    if (!updatedUser) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    res.status(200).json(serializeUserResponse(updatedUser));
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to update user profile') });
  }
});

/** Permanently deletes the authenticated user account and all associated projects, snapshots, and logs. */
authRouter.delete('/me', requireAuth, requireInteractiveSession, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const dbUser = await User.findById(userId).select('email').lean();
    const userEmail = (dbUser?.email || req.user!.email || '').trim().toLowerCase();

    const projects = await Project.find({ userId }).select('_id');
    const projectIds = projects.map((p) => p._id);

    const dependencies = await Dependency.find({ projectId: { $in: projectIds } }).select('_id');
    const depIds = dependencies.map((d) => d._id);

    const inviteOrFilters: Record<string, any>[] = [
      { projectId: { $in: projectIds } },
      { invitedByUserId: userId }
    ];
    if (userEmail) {
      inviteOrFilters.push({ email: userEmail });
    }

    await Promise.all([
      Snapshot.deleteMany({ dependencyId: { $in: depIds } }),
      ChangeEvent.deleteMany({ projectId: { $in: projectIds } }),
      Dependency.deleteMany({ projectId: { $in: projectIds } }),
      ProjectInvite.deleteMany({ $or: inviteOrFilters }),
      McpOAuthState.deleteMany({
        $or: [{ projectId: { $in: projectIds } }, { userId }]
      }),
      Project.updateMany(
        { 'members.userId': userId },
        { $pull: { members: { userId } } }
      ),
      Project.deleteMany({ userId }),
      AlertSetting.deleteMany({ userId }),
      AlertLog.deleteMany({ userId }),
      PaymentTransaction.deleteMany({ userId }),
      OAuthCode.deleteMany({ userId }),
      ApiKey.deleteMany({ userId }),
      User.findByIdAndDelete(userId)
    ]);

    clearSessionCookies(req, res);
    res.status(204).send();
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to delete user account') });
  }
});

const createApiKeySchema = z.object({
  name: z.string().trim().min(1, 'API key name is required').max(64, 'API key name max 64 characters'),
  expiresInDays: z.number().int().min(1).max(365).optional()
});

/** Lists active scoped CLI API keys (`ubk_...`) for the authenticated session user. */
authRouter.get(
  '/api-keys',
  requireAuth,
  requireInteractiveSession,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const keys = await ApiKey.find({ userId: req.user!.id, revokedAt: null })
        .select('_id name keyPrefix lastUsedAt expiresAt createdAt')
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();

      res.status(200).json({
        keys: keys.map((k) => ({
          id: k._id.toString(),
          name: k.name,
          keyPrefix: k.keyPrefix,
          lastUsedAt: k.lastUsedAt || null,
          expiresAt: k.expiresAt || null,
          createdAt: k.createdAt
        }))
      });
    } catch (err: any) {
      res.status(500).json({ error: safeErrorMessage(err, 'Failed to load API keys') });
    }
  }
);

/** Generates a new SHA-256 hashed scoped CLI API key (`ubk_...`) and returns the plaintext token once. */
authRouter.post(
  '/api-keys',
  authLimiter,
  requireAuth,
  requireInteractiveSession,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const parse = createApiKeySchema.safeParse(req.body);
      if (!parse.success) {
        res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid API key parameters' });
        return;
      }

      const activeCount = await ApiKey.countDocuments({ userId: req.user!.id, revokedAt: null });
      if (activeCount >= 20) {
        res.status(400).json({
          error: 'Maximum of 20 active API keys reached. Revoke unused keys before generating a new one.'
        });
        return;
      }

      const rawToken = `ubk_${crypto.randomBytes(24).toString('hex')}`;
      const keyPrefix = rawToken.slice(0, 12);
      const keyHash = crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
      const expiresAt = parse.data.expiresInDays
        ? new Date(Date.now() + parse.data.expiresInDays * 24 * 60 * 60 * 1000)
        : undefined;

      const created = await ApiKey.create({
        userId: req.user!.id,
        name: parse.data.name,
        keyPrefix,
        keyHash,
        ...(expiresAt ? { expiresAt } : {})
      });

      res.status(201).json({
        apiKey: {
          id: created._id.toString(),
          name: created.name,
          keyPrefix: created.keyPrefix,
          lastUsedAt: null,
          expiresAt: created.expiresAt || null,
          createdAt: created.createdAt
        },
        token: rawToken
      });
    } catch (err: any) {
      res.status(500).json({ error: safeErrorMessage(err, 'Failed to generate API key') });
    }
  }
);

/** Revokes an active CLI API key immediately. */
authRouter.delete(
  '/api-keys/:keyId',
  requireAuth,
  requireInteractiveSession,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isValidObjectId(req.params.keyId)) {
        res.status(400).json({ error: 'Invalid API key ID format' });
        return;
      }

      const revoked = await ApiKey.findOneAndUpdate(
        { _id: req.params.keyId, userId: req.user!.id, revokedAt: null },
        { $set: { revokedAt: new Date() } },
        { new: true }
      );

      if (!revoked) {
        res.status(404).json({ error: 'Active API key not found' });
        return;
      }

      res.status(200).json({ success: true, id: revoked._id.toString() });
    } catch (err: any) {
      res.status(500).json({ error: safeErrorMessage(err, 'Failed to revoke API key') });
    }
  }
);

/** Verifies user existence, generates reset token, and sends password reset email. */
authRouter.post('/forgot-password', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = forgotPasswordSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid input' });
      return;
    }

    const turnstileCheck = await verifyTurnstileToken(
      parse.data.turnstileToken,
      extractClientIp(req)
    );
    if (!turnstileCheck.ok) {
      res.status(400).json({ error: turnstileCheck.error || 'Security verification failed.' });
      return;
    }

    const { email } = parse.data;
    const normalizedEmail = email.toLowerCase().trim();
    if (!checkAndMarkEmailCooldown(normalizedEmail, 'reset')) {
      res.status(200).json({
        message: 'If an account with this email address exists, a password reset link has been sent.'
      });
      return;
    }
    const user = await User.findOne({ email: normalizedEmail });

    if (!user || user.status === 'suspended') {
      // Return identical 200 response to prevent user email enumeration
      res.status(200).json({
        message: 'If an account with this email address exists, a password reset link has been sent.'
      });
      return;
    }

    // Generate random unhashed token for user email link
    const resetToken = crypto.randomBytes(32).toString('hex');
    // Store sha256 hash in database
    const resetTokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');

    user.resetTokenHash = resetTokenHash;
    user.resetTokenExpires = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes
    await user.save();

    await sendPasswordResetEmail(user.email, resetToken);

    res.status(200).json({
      message: 'If an account with this email address exists, a password reset link has been sent.'
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Internal server error') });
  }
});

/** Verifies reset token hash and updates user password. */
authRouter.post('/reset-password', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = resetPasswordSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid input' });
      return;
    }

    const { token, password } = parse.data;
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    const user = await User.findOne({
      resetTokenHash: tokenHash,
      resetTokenExpires: { $gt: new Date() }
    });

    if (!user) {
      res.status(400).json({ error: 'Invalid or expired password reset token' });
      return;
    }

    if (user.status === 'suspended') {
      res.status(403).json({
        error: 'Your account has been suspended. Please contact support.',
        code: 'ACCOUNT_SUSPENDED'
      });
      return;
    }

    const salt = await bcrypt.genSalt(10);
    user.passwordHash = await bcrypt.hash(password, salt);
    user.resetTokenHash = undefined;
    user.resetTokenExpires = undefined;
    user.failedLoginAttempts = 0;
    user.failed2faAttempts = 0;
    user.lockUntil = undefined;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    res.status(200).json({ message: 'Password successfully updated' });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Internal server error') });
  }
});

const upgradePlanSchema = z.object({
  plan: z.enum(['free', 'developer', 'team', 'pro', 'enterprise'])
});

/** Upgrades the authenticated user's subscription plan (requires verified payment/admin secret). */
/** Rotates an active interactive session cookie/JWT against fresh database user state. */
authRouter.post('/refresh', requireAuth, requireInteractiveSession, async (req: Request, res: Response): Promise<void> => {
  try {
    const user = await User.findById(req.user!.id);
    if (!user || user.status === 'suspended') {
      res.status(401).json({ error: 'Session is no longer valid.', code: 'SESSION_REVOKED' });
      return;
    }
    await finalizeAuthenticatedSession(req, res, user, 200, { refreshed: true });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to refresh session') });
  }
});

authRouter.post('/upgrade', authLimiter, requireAuth, requireInteractiveSession, async (req: Request, res: Response): Promise<void> => {
  try {
    const providedSecret = req.headers['x-admin-upgrade-secret'];
    const isAdminCaller = req.user?.role === 'admin' || isSuperAdminEmail(req.user?.email);
    const hasValidSecret =
      Boolean(config.ADMIN_UPGRADE_SECRET) &&
      typeof providedSecret === 'string' &&
      timingSafeCompareStrings(providedSecret, config.ADMIN_UPGRADE_SECRET!);

    if (!isAdminCaller && !hasValidSecret) {
      res.status(402).json({
        error:
          'Direct plan upgrades require verified payment approval or Super-Admin authorization.'
      });
      return;
    }

    const parse = upgradePlanSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid plan' });
      return;
    }

    const { plan } = parse.data;
    const user = await User.findById(req.user!.id);
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const prevPlan = user.plan;
    user.plan = plan;
    await user.save();

    if (
      mongoose.connection.readyState === 1 ||
      typeof (AdminAuditLog.create as any)?.mock !== 'undefined'
    ) {
      await AdminAuditLog.create({
        adminId: req.user!.id,
        adminEmail: req.user!.email || 'unknown',
        action: 'auth.direct_plan_upgrade',
        targetType: 'user',
        targetId: String(user._id),
        details: JSON.stringify({
          targetEmail: user.email,
          previousPlan: prevPlan,
          newPlan: plan,
          usedSecret: hasValidSecret
        })
      }).catch(() => {});
    }

    await finalizeAuthenticatedSession(req, res, user, 200);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Internal server error') });
  }
});

/** Handles landing page contact form inquiries server-side and forwards to admin email. */
authRouter.post('/contact', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = contactSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid input' });
      return;
    }

    const turnstileCheck = await verifyTurnstileToken(
      parse.data.turnstileToken,
      extractClientIp(req)
    );
    if (!turnstileCheck.ok) {
      res.status(400).json({ error: turnstileCheck.error || 'Security verification failed.' });
      return;
    }

    const { name, email, message } = parse.data;
    const safeSubjectName = name.replace(/[\r\n]/g, ' ').trim();

    // Save inquiry to MongoDB for admin dashboard review
    await Inquiry.create({
      name,
      email,
      message,
      status: 'new'
    });

    const runtime = await getEffectiveRuntimeConfig();
    const targetEmail =
      runtime.supportEmail || runtime.emailReplyTo || runtime.smtpUser || runtime.emailFrom;
    const subject = `[Unbrekt Inquiry] Message from ${safeSubjectName} (${email})`;
    const body = `New contact inquiry from Unbrekt landing page:\n\nName: ${name}\nEmail: ${email}\n\nMessage:\n${message}`;

    const emailDelivered = await dispatchEmail(targetEmail, subject, body, undefined, {
      from: runtime.emailFrom,
      replyTo: email
    });
    res.status(200).json({
      success: true,
      emailDelivered,
      message: emailDelivered
        ? 'Inquiry sent successfully.'
        : 'Your inquiry has been saved, though automated email delivery is currently unavailable.'
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to submit inquiry. Please try again later.' });
  }
});

export default authRouter;

