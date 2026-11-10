import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { User } from '../models/User.js';
import { Otp } from '../models/Otp.js';
import { Inquiry } from '../models/Inquiry.js';
import { Project } from '../models/Project.js';
import { Dependency } from '../models/Dependency.js';
import { Snapshot } from '../models/Snapshot.js';
import { ChangeEvent } from '../models/ChangeEvent.js';
import { AlertSetting } from '../models/AlertSetting.js';
import { AlertLog } from '../models/AlertLog.js';
import { config, isSuperAdminEmail } from '../config.js';
import { requireAuth } from '../middleware/auth.js';
import {
  dispatchEmail,
  sendPasswordResetEmail,
  sendSignupOtpEmail
} from '../services/notify.js';

const authRouter = Router();

/** Rate limiter restricting auth attempts to 10 requests per 15 minutes per IP. */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: 429,
  message: { error: 'Too many requests. Please try again in 15 minutes.' }
});

/** Helper to sign a 7-day JWT token for an authenticated user. */
function signUserToken(user: { _id: any; email: string; plan: string; role?: string }): string {
  const role = isSuperAdminEmail(user.email) ? 'admin' : (user.role || 'user');

  return jwt.sign(
    { id: user._id.toString(), email: user.email, plan: user.plan, role },
    config.JWT_SECRET,
    { expiresIn: '7d' }
  );
}

/** Upserts an OAuth user in MongoDB and returns the user document. */
async function findOrCreateOAuthUser(params: {
  email: string;
  name: string;
  avatar?: string;
  provider: 'google' | 'github';
}) {
  const normalizedEmail = params.email.toLowerCase().trim();
  let user = await User.findOne({ email: normalizedEmail });

  if (!user) {
    const isSuperAdmin = isSuperAdminEmail(normalizedEmail);
    user = await User.create({
      name: params.name.trim(),
      email: normalizedEmail,
      avatar: params.avatar,
      providers: [params.provider],
      plan: 'free',
      role: isSuperAdmin ? 'admin' : 'user'
    });
  } else {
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
  name: z.string().optional(),
  email: z.string().email('Invalid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters')
});

const sendOtpSchema = z.object({
  name: z.string().min(1, 'Full Name is required').max(100),
  email: z.string().email('Invalid email address').max(254),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128)
});

const verifyOtpSchema = z.object({
  email: z.string().email('Invalid email address'),
  otp: z.string().length(6, 'Verification code must be 6 digits')
});

const forgotPasswordSchema = z.object({
  email: z.string().email('Invalid email address')
});

const resetPasswordSchema = z.object({
  token: z.string().min(1, 'Reset token is required'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128)
});

const contactSchema = z.object({
  name: z.string().min(1, 'Name is required').max(100),
  email: z.string().email('Valid email is required').max(254),
  message: z.string().min(5, 'Message is too short').max(2000)
});

/** Dispatches 6-digit verification code to email before registering account. */
authRouter.post('/send-signup-otp', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = sendOtpSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid input' });
      return;
    }

    const { name, email, password } = parse.data;
    const normalizedEmail = email.toLowerCase().trim();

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
    res.status(500).json({ error: err.message || 'Failed to dispatch verification code.' });
  }
});

/** Verifies OTP with brute-force lock, persists user in MongoDB, and signs JWT session token. */
authRouter.post('/verify-signup-otp', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = verifyOtpSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid input' });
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
      await Otp.deleteOne({ email: normalizedEmail });
      res.status(400).json({ error: 'Verification code has expired. Please request a new code.' });
      return;
    }

    if ((pending.attempts || 0) >= 5) {
      await Otp.deleteOne({ email: normalizedEmail });
      res.status(429).json({
        error: 'Too many invalid verification attempts. Please request a new code.'
      });
      return;
    }

    const candidateHash = crypto.createHash('sha256').update(otp.trim()).digest('hex');
    const storedBuffer = Buffer.from(pending.otp, 'utf8');
    const candidateBuffer = Buffer.from(candidateHash, 'utf8');
    const isMatch =
      storedBuffer.length === candidateBuffer.length &&
      crypto.timingSafeEqual(storedBuffer, candidateBuffer);

    if (!isMatch) {
      pending.attempts = (pending.attempts || 0) + 1;
      if (pending.attempts >= 5) {
        await Otp.deleteOne({ email: normalizedEmail });
        res.status(429).json({
          error: 'Maximum verification attempts exceeded. Code invalidated; please request a new code.'
        });
        return;
      }
      await pending.save();
      res.status(400).json({
        error: `Invalid verification code. ${5 - pending.attempts} attempt(s) remaining.`
      });
      return;
    }

    let user = await User.findOne({ email: normalizedEmail });
    if (user) {
      res.status(409).json({ error: 'An account with this email address already exists.' });
      return;
    }

    user = await User.create({
      name: pending.name,
      email: normalizedEmail,
      passwordHash: pending.passwordHash,
      providers: ['password'],
      plan: 'free'
    });

    await Otp.deleteOne({ email: normalizedEmail });

    const token = signUserToken(user);

    res.status(201).json({
      token,
      user: {
        id: user._id.toString(),
        name: user.name || '',
        email: user.email,
        plan: user.plan
      }
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Verification failed.' });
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

    const { email, password } = parse.data;
    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user || !user.passwordHash) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const isValid = await bcrypt.compare(password, user.passwordHash);
    if (!isValid) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const token = signUserToken(user);

    res.status(200).json({ token, plan: user.plan });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Internal server error' });
  }
});

/** Initiates server-side Google OAuth 2.0 flow with signed CSRF state token. */
authRouter.get('/google', authLimiter, (_req: Request, res: Response): void => {
  if (!config.GOOGLE_CLIENT_ID) {
    res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('Google OAuth is not configured on the server.')}`);
    return;
  }

  const state = jwt.sign(
    { provider: 'google', nonce: crypto.randomBytes(16).toString('hex') },
    config.JWT_SECRET,
    { expiresIn: '10m' }
  );

  const params = new URLSearchParams({
    client_id: config.GOOGLE_CLIENT_ID,
    redirect_uri: `${config.API_URL}/api/auth/google/callback`,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account'
  });

  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

/** Handles Google OAuth 2.0 redirect callback, verifies code on server, and issues JWT. */
authRouter.get('/google/callback', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const { code, state, error } = req.query;
    if (error || !code || typeof code !== 'string') {
      res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('Google authentication was cancelled or failed.')}`);
      return;
    }

    if (!state || typeof state !== 'string') {
      res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('Invalid OAuth state parameter.')}`);
      return;
    }

    const decodedState = jwt.verify(state, config.JWT_SECRET) as { provider?: string };
    if (decodedState.provider !== 'google') {
      res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('OAuth state provider mismatch.')}`);
      return;
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: config.GOOGLE_CLIENT_ID || '',
        client_secret: config.GOOGLE_CLIENT_SECRET || '',
        redirect_uri: `${config.API_URL}/api/auth/google/callback`,
        grant_type: 'authorization_code'
      })
    });

    const tokenData = await tokenRes.json().catch(() => ({} as any));
    if (!tokenRes.ok || !tokenData.access_token) {
      res.redirect(
        `${config.APP_URL}/login?oauth_error=${encodeURIComponent(tokenData.error_description || 'Failed to exchange Google authorization code.')}`
      );
      return;
    }

    const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` }
    });
    const profile = await profileRes.json().catch(() => ({} as any));

    if (!profileRes.ok || !profile.email) {
      res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('Could not retrieve verified email from Google.')}`);
      return;
    }

    const user = await findOrCreateOAuthUser({
      email: profile.email,
      name: profile.name || profile.given_name || profile.email.split('@')[0],
      avatar: profile.picture,
      provider: 'google'
    });

    const jwtToken = signUserToken(user);
    res.redirect(`${config.APP_URL}/login?oauth_token=${encodeURIComponent(jwtToken)}`);
  } catch (err: any) {
    res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent(err.message || 'Google authentication failed.')}`);
  }
});

/** Verifies Google OAuth code, ID credential, or access token 100% server-side. */
authRouter.post('/google', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    if (!config.GOOGLE_CLIENT_ID) {
      res.status(500).json({ error: 'Google OAuth is not configured on the server.' });
      return;
    }

    const { code, redirectUri, credential, accessToken } = req.body || {};
    let email = '';
    let name = '';
    let picture = '';

    if (code && typeof code === 'string') {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: config.GOOGLE_CLIENT_ID,
          client_secret: config.GOOGLE_CLIENT_SECRET || '',
          redirect_uri: redirectUri || 'postmessage',
          grant_type: 'authorization_code'
        })
      });
      const tokenData = await tokenRes.json().catch(() => ({} as any));
      if (!tokenRes.ok || !tokenData.access_token) {
        res.status(401).json({ error: tokenData.error_description || 'Invalid Google authorization code.' });
        return;
      }

      const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` }
      });
      const profile = await profileRes.json().catch(() => ({} as any));
      if (!profileRes.ok || !profile.email) {
        res.status(401).json({ error: 'Failed to fetch verified Google user profile.' });
        return;
      }
      email = profile.email;
      name = profile.name || profile.given_name || '';
      picture = profile.picture || '';
    } else if (credential && typeof credential === 'string') {
      const verifyRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`
      );
      const tokenInfo = await verifyRes.json().catch(() => ({} as any));
      if (!verifyRes.ok || tokenInfo.aud !== config.GOOGLE_CLIENT_ID || !tokenInfo.email) {
        res.status(401).json({ error: 'Invalid or forged Google ID token.' });
        return;
      }
      email = tokenInfo.email;
      name = tokenInfo.name || tokenInfo.given_name || '';
      picture = tokenInfo.picture || '';
    } else if (accessToken && typeof accessToken === 'string') {
      const infoRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`
      );
      const infoData = await infoRes.json().catch(() => ({} as any));
      if (!infoRes.ok || infoData.aud !== config.GOOGLE_CLIENT_ID) {
        res.status(401).json({ error: 'Google access token audience mismatch.' });
        return;
      }

      const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      const profile = await profileRes.json().catch(() => ({} as any));
      if (!profileRes.ok || !profile.email) {
        res.status(401).json({ error: 'Failed to retrieve Google user email.' });
        return;
      }
      email = profile.email;
      name = profile.name || profile.given_name || '';
      picture = profile.picture || '';
    } else {
      res.status(400).json({ error: 'Missing Google authorization credential or code.' });
      return;
    }

    const user = await findOrCreateOAuthUser({
      email,
      name: name || email.split('@')[0],
      avatar: picture,
      provider: 'google'
    });

    const token = signUserToken(user);
    res.status(200).json({
      token,
      user: {
        id: user._id.toString(),
        name: user.name || '',
        email: user.email,
        plan: user.plan
      }
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Google authentication failed.' });
  }
});

/** Initiates server-side GitHub OAuth 2.0 flow with signed CSRF state token. */
authRouter.get('/github', authLimiter, (_req: Request, res: Response): void => {
  if (!config.GITHUB_CLIENT_ID) {
    res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('GitHub OAuth is not configured on the server.')}`);
    return;
  }

  const state = jwt.sign(
    { provider: 'github', nonce: crypto.randomBytes(16).toString('hex') },
    config.JWT_SECRET,
    { expiresIn: '10m' }
  );

  const params = new URLSearchParams({
    client_id: config.GITHUB_CLIENT_ID,
    redirect_uri: `${config.API_URL}/api/auth/github/callback`,
    scope: 'read:user user:email',
    state
  });

  res.redirect(`https://github.com/login/oauth/authorize?${params.toString()}`);
});

/** Shared helper to exchange GitHub OAuth code for user profile on the server. */
async function exchangeGitHubCode(code: string) {
  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({
      client_id: config.GITHUB_CLIENT_ID,
      client_secret: config.GITHUB_CLIENT_SECRET,
      code
    })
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
    fetch('https://api.github.com/user', { headers: ghHeaders }),
    fetch('https://api.github.com/user/emails', { headers: ghHeaders })
  ]);

  const ghUser = await userRes.json().catch(() => ({} as any));
  if (!userRes.ok || !ghUser.id) {
    throw new Error('Failed to fetch GitHub user profile.');
  }

  let primaryEmail = ghUser.email || '';
  if (!primaryEmail && emailsRes.ok) {
    const emails = await emailsRes.json().catch(() => []);
    if (Array.isArray(emails)) {
      const primary = emails.find((e: any) => e.primary && e.verified) || emails.find((e: any) => e.verified) || emails[0];
      if (primary?.email) {
        primaryEmail = primary.email;
      }
    }
  }

  if (!primaryEmail) {
    primaryEmail = `${ghUser.login || ghUser.id}@users.noreply.github.com`;
  }

  return {
    email: primaryEmail,
    name: ghUser.name || ghUser.login || 'GitHub Developer',
    avatar: ghUser.avatar_url
  };
}

/** Handles GitHub OAuth 2.0 redirect callback, verifies state & code on server, and issues JWT. */
authRouter.get('/github/callback', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const { code, state, error } = req.query;
    if (error || !code || typeof code !== 'string') {
      res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('GitHub authentication was cancelled or failed.')}`);
      return;
    }

    if (!state || typeof state !== 'string') {
      res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('Invalid OAuth state parameter.')}`);
      return;
    }

    const decodedState = jwt.verify(state, config.JWT_SECRET) as { provider?: string };
    if (decodedState.provider !== 'github') {
      res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent('OAuth state mismatch.')}`);
      return;
    }

    const profile = await exchangeGitHubCode(code);
    const user = await findOrCreateOAuthUser({
      email: profile.email,
      name: profile.name,
      avatar: profile.avatar,
      provider: 'github'
    });

    const jwtToken = signUserToken(user);
    res.redirect(`${config.APP_URL}/login?oauth_token=${encodeURIComponent(jwtToken)}`);
  } catch (err: any) {
    res.redirect(`${config.APP_URL}/login?oauth_error=${encodeURIComponent(err.message || 'GitHub authentication failed.')}`);
  }
});

/** Exchanges GitHub authorization code via POST if callback landed on frontend. */
authRouter.post('/github', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const { code } = req.body || {};
    if (!code || typeof code !== 'string') {
      res.status(400).json({ error: 'GitHub authorization code is required.' });
      return;
    }

    const profile = await exchangeGitHubCode(code);
    const user = await findOrCreateOAuthUser({
      email: profile.email,
      name: profile.name,
      avatar: profile.avatar,
      provider: 'github'
    });

    const token = signUserToken(user);
    res.status(200).json({
      token,
      user: {
        id: user._id.toString(),
        name: user.name || '',
        email: user.email,
        plan: user.plan
      }
    });
  } catch (err: any) {
    res.status(401).json({ error: err.message || 'GitHub authentication failed.' });
  }
});

/** Returns the authenticated user profile and subscription plan for page reloads. */
authRouter.get('/me', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const user = await User.findById(req.user?.id).select('-passwordHash');
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const effectiveRole = isSuperAdminEmail(user.email) ? 'admin' : (user.role || 'user');

    res.status(200).json({
      id: user._id.toString(),
      name: user.name || '',
      email: user.email,
      plan: user.plan,
      role: effectiveRole
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Internal server error' });
  }
});

/** Updates authenticated user profile details such as full name. */
authRouter.patch('/me', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const { name } = req.body;
    if (typeof name !== 'string' || name.trim().length > 100) {
      res.status(400).json({ error: 'Name must be a valid string (max 100 characters)' });
      return;
    }

    const updatedUser = await User.findByIdAndUpdate(
      req.user?.id,
      { name: name.trim() },
      { new: true }
    ).select('-passwordHash');

    if (!updatedUser) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    res.status(200).json({
      id: updatedUser._id.toString(),
      name: updatedUser.name || '',
      email: updatedUser.email,
      plan: updatedUser.plan
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update user profile' });
  }
});

/** Permanently deletes the authenticated user account and all associated projects, snapshots, and logs. */
authRouter.delete('/me', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const projects = await Project.find({ userId }).select('_id');
    const projectIds = projects.map((p) => p._id);

    const dependencies = await Dependency.find({ projectId: { $in: projectIds } }).select('_id');
    const depIds = dependencies.map((d) => d._id);

    await Promise.all([
      Snapshot.deleteMany({ dependencyId: { $in: depIds } }),
      ChangeEvent.deleteMany({ projectId: { $in: projectIds } }),
      Dependency.deleteMany({ projectId: { $in: projectIds } }),
      Project.deleteMany({ userId }),
      AlertSetting.deleteMany({ userId }),
      AlertLog.deleteMany({ userId }),
      User.findByIdAndDelete(userId)
    ]);

    res.status(204).send();
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to delete user account' });
  }
});

/** Verifies user existence, generates reset token, and sends password reset email. */
authRouter.post('/forgot-password', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = forgotPasswordSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid input' });
      return;
    }

    const { email } = parse.data;
    const user = await User.findOne({ email: email.toLowerCase().trim() });

    if (!user) {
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
    res.status(500).json({ error: err.message || 'Internal server error' });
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

    const salt = await bcrypt.genSalt(10);
    user.passwordHash = await bcrypt.hash(password, salt);
    user.resetTokenHash = undefined;
    user.resetTokenExpires = undefined;
    await user.save();

    res.status(200).json({ message: 'Password successfully updated' });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Internal server error' });
  }
});

const upgradePlanSchema = z.object({
  plan: z.enum(['free', 'developer', 'team', 'pro', 'enterprise'])
});

/** Upgrades the authenticated user's subscription plan (requires verified payment/admin secret). */
authRouter.post('/upgrade', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const providedSecret = req.headers['x-admin-upgrade-secret'];
    const isAdminCaller = req.user?.role === 'admin' || isSuperAdminEmail(req.user?.email);
    const hasValidSecret =
      Boolean(config.ADMIN_UPGRADE_SECRET) && providedSecret === config.ADMIN_UPGRADE_SECRET;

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

    user.plan = plan;
    await user.save();

    const token = signUserToken(user);

    res.status(200).json({
      token,
      user: {
        id: user._id.toString(),
        name: user.name || '',
        email: user.email,
        plan: user.plan
      }
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Internal server error' });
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

    const { name, email, message } = parse.data;

    // Save inquiry to MongoDB for admin dashboard review
    await Inquiry.create({
      name,
      email,
      message,
      status: 'new'
    });

    const targetEmail = config.SMTP_USER || config.EMAIL_FROM;
    const subject = `[Unbrekt Inquiry] Message from ${name} (${email})`;
    const body = `New contact inquiry from Unbrekt landing page:\n\nName: ${name}\nEmail: ${email}\n\nMessage:\n${message}`;

    await dispatchEmail(targetEmail, subject, body);
    res.status(200).json({ success: true, message: 'Inquiry sent successfully.' });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to submit inquiry. Please try again later.' });
  }
});

export default authRouter;

