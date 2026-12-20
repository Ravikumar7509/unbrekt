import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config, isSuperAdminEmail } from '../config.js';
import {
  requireAuth,
  requireInteractiveSession,
  extractSessionToken,
  type AuthUserPayload
} from '../middleware/auth.js';
import { setSessionCookies } from '../lib/authCookies.js';
import { safeErrorMessage, timingSafeCompareStrings } from '../lib/security.js';
import { User } from '../models/User.js';
import { PaymentTransaction } from '../models/PaymentTransaction.js';
import { getPlanRank, getSystemConfig, isAscendingUpgrade } from '../models/SystemConfig.js';
import {
  BillingError,
  GatewayError,
  activatePaidTransaction,
  claimWebhookEvent,
  computeServerOrderPricing,
  fetchGateway,
  invalidateRazorpayPlanId,
  recomputeUserFallbackPlan,
  releaseWebhookEventClaim,
  resolveOrCreateRazorpayPlanId
} from '../services/billingService.js';
import {
  applyDiscount,
  clampDiscountPercent,
  isDiscountEligibleTier
} from '../models/SystemConfig.js';
import { dispatchEmail } from '../services/notify.js';
import {
  getEffectiveRuntimeConfig,
  getEffectiveRuntimeWithFallback
} from '../services/runtimeConfig.js';

export const billingRouter = Router();

const billingMutationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: 429,
  message: { error: 'Too many billing requests. Please wait 15 minutes and try again.' }
});

function handleBillingError(res: Response, err: unknown, fallback: string): void {
  if (err instanceof BillingError || err instanceof GatewayError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return;
  }
  if ((err as any)?.code === 11000) {
    res.status(409).json({
      error: 'This payment reference / UTR has already been claimed by another order.'
    });
    return;
  }
  res.status(500).json({ error: safeErrorMessage(err, fallback) });
}

interface ViewerBillingProfile {
  id: string;
  plan: string;
  hasUsedTrial: boolean;
}

/** Checks whether incoming request has an active authenticated session without enforcing 401. */
async function getAuthenticatedViewer(req: Request): Promise<ViewerBillingProfile | null> {
  const { token } = extractSessionToken(req);
  if (!token || token.startsWith('ubk_')) return null;
  try {
    const decoded = jwt.verify(token, config.JWT_SECRET) as AuthUserPayload;
    if (!decoded?.id) return null;
    const dbUser = await User.findById(decoded.id)
      .select('status tokenVersion plan hasUsedTrial')
      .lean();
    if (!dbUser || dbUser.status === 'suspended') return null;
    if ((decoded.tv ?? 0) !== (dbUser.tokenVersion ?? 0)) return null;
    return {
      id: decoded.id,
      plan: (dbUser.plan || 'free').toLowerCase(),
      hasUsedTrial: Boolean(dbUser.hasUsedTrial)
    };
  } catch {
    return null;
  }
}

/** Rotates HttpOnly session + CSRF cookies after a tier/subscription update and returns sanitized user profile. */
async function issueRefreshedSession(
  req: Request,
  res: Response,
  user: {
    _id: any;
    name?: string | null;
    email: string;
    plan: string;
    role?: string;
    tokenVersion?: number;
    twoFactorEnabled?: boolean;
    hasUsedTrial?: boolean;
    trialEndsAt?: Date | string | null;
    subscriptionProvider?: string | null;
    subscriptionId?: string | null;
    subscriptionStatus?: string | null;
    subscriptionBillingCycle?: string | null;
    subscriptionCurrentPeriodEnd?: Date | string | null;
    cancelAtPeriodEnd?: boolean | null;
  }
) {
  const runtime = await getEffectiveRuntimeConfig();
  const effectiveRole = isSuperAdminEmail(user.email) ? 'admin' : user.role || 'user';
  const duration = effectiveRole === 'admin' ? runtime.adminJwtExpiresIn : runtime.jwtExpiresIn;

  const token = jwt.sign(
    {
      id: user._id.toString(),
      email: user.email,
      plan: user.plan,
      role: effectiveRole,
      tv: user.tokenVersion ?? 0
    },
    config.JWT_SECRET,
    { expiresIn: duration as jwt.SignOptions['expiresIn'] }
  );

  const csrfToken = setSessionCookies(req, res, token, duration);

  return {
    csrfToken,
    user: {
      id: user._id.toString(),
      name: user.name || '',
      email: user.email,
      plan: user.plan,
      role: effectiveRole,
      hasPassword: Boolean((user as any).passwordHash || (user as any).providers?.includes('password')),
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
    }
  };
}

/** Returns public billing runtime configuration, Cloudflare geo currency hint, trial settings & dynamic pricing. */
billingRouter.get('/config', async (req: Request, res: Response) => {
  try {
    const [sys, runtime, viewer] = await Promise.all([
      getSystemConfig(),
      getEffectiveRuntimeConfig(),
      getAuthenticatedViewer(req)
    ]);
    const canViewUpiVpa = Boolean(viewer);
    const pricesMap: Record<
      string,
      { inr: { monthly: number; annual: number }; usd: { monthly: number; annual: number } }
    > = {};

    for (const tier of sys.plans) {
      if (tier.id !== 'free') {
        const eligible = isDiscountEligibleTier(tier.id);
        const monthlyPct = eligible ? clampDiscountPercent(tier.monthlyDiscountPercent) : 0;
        const annualPct = eligible ? clampDiscountPercent(tier.annualDiscountPercent) : 0;
        pricesMap[tier.id] = {
          inr: {
            monthly: applyDiscount(tier.pricing.inr.monthly, monthlyPct),
            annual: applyDiscount(tier.pricing.inr.annual, annualPct)
          },
          usd: {
            monthly: applyDiscount(tier.pricing.usd.monthly, monthlyPct),
            annual: applyDiscount(tier.pricing.usd.annual, annualPct)
          }
        };
      }
    }

    const normalizedPlans = sys.plans.map((tier) => {
      const plain = typeof (tier as any).toObject === 'function' ? (tier as any).toObject() : tier;
      const eligible = isDiscountEligibleTier(plain.id);
      return {
        ...plain,
        monthlyDiscountPercent: eligible ? clampDiscountPercent(plain.monthlyDiscountPercent) : 0,
        annualDiscountPercent: eligible ? clampDiscountPercent(plain.annualDiscountPercent) : 0
      };
    });

    const effectiveUpiVpa = runtime.upiVpa;
    const effectivePayee = runtime.upiPayeeName || 'Unbrekt';

    const rawCfCountry =
      typeof req.headers['cf-ipcountry'] === 'string'
        ? req.headers['cf-ipcountry'].trim().toUpperCase()
        : '';
    const detectedCountry =
      /^[A-Z]{2}$/.test(rawCfCountry) && rawCfCountry !== 'XX' && rawCfCountry !== 'T1'
        ? rawCfCountry
        : null;

    res.json({
      paymentsEnabled: runtime.paymentsEnabled,
      provider: runtime.paymentProvider,
      detectedCountry,
      recommendedCurrency: detectedCountry ? (detectedCountry === 'IN' ? 'INR' : 'USD') : null,
      trial: {
        enabled: runtime.trialEnabled,
        days: runtime.trialDays,
        eligiblePlans: runtime.trialEligiblePlans,
        hasUsedTrial: viewer ? viewer.hasUsedTrial : false,
        eligibleForUser: viewer ? viewer.plan === 'free' && !viewer.hasUsedTrial : null
      },
      upi: {
        vpa: canViewUpiVpa ? effectiveUpiVpa : '',
        payeeName: effectivePayee,
        configured: Boolean(effectiveUpiVpa)
      },
      razorpayKeyId: runtime.razorpayKeyId || null,
      stripePublishableKey: runtime.stripePublishableKey || null,
      prices: pricesMap,
      plans: normalizedPlans,
      maintenanceMode: runtime.maintenanceMode,
      maintenanceMessage: runtime.maintenanceMessage
    });
  } catch (err: any) {
    handleBillingError(res, err, 'Failed to load billing configuration.');
  }
});

const createOrderSchema = z.object({
  plan: z.enum(['developer', 'team', 'pro']),
  billingCycle: z.enum(['monthly', 'annual']).default('monthly'),
  currency: z.enum(['INR', 'USD']).default('INR'),
  billingMode: z.enum(['one_time', 'recurring']).default('one_time'),
  startTrial: z.boolean().optional().default(false)
});

/** Initiates a new one-time, recurring, or 7-day ₹0 trial subscription order (UPI QR, Razorpay, or Stripe). */
billingRouter.post(
  '/create-order',
  billingMutationLimiter,
  requireAuth,
  requireInteractiveSession,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const parse = createOrderSchema.safeParse(req.body);
      if (!parse.success) {
        res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid order parameters.' });
        return;
      }

      const { plan, billingCycle, currency, billingMode, startTrial } = parse.data;
      const dbUser = await User.findById(req.user!.id);
      if (!dbUser) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      const currentUserPlan = (dbUser.plan || 'free').toLowerCase();
      if (!isAscendingUpgrade(currentUserPlan, plan)) {
        const sameTier = getPlanRank(currentUserPlan) === getPlanRank(plan);
        res.status(400).json({
          error: sameTier
            ? `You are already subscribed to the ${plan.toUpperCase()} tier.`
            : `Downgrading from ${currentUserPlan.toUpperCase()} to ${plan.toUpperCase()} is not allowed via self-serve checkout. Only ascending tier upgrades are supported.`
        });
        return;
      }

      const [sys, { effective: primaryRuntime, envFallback, sources }] = await Promise.all([
        getSystemConfig(),
        getEffectiveRuntimeWithFallback()
      ]);
      let runtime = primaryRuntime;

      const pricing = computeServerOrderPricing(sys, plan, billingCycle, currency);
      const { baseAmount, discountPercent, perMonthAmount, recurringAmount } = pricing;
      const chargeNowAmount = startTrial ? 0 : recurringAmount;

      if (!runtime.paymentsEnabled) {
        res.status(200).json({
          enabled: false,
          message:
            'Online checkout is currently invitation-only. Submit a payment request or contact support for tier activation.',
          plan,
          baseAmount,
          discountPercent,
          perMonthAmount,
          amount: chargeNowAmount,
          recurringAmount,
          isTrial: startTrial,
          trialDays: startTrial ? runtime.trialDays : 0,
          currency
        });
        return;
      }

      let activeProvider = runtime.paymentProvider;
      let effectiveBillingMode: 'one_time' | 'recurring' = billingMode;
      let trialDays = 0;

      if (startTrial) {
        if (!runtime.trialEnabled) {
          res.status(400).json({
            error: 'Free trials are currently disabled by the platform administrator.'
          });
          return;
        }
        if (!runtime.trialEligiblePlans.includes(plan)) {
          res.status(400).json({
            error: `The ${plan.toUpperCase()} tier is not eligible for the free trial.`
          });
          return;
        }
        if (currentUserPlan !== 'free') {
          res.status(400).json({
            error: 'Free trial with auto-pay is exclusively available to Free tier accounts.'
          });
          return;
        }
        if (dbUser.hasUsedTrial) {
          res.status(409).json({
            error: 'Your account has already claimed its one-time free trial.'
          });
          return;
        }
        if (activeProvider !== 'razorpay' && activeProvider !== 'stripe') {
          res.status(400).json({
            error: '7-day ₹0 free trial requires Razorpay or Stripe auto-pay mandates.'
          });
          return;
        }
        effectiveBillingMode = 'recurring';
        trialDays = runtime.trialDays;

        // Supersede any stale open pending trial orders to prevent concurrent multi-tab trial race conditions
        if (PaymentTransaction.db?.readyState === 1 || (PaymentTransaction.updateMany as any)?.mock) {
          await PaymentTransaction.updateMany(
            { userId: dbUser._id, isTrial: true, status: 'pending' },
            { $set: { status: 'failed', notes: 'Superseded by newer trial checkout attempt.' } }
          ).catch(() => {});
        }
      }

      if (effectiveBillingMode === 'recurring' && (activeProvider === 'upi_qr' || activeProvider === 'manual')) {
        res.status(400).json({
          error: 'Recurring auto-renew billing requires Stripe or Razorpay. Select One-Time checkout for UPI QR.'
        });
        return;
      }

      const effectiveUpiVpa = () => runtime.upiVpa;
      if (activeProvider === 'upi_qr' && !effectiveUpiVpa()) {
        res.status(400).json({
          error: 'UPI payment VPA is not configured on the server. Please contact support.'
        });
        return;
      }

      if (activeProvider === 'razorpay' && (!runtime.razorpayKeyId || !runtime.razorpayKeySecret)) {
        res.status(400).json({
          error: 'Razorpay credentials are not configured on the server. Please contact support.'
        });
        return;
      }

      if (
        (activeProvider === 'razorpay' || activeProvider === 'stripe') &&
        !startTrial &&
        Math.round(chargeNowAmount * 100) < 100
      ) {
        res.status(400).json({
          error: 'Order amount must be at least 100 paise (1.00 unit) for online card/UPI checkout.'
        });
        return;
      }

      if (activeProvider === 'stripe' && !runtime.stripeSecretKey) {
        res.status(400).json({
          error: 'Stripe secret key is not configured on the server. Please contact support.'
        });
        return;
      }

      const orderId = `ORD_${Date.now()}_${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const user = req.user!;

      let providerOrderId: string | undefined;
      let providerSessionId: string | undefined;
      let providerSubscriptionId: string | undefined;
      let stripeCheckoutUrl: string | undefined;
      const trialStartAtSec = startTrial
        ? Math.floor(Date.now() / 1000) + trialDays * 24 * 60 * 60
        : undefined;

      const initializeGatewayOrder = async (cfg: typeof runtime) => {
        const prov = cfg.paymentProvider;
        let modeForAttempt = effectiveBillingMode;
        if (modeForAttempt === 'recurring' && (prov === 'upi_qr' || prov === 'manual')) {
          if (startTrial) {
            throw new BillingError(400, 'Free trial requires Stripe or Razorpay.');
          }
          modeForAttempt = 'one_time';
        }

        if (prov === 'razorpay') {
          const auth = Buffer.from(
            `${cfg.razorpayKeyId}:${cfg.razorpayKeySecret}`,
            'utf8'
          ).toString('base64');

          if (modeForAttempt === 'recurring') {
            const amountPaise = Math.round(recurringAmount * 100);
            let { planId, cacheKey } = await resolveOrCreateRazorpayPlanId({
              authHeader: auth,
              razorpayKeyId: cfg.razorpayKeyId || '',
              plan,
              billingCycle,
              currency,
              amountPaise
            });

            const createSubRequest = (targetPlanId: string) =>
              fetchGateway<any>(
                'https://api.razorpay.com/v1/subscriptions',
                {
                  method: 'POST',
                  headers: {
                    Authorization: `Basic ${auth}`,
                    'Content-Type': 'application/json'
                  },
                  body: JSON.stringify({
                    plan_id: targetPlanId,
                    total_count: billingCycle === 'annual' ? 10 : 120,
                    customer_notify: 1,
                    ...(trialStartAtSec ? { start_at: trialStartAtSec } : {}),
                    notes: {
                      orderId,
                      plan,
                      billingCycle,
                      userId: user.id,
                      ...(startTrial ? { isTrial: 'true', trialDays: String(trialDays) } : {})
                    }
                  })
                },
                'Razorpay'
              );

            let subData: any;
            try {
              subData = await createSubRequest(planId);
            } catch (subErr: any) {
              if (subErr instanceof GatewayError && subErr.status === 400) {
                await invalidateRazorpayPlanId(cacheKey);
                const refreshed = await resolveOrCreateRazorpayPlanId({
                  authHeader: auth,
                  razorpayKeyId: cfg.razorpayKeyId || '',
                  plan,
                  billingCycle,
                  currency,
                  amountPaise
                });
                planId = refreshed.planId;
                subData = await createSubRequest(planId);
              } else {
                throw subErr;
              }
            }

            if (!subData?.id) {
              throw new GatewayError(502, 'Razorpay', 'Razorpay did not return a subscription ID.');
            }
            providerSubscriptionId = String(subData.id);
          } else {
            const rzpData = await fetchGateway<any>(
              'https://api.razorpay.com/v1/orders',
              {
                method: 'POST',
                headers: {
                  Authorization: `Basic ${auth}`,
                  'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                  amount: Math.round(chargeNowAmount * 100),
                  currency,
                  receipt: orderId,
                  notes: {
                    orderId,
                    plan,
                    billingCycle,
                    userId: user.id
                  }
                })
              },
              'Razorpay'
            );
            if (!rzpData?.id) {
              throw new GatewayError(502, 'Razorpay', 'Razorpay did not return an order ID.');
            }
            providerOrderId = String(rzpData.id);
          }
        } else if (prov === 'stripe') {
          const isRecurring = modeForAttempt === 'recurring';
          const params = new URLSearchParams({
            mode: isRecurring ? 'subscription' : 'payment',
            client_reference_id: orderId,
            customer_email: user.email,
            success_url: `${config.APP_URL}/app/billing?stripe_session_id={CHECKOUT_SESSION_ID}&order_id=${encodeURIComponent(orderId)}`,
            cancel_url: `${config.APP_URL}/app/billing?payment_cancelled=1&order_id=${encodeURIComponent(orderId)}`,
            'line_items[0][price_data][currency]': currency.toLowerCase(),
            'line_items[0][price_data][product_data][name]': `Unbrekt ${plan.toUpperCase()} (${billingCycle})`,
            'line_items[0][price_data][unit_amount]': String(Math.round(recurringAmount * 100)),
            'line_items[0][quantity]': '1',
            'metadata[orderId]': orderId,
            'metadata[userId]': user.id,
            'metadata[plan]': plan,
            'metadata[billingCycle]': billingCycle,
            ...(startTrial ? { 'metadata[isTrial]': 'true', 'metadata[trialDays]': String(trialDays) } : {}),
            ...(isRecurring
              ? {
                  'line_items[0][price_data][recurring][interval]':
                    billingCycle === 'annual' ? 'year' : 'month',
                  'subscription_data[metadata][orderId]': orderId,
                  'subscription_data[metadata][userId]': user.id,
                  'subscription_data[metadata][plan]': plan,
                  'subscription_data[metadata][billingCycle]': billingCycle,
                  ...(startTrial
                    ? {
                        'subscription_data[trial_period_days]': String(trialDays),
                        'subscription_data[metadata][isTrial]': 'true'
                      }
                    : {})
                }
              : {})
          });

          const stripeData = await fetchGateway<any>(
            'https://api.stripe.com/v1/checkout/sessions',
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${cfg.stripeSecretKey}`,
                'Content-Type': 'application/x-www-form-urlencoded'
              },
              body: params.toString()
            },
            'Stripe'
          );
          if (!stripeData?.id || !stripeData?.url) {
            throw new GatewayError(502, 'Stripe', 'Stripe did not return a valid Checkout session URL.');
          }
          providerSessionId = String(stripeData.id);
          stripeCheckoutUrl = String(stripeData.url);
        }

        return { prov, modeForAttempt };
      };

      try {
        const resAttempt = await initializeGatewayOrder(runtime);
        activeProvider = resAttempt.prov;
        effectiveBillingMode = resAttempt.modeForAttempt;
      } catch (gwErr) {
        const canFallbackToEnv =
          gwErr instanceof GatewayError &&
          sources.payments === 'admin' &&
          envFallback.paymentsEnabled &&
          (!startTrial || envFallback.trialEnabled) &&
          (runtime.paymentProvider !== envFallback.paymentProvider ||
            runtime.razorpayKeyId !== envFallback.razorpayKeyId ||
            runtime.razorpayKeySecret !== envFallback.razorpayKeySecret ||
            runtime.stripeSecretKey !== envFallback.stripeSecretKey);

        if (!canFallbackToEnv) {
          throw gwErr;
        }
        providerOrderId = undefined;
        providerSessionId = undefined;
        providerSubscriptionId = undefined;
        stripeCheckoutUrl = undefined;
        runtime = envFallback;
        const fallbackAttempt = await initializeGatewayOrder(envFallback);
        activeProvider = fallbackAttempt.prov;
        effectiveBillingMode = fallbackAttempt.modeForAttempt;
      }

      await PaymentTransaction.create({
        userId: user.id,
        userEmail: user.email,
        orderId,
        ...(providerOrderId ? { providerOrderId } : {}),
        ...(providerSessionId ? { providerSessionId } : {}),
        ...(providerSubscriptionId ? { providerSubscriptionId } : {}),
        plan,
        billingCycle,
        billingMode: effectiveBillingMode,
        amount: chargeNowAmount,
        recurringAmount,
        isTrial: startTrial,
        trialDays,
        currency,
        provider: activeProvider,
        status: 'pending'
      });

      const resolvedUpiVpa = effectiveUpiVpa();
      const payee = runtime.upiPayeeName || 'Unbrekt';
      let upiUrl = '';
      if (activeProvider === 'upi_qr' && currency === 'INR' && resolvedUpiVpa) {
        const note = `Unbrekt ${plan.toUpperCase()} ${orderId}`;
        upiUrl = `upi://pay?pa=${encodeURIComponent(resolvedUpiVpa)}&pn=${encodeURIComponent(payee)}&am=${chargeNowAmount}&tn=${encodeURIComponent(note)}&cu=INR`;
      }

      res.json({
        enabled: true,
        orderId,
        razorpayOrderId: providerOrderId || null,
        razorpaySubscriptionId: providerSubscriptionId || null,
        stripeSessionId: providerSessionId || null,
        stripeCheckoutUrl: stripeCheckoutUrl || null,
        plan,
        billingCycle,
        billingMode: effectiveBillingMode,
        isTrial: startTrial,
        trialDays,
        trialEndsAt: trialStartAtSec ? new Date(trialStartAtSec * 1000).toISOString() : null,
        baseAmount,
        discountPercent,
        perMonthAmount,
        amount: chargeNowAmount,
        recurringAmount,
        currency,
        provider: activeProvider,
        upiUrl,
        upiVpa: resolvedUpiVpa,
        upiPayeeName: payee,
        razorpayKeyId: runtime.razorpayKeyId
      });
    } catch (err: any) {
      handleBillingError(res, err, 'Failed to initialize payment order.');
    }
  }
);

const verifyPaymentSchema = z.object({
  orderId: z.string().min(1),
  paymentId: z.string().min(4, 'Valid Payment ID or 12-digit UPI UTR reference is required').max(120),
  signature: z.string().optional(),
  notes: z.string().max(500).optional()
});

/**
 * Verifies completed payment cryptographic signature (Razorpay order or subscription),
 * Stripe Checkout session, or queues UPI UTR reference for Super-Admin approval.
 */
billingRouter.post(
  '/verify',
  billingMutationLimiter,
  requireAuth,
  requireInteractiveSession,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const parse = verifyPaymentSchema.safeParse(req.body);
      if (!parse.success) {
        res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid verification data.' });
        return;
      }

      const { orderId, paymentId, signature, notes } = parse.data;
      const cleanPaymentId = paymentId.trim();
      const transaction = await PaymentTransaction.findOne({ orderId, userId: req.user!.id });

      if (!transaction) {
        res.status(404).json({ error: 'Order not found or unauthorized.' });
        return;
      }

      if (transaction.status === 'completed') {
        const matchesExistingPayment =
          cleanPaymentId === transaction.paymentId ||
          (transaction.provider === 'stripe' && cleanPaymentId === transaction.providerSessionId);

        if (matchesExistingPayment) {
          const user = await User.findById(req.user!.id);
          const sessionPayload = user ? await issueRefreshedSession(req, res, user) : null;
          res.json({
            success: true,
            status: 'completed',
            plan: transaction.plan,
            orderId: transaction.orderId,
            ...(sessionPayload || {}),
            message: `Your ${transaction.plan.toUpperCase()} tier is already active.`
          });
          return;
        }

        res.status(400).json({ error: 'This order has already been processed.' });
        return;
      }

      const duplicateTx = await PaymentTransaction.findOne({
        paymentId: cleanPaymentId,
        status: { $in: ['completed', 'pending_approval'] },
        _id: { $ne: transaction._id }
      }).lean();
      if (duplicateTx) {
        res.status(409).json({
          error: 'This payment reference / UTR has already been submitted for another order.'
        });
        return;
      }

      const isCallerAdmin = req.user!.role === 'admin' || isSuperAdminEmail(req.user!.email);
      const runtime = await getEffectiveRuntimeConfig();

      // Case 1: Cryptographically verified + live API checked Razorpay payment / trial subscription
      if (transaction.provider === 'razorpay') {
        if (!runtime.razorpayKeyId || !runtime.razorpayKeySecret || !signature || !cleanPaymentId) {
          res.status(400).json({
            error: 'Razorpay cryptographic signature and payment ID are required for verification.'
          });
          return;
        }

        const isRecurringSub =
          transaction.billingMode === 'recurring' && Boolean(transaction.providerSubscriptionId);
        const signaturePayload = isRecurringSub
          ? `${cleanPaymentId}|${transaction.providerSubscriptionId}`
          : `${transaction.providerOrderId || orderId}|${cleanPaymentId}`;

        const generatedSignature = crypto
          .createHmac('sha256', runtime.razorpayKeySecret)
          .update(signaturePayload)
          .digest('hex');

        if (!timingSafeCompareStrings(signature, generatedSignature)) {
          transaction.status = 'failed';
          await transaction.save();
          res.status(400).json({ error: 'Payment signature verification failed.' });
          return;
        }

        // Cross-verify live entity against Razorpay API to prevent replay, currency, amount, or user tampering
        const auth = Buffer.from(
          `${runtime.razorpayKeyId}:${runtime.razorpayKeySecret}`,
          'utf8'
        ).toString('base64');

        const rzpPayment = await fetchGateway<any>(
          `https://api.razorpay.com/v1/payments/${encodeURIComponent(cleanPaymentId)}`,
          { headers: { Authorization: `Basic ${auth}` } },
          'Razorpay'
        );

        const rzpStatus = String(rzpPayment?.status || '').toLowerCase();
        // Razorpay UPI AutoPay / card trial mandates charge a small ₹1-₹5 verification fee
        // and immediately auto-refund it once the mandate authenticates, so `payment.status`
        // may already be `"refunded"` when `/verify` runs. In that case we require the
        // live Razorpay subscription below to be `"authenticated"` or `"active"`.
        const isTrialAutoRefundAuth = transaction.isTrial && isRecurringSub && rzpStatus === 'refunded';
        const allowedStatuses = transaction.isTrial
          ? isRecurringSub
            ? ['captured', 'authorized', 'refunded']
            : ['captured', 'authorized']
          : ['captured'];
        if (!allowedStatuses.includes(rzpStatus)) {
          res.status(400).json({
            error: `Razorpay payment status is "${rzpPayment?.status || 'unknown'}" and cannot unlock access yet.`
          });
          return;
        }

        if (
          rzpPayment?.currency &&
          String(rzpPayment.currency).toUpperCase() !== transaction.currency.toUpperCase()
        ) {
          res.status(400).json({ error: 'Razorpay payment currency mismatch.' });
          return;
        }

        if (
          !transaction.isTrial &&
          rzpPayment?.amount !== undefined &&
          Math.round(Number(rzpPayment.amount)) < Math.round(transaction.amount * 100)
        ) {
          res.status(400).json({ error: 'Razorpay paid amount is less than order total.' });
          return;
        }

        if (
          rzpPayment?.notes?.userId &&
          String(rzpPayment.notes.userId) !== transaction.userId.toString()
        ) {
          res.status(403).json({ error: 'Payment ownership mismatch with authenticated account.' });
          return;
        }

        if (
          isRecurringSub &&
          transaction.providerSubscriptionId &&
          rzpPayment?.subscription_id &&
          String(rzpPayment.subscription_id) !== transaction.providerSubscriptionId
        ) {
          res.status(400).json({ error: 'Razorpay payment does not belong to this subscription.' });
          return;
        }

        if (!isRecurringSub && transaction.providerOrderId && rzpPayment?.order_id && rzpPayment.order_id !== transaction.providerOrderId) {
          res.status(400).json({ error: 'Razorpay payment does not belong to this order.' });
          return;
        }

        let trialEndDate: Date | undefined;
        if (isRecurringSub && transaction.providerSubscriptionId) {
          const rzpSub = await fetchGateway<any>(
            `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(transaction.providerSubscriptionId)}`,
            { headers: { Authorization: `Basic ${auth}` } },
            'Razorpay'
          );
          if (
            rzpSub?.notes?.userId &&
            String(rzpSub.notes.userId) !== transaction.userId.toString()
          ) {
            res.status(403).json({ error: 'Subscription ownership mismatch with authenticated account.' });
            return;
          }
          const subState = String(rzpSub?.status || '').toLowerCase();
          if (['cancelled', 'halted', 'expired'].includes(subState)) {
            res.status(400).json({ error: `Subscription is ${rzpSub.status} and cannot be activated.` });
            return;
          }
          if (isTrialAutoRefundAuth && !['authenticated', 'active'].includes(subState)) {
            res.status(400).json({
              error: `Razorpay trial mandate status is "${rzpSub?.status || 'unknown'}" and cannot unlock access yet.`
            });
            return;
          }
          if (transaction.isTrial) {
            const days = Math.min(30, Math.max(1, Number(transaction.trialDays) || 7));
            trialEndDate = rzpSub?.start_at
              ? new Date(Number(rzpSub.start_at) * 1000)
              : new Date(Date.now() + days * 24 * 60 * 60 * 1000);
          } else if (rzpSub?.current_end) {
            trialEndDate = new Date(Number(rzpSub.current_end) * 1000);
          }
        }

        const activation = await activatePaidTransaction({
          txId: transaction._id,
          paymentId: cleanPaymentId,
          subscriptionId: transaction.providerSubscriptionId,
          currentPeriodEnd: trialEndDate,
          subscriptionStatus: transaction.isTrial ? 'trialing' : 'active',
          notes: notes?.trim()
        });
        const sessionPayload = activation.user
          ? await issueRefreshedSession(req, res, activation.user)
          : null;

        res.json({
          success: true,
          status: 'completed',
          isTrial: Boolean(transaction.isTrial),
          plan: transaction.plan,
          orderId: transaction.orderId,
          ...(sessionPayload || {}),
          message: transaction.isTrial
            ? `Your ${transaction.trialDays || 7}-day ${transaction.plan.toUpperCase()} free trial is now active!`
            : `Successfully upgraded to ${transaction.plan.toUpperCase()} tier.`
        });
        return;
      }

      // Case 2: Server-verified Stripe Checkout Session
      if (transaction.provider === 'stripe') {
        if (!runtime.stripeSecretKey) {
          res.status(400).json({ error: 'Stripe verification credentials are not configured.' });
          return;
        }
        const sessionId = transaction.providerSessionId || cleanPaymentId;
        if (cleanPaymentId !== sessionId) {
          res.status(400).json({ error: 'Stripe Checkout session mismatch for this order.' });
          return;
        }

        const session = await fetchGateway<any>(
          `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
          {
            headers: { Authorization: `Bearer ${runtime.stripeSecretKey}` }
          },
          'Stripe'
        );
        if (!session?.id) {
          res.status(400).json({ error: 'Could not verify Stripe Checkout session.' });
          return;
        }

        const isValidTrialZeroSession =
          transaction.isTrial &&
          transaction.amount === 0 &&
          session.payment_status === 'no_payment_required';

        if (
          (session.payment_status !== 'paid' && !isValidTrialZeroSession) ||
          session.client_reference_id !== transaction.orderId ||
          (session.metadata?.userId && String(session.metadata.userId) !== transaction.userId.toString()) ||
          (session.currency && String(session.currency).toLowerCase() !== transaction.currency.toLowerCase()) ||
          (!transaction.isTrial &&
            session.amount_total !== undefined &&
            session.amount_total !== null &&
            Math.round(Number(session.amount_total)) !== Math.round(transaction.amount * 100))
        ) {
          res.status(400).json({
            error: 'Stripe payment has not been completed, user mismatched, or amount/currency mismatched.'
          });
          return;
        }

        const trialPeriodEnd = transaction.isTrial
          ? new Date(Date.now() + (Number(transaction.trialDays) || 7) * 24 * 60 * 60 * 1000)
          : undefined;

        const activation = await activatePaidTransaction({
          txId: transaction._id,
          paymentId: String(session.payment_intent || session.subscription || session.id),
          subscriptionId: session.subscription ? String(session.subscription) : undefined,
          customerId: session.customer ? String(session.customer) : undefined,
          currentPeriodEnd: trialPeriodEnd,
          subscriptionStatus: transaction.isTrial ? 'trialing' : 'active',
          notes: notes?.trim()
        });
        const sessionPayload = activation.user
          ? await issueRefreshedSession(req, res, activation.user)
          : null;

        res.json({
          success: true,
          status: 'completed',
          isTrial: Boolean(transaction.isTrial),
          plan: transaction.plan,
          orderId: transaction.orderId,
          ...(sessionPayload || {}),
          message: transaction.isTrial
            ? `Your ${transaction.trialDays || 7}-day ${transaction.plan.toUpperCase()} free trial is now active!`
            : `Successfully upgraded to ${transaction.plan.toUpperCase()} tier.`
        });
        return;
      }

      // Case 3: UPI QR / Manual UTR Reference — Queue for Super-Admin verification unless caller is Admin
      transaction.paymentId = cleanPaymentId;
      if (notes) transaction.notes = notes.trim();

      if (isCallerAdmin) {
        const activation = await activatePaidTransaction({
          txId: transaction._id,
          paymentId: cleanPaymentId,
          notes: notes?.trim()
        });
        const sessionPayload = activation.user
          ? await issueRefreshedSession(req, res, activation.user)
          : null;

        res.json({
          success: true,
          status: 'completed',
          plan: transaction.plan,
          orderId: transaction.orderId,
          ...(sessionPayload || {}),
          message: `Admin self-upgrade to ${transaction.plan.toUpperCase()} completed.`
        });
        return;
      }

      transaction.status = 'pending_approval';
      await transaction.save();

      const user = await User.findById(req.user!.id);
      const adminRecipient =
        config.SUPERADMIN_EMAILS.split(',')[0]?.trim() ||
        runtime.supportEmail ||
        config.SUPPORT_EMAIL;

      dispatchEmail(
        adminRecipient,
        `[Unbrekt Action Required] Verify Payment UTR for ${transaction.plan.toUpperCase()}`,
        `A user submitted a payment reference for manual verification:\n\nUser: ${user?.email}\nPlan: ${transaction.plan.toUpperCase()} (${transaction.billingCycle})\nAmount: ${transaction.currency} ${transaction.amount}\nOrder ID: ${transaction.orderId}\nUTR / Payment Ref: ${transaction.paymentId}\n\nApprove or reject this transaction in the Unbrekt Super-Admin Dashboard (/admin).`,
        undefined,
        { from: runtime.emailFrom, replyTo: user?.email || runtime.emailReplyTo }
      ).catch(() => {});

      res.json({
        success: true,
        status: 'pending_approval',
        plan: transaction.plan,
        orderId: transaction.orderId,
        message:
          'Payment UTR submitted! Your upgrade is queued for verification and will activate once confirmed by our billing team.'
      });
    } catch (err: any) {
      handleBillingError(res, err, 'Payment verification failed.');
    }
  }
);

/**
 * Self-serve cancellation for recurring Stripe or Razorpay subscriptions.
 * By default sets `cancelAtPeriodEnd = true` so users keep access until current billing period ends.
 */
billingRouter.post(
  '/cancel-subscription',
  billingMutationLimiter,
  requireAuth,
  requireInteractiveSession,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const immediate = Boolean(req.body?.immediate === true);
      const user = await User.findById(req.user!.id);
      if (!user) {
        res.status(404).json({ error: 'User not found' });
        return;
      }

      if (
        !user.subscriptionId ||
        (user.subscriptionProvider !== 'stripe' && user.subscriptionProvider !== 'razorpay') ||
        user.subscriptionStatus === 'canceled' ||
        user.subscriptionStatus === 'none'
      ) {
        res.status(400).json({
          error: 'No active recurring subscription found on your account.'
        });
        return;
      }

      const runtime = await getEffectiveRuntimeConfig();
      const subId = user.subscriptionId;

      if (user.subscriptionProvider === 'stripe') {
        if (!runtime.stripeSecretKey) {
          res.status(503).json({ error: 'Stripe credentials are not configured on the server.' });
          return;
        }
        const stripeData = await fetchGateway<any>(
          `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(subId)}`,
          immediate
            ? {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${runtime.stripeSecretKey}` }
              }
            : {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${runtime.stripeSecretKey}`,
                  'Content-Type': 'application/x-www-form-urlencoded'
                },
                body: new URLSearchParams({ cancel_at_period_end: 'true' }).toString()
              },
          'Stripe'
        );

        if (stripeData?.current_period_end) {
          user.subscriptionCurrentPeriodEnd = new Date(Number(stripeData.current_period_end) * 1000);
        }
      } else if (user.subscriptionProvider === 'razorpay') {
        if (!runtime.razorpayKeyId || !runtime.razorpayKeySecret) {
          res.status(503).json({ error: 'Razorpay credentials are not configured on the server.' });
          return;
        }
        const auth = Buffer.from(
          `${runtime.razorpayKeyId}:${runtime.razorpayKeySecret}`,
          'utf8'
        ).toString('base64');
        const rzpData = await fetchGateway<any>(
          `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(subId)}/cancel`,
          {
            method: 'POST',
            headers: {
              Authorization: `Basic ${auth}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({ cancel_at_cycle_end: immediate ? 0 : 1 })
          },
          'Razorpay'
        );
        if (rzpData?.current_end) {
          user.subscriptionCurrentPeriodEnd = new Date(Number(rzpData.current_end) * 1000);
        }
      }

      if (immediate) {
        user.subscriptionStatus = 'canceled';
        user.cancelAtPeriodEnd = false;
        await user.save();
        await recomputeUserFallbackPlan(user._id, undefined, subId);
      } else {
        user.cancelAtPeriodEnd = true;
        await user.save();
      }

      const freshUser = (await User.findById(user._id)) || user;
      const sessionPayload = await issueRefreshedSession(req, res, freshUser);

      res.status(200).json({
        success: true,
        ...sessionPayload,
        message: immediate
          ? 'Subscription canceled immediately and workspace downgraded to fallback tier.'
          : 'Auto-renew disabled. Your paid tier remains active until the end of the current billing period.'
      });
    } catch (err: any) {
      handleBillingError(res, err, 'Failed to cancel subscription.');
    }
  }
);

/**
 * Server-to-server Razorpay Webhook Handler.
 * Expects raw JSON Buffer body mounted prior to express.json() for exact HMAC verification.
 * Handles both one-time Orders/Payments and recurring Subscriptions lifecycle events.
 */
billingRouter.post('/webhook/razorpay', async (req: Request, res: Response): Promise<void> => {
  let claimedEventId = '';
  try {
    if (!Buffer.isBuffer(req.body)) {
      res.status(400).json({ error: 'Raw webhook payload buffer is required.' });
      return;
    }

    const signatureHeader = req.headers['x-razorpay-signature'];
    if (typeof signatureHeader !== 'string' || !signatureHeader.trim()) {
      res.status(401).json({ error: 'Missing X-Razorpay-Signature header.' });
      return;
    }

    const runtime = await getEffectiveRuntimeConfig();
    if (!runtime.razorpayWebhookSecret) {
      res.status(503).json({ error: 'Razorpay webhook secret is not configured.' });
      return;
    }

    const expectedHex = crypto
      .createHmac('sha256', runtime.razorpayWebhookSecret)
      .update(req.body)
      .digest('hex');

    if (!timingSafeCompareStrings(expectedHex, signatureHeader.trim())) {
      res.status(401).json({ error: 'Invalid Razorpay webhook signature.' });
      return;
    }

    let event: any;
    try {
      event = JSON.parse(req.body.toString('utf8'));
    } catch {
      res.status(400).json({ error: 'Invalid JSON webhook body.' });
      return;
    }

    const eventType = String(event?.event || '');
    const rawEventIdHeader = req.headers['x-razorpay-event-id'];
    const rzpEventId =
      (typeof rawEventIdHeader === 'string' && rawEventIdHeader.trim()) ||
      (event?.event_id ? String(event.event_id).trim() : '') ||
      crypto.createHash('sha256').update(req.body).digest('hex');

    const claimed = await claimWebhookEvent('razorpay', rzpEventId, eventType);
    if (!claimed) {
      res.status(200).json({ received: true, duplicate: true, event: eventType });
      return;
    }
    claimedEventId = rzpEventId;
    const paymentEntity = event?.payload?.payment?.entity;
    const orderEntity = event?.payload?.order?.entity;
    const subEntity = event?.payload?.subscription?.entity;

    const rzpOrderId = paymentEntity?.order_id || orderEntity?.id;
    const rzpPaymentId = paymentEntity?.id;
    const rzpSubscriptionId = subEntity?.id || paymentEntity?.subscription_id;
    const internalOrderId =
      paymentEntity?.notes?.orderId ||
      orderEntity?.notes?.orderId ||
      subEntity?.notes?.orderId ||
      orderEntity?.receipt;

    const matchFilters: Record<string, any>[] = [];
    if (rzpSubscriptionId) matchFilters.push({ providerSubscriptionId: String(rzpSubscriptionId) });
    if (rzpOrderId) matchFilters.push({ providerOrderId: String(rzpOrderId) });
    if (internalOrderId) matchFilters.push({ orderId: String(internalOrderId) });
    if (rzpPaymentId) matchFilters.push({ paymentId: String(rzpPaymentId) });

    if (matchFilters.length === 0) {
      res.status(200).json({ received: true, ignored: 'no_order_identifiers' });
      return;
    }

    const tx = await PaymentTransaction.findOne({
      provider: 'razorpay',
      $or: matchFilters
    });

    // Recurring subscription lifecycle events (including 7-day ₹0 trial mandate auth)
    if (
      eventType === 'subscription.authenticated' ||
      eventType === 'subscription.activated' ||
      eventType === 'subscription.charged'
    ) {
      const nowSec = Math.floor(Date.now() / 1000);
      const isTrialStartWindow =
        eventType === 'subscription.authenticated' &&
        Boolean((subEntity?.start_at && Number(subEntity.start_at) > nowSec) || tx?.isTrial);
      const periodEnd = isTrialStartWindow && subEntity?.start_at
        ? new Date(Number(subEntity.start_at) * 1000)
        : subEntity?.current_end
          ? new Date(Number(subEntity.current_end) * 1000)
          : undefined;
      const nextSubStatus: 'trialing' | 'active' = isTrialStartWindow ? 'trialing' : 'active';

      if (tx) {
        if (tx.status === 'refunded') {
          res.status(200).json({ received: true, ignored: 'transaction_refunded' });
          return;
        }
        if (tx.status !== 'completed') {
          const refId = String(rzpPaymentId || rzpSubscriptionId || tx.orderId);
          await activatePaidTransaction({
            txId: tx._id,
            paymentId: refId,
            subscriptionId: rzpSubscriptionId ? String(rzpSubscriptionId) : tx.providerSubscriptionId,
            currentPeriodEnd: periodEnd,
            subscriptionStatus: nextSubStatus,
            notes: `Verified via Razorpay webhook (${eventType})`
          });
        } else if (tx.status === 'completed' && (rzpSubscriptionId || periodEnd)) {
          const user = await User.findById(tx.userId);
          if (
            user &&
            (!user.subscriptionId || !rzpSubscriptionId || user.subscriptionId === String(rzpSubscriptionId))
          ) {
            user.subscriptionProvider = 'razorpay';
            if (rzpSubscriptionId) user.subscriptionId = String(rzpSubscriptionId);
            user.subscriptionStatus = nextSubStatus;
            user.cancelAtPeriodEnd = false;
            if (periodEnd) user.subscriptionCurrentPeriodEnd = periodEnd;
            if (isAscendingUpgrade(user.plan, tx.plan)) user.plan = tx.plan;
            await user.save();
          }
        }
        res.status(200).json({ received: true, status: 'completed', orderId: tx.orderId });
        return;
      }

      if (rzpSubscriptionId) {
        const subUser = await User.findOne({ subscriptionId: String(rzpSubscriptionId) });
        if (subUser) {
          subUser.subscriptionStatus = nextSubStatus;
          subUser.cancelAtPeriodEnd = false;
          if (periodEnd) subUser.subscriptionCurrentPeriodEnd = periodEnd;
          await subUser.save();
          res.status(200).json({ received: true, status: 'renewed' });
          return;
        }
      }

      res.status(200).json({ received: true, ignored: 'subscription_not_found' });
      return;
    }

    if (eventType === 'subscription.pending') {
      const targetUser = tx
        ? await User.findById(tx.userId)
        : rzpSubscriptionId
          ? await User.findOne({ subscriptionId: String(rzpSubscriptionId) })
          : null;
      if (
        targetUser &&
        (!targetUser.subscriptionId || !rzpSubscriptionId || targetUser.subscriptionId === String(rzpSubscriptionId))
      ) {
        targetUser.subscriptionStatus = 'past_due';
        await targetUser.save();
      }
      res.status(200).json({ received: true, event: eventType });
      return;
    }

    if (
      eventType === 'subscription.halted' ||
      eventType === 'subscription.cancelled' ||
      eventType === 'subscription.completed'
    ) {
      const targetUser = tx
        ? await User.findById(tx.userId)
        : rzpSubscriptionId
          ? await User.findOne({ subscriptionId: String(rzpSubscriptionId) })
          : null;
      if (
        targetUser &&
        (!targetUser.subscriptionId || !rzpSubscriptionId || targetUser.subscriptionId === String(rzpSubscriptionId))
      ) {
        targetUser.subscriptionStatus = eventType === 'subscription.halted' ? 'halted' : 'canceled';
        targetUser.cancelAtPeriodEnd = false;
        await targetUser.save();
        await recomputeUserFallbackPlan(
          targetUser._id,
          undefined,
          rzpSubscriptionId ? String(rzpSubscriptionId) : undefined
        );
      } else if (targetUser) {
        res.status(200).json({ received: true, ignored: 'stale_subscription' });
        return;
      }
      res.status(200).json({ received: true, event: eventType });
      return;
    }

    if (!tx) {
      res.status(200).json({ received: true, ignored: 'transaction_not_found' });
      return;
    }

    if (eventType === 'payment.captured' || eventType === 'order.paid') {
      // Recurring trials use `subscription.authenticated` + `/billing/verify`; skip premature
      // `payment.captured` on the small mandate-verification token fee so trial status isn't overwritten.
      if (tx.isTrial && tx.amount === 0 && tx.billingMode === 'recurring') {
        res.status(200).json({ received: true, ignored: 'trial_mandate_token_capture' });
        return;
      }
      if (tx.status === 'refunded') {
        res.status(200).json({ received: true, ignored: 'transaction_refunded' });
        return;
      }
      if (
        paymentEntity?.currency &&
        String(paymentEntity.currency).toUpperCase() !== tx.currency.toUpperCase()
      ) {
        res.status(400).json({ error: 'Webhook currency mismatch.' });
        return;
      }
      if (
        paymentEntity?.amount !== undefined &&
        Math.round(Number(paymentEntity.amount)) < Math.round(tx.amount * 100)
      ) {
        res.status(400).json({ error: 'Webhook payment amount is below order total.' });
        return;
      }

      const refId = String(rzpPaymentId || rzpOrderId || tx.orderId);
      await activatePaidTransaction({
        txId: tx._id,
        paymentId: refId,
        subscriptionId: rzpSubscriptionId ? String(rzpSubscriptionId) : tx.providerSubscriptionId,
        notes: `Verified via Razorpay webhook (${eventType})`
      });

      res.status(200).json({ received: true, status: 'completed', orderId: tx.orderId });
      return;
    }

    if (eventType === 'payment.failed' && tx.status === 'pending') {
      tx.status = 'failed';
      await tx.save();
    } else if (
      (eventType === 'refund.processed' || eventType === 'payment.refunded') &&
      tx.status === 'completed'
    ) {
      const refundEntity = event?.payload?.refund?.entity;
      const refundedPaise = Number(paymentEntity?.amount ?? refundEntity?.amount ?? 0);
      const recurringPaise = Math.round(Number(tx.recurringAmount || 0) * 100);
      const isTrialMandateTokenRefund =
        Boolean(tx.isTrial && tx.amount === 0 && tx.billingMode === 'recurring') &&
        ((Number.isFinite(refundedPaise) && refundedPaise > 0 && recurringPaise > 0 && refundedPaise < recurringPaise) ||
          Boolean(rzpPaymentId && tx.paymentId && String(rzpPaymentId) === tx.paymentId));

      if (isTrialMandateTokenRefund) {
        res.status(200).json({ received: true, ignored: 'trial_mandate_token_refund' });
        return;
      }

      tx.status = 'refunded';
      await tx.save();
      await recomputeUserFallbackPlan(tx.userId, tx._id);
    }

    res.status(200).json({ received: true, event: eventType });
  } catch (err: any) {
    if (claimedEventId) {
      await releaseWebhookEventClaim('razorpay', claimedEventId);
    }
    res.status(500).json({ error: safeErrorMessage(err, 'Razorpay webhook processing failed.') });
  }
});

/**
 * Server-to-server Stripe Webhook Handler.
 * Verifies Stripe-Signature HMAC-SHA256 (`t=...,v1=...`) within 300s timestamp tolerance.
 * Handles both one-time Checkout payments and recurring Subscription invoice/lifecycle events.
 */
billingRouter.post('/webhook/stripe', async (req: Request, res: Response): Promise<void> => {
  let claimedEventId = '';
  try {
    if (!Buffer.isBuffer(req.body)) {
      res.status(400).json({ error: 'Raw webhook payload buffer is required.' });
      return;
    }

    const sigHeader = req.headers['stripe-signature'];
    if (typeof sigHeader !== 'string' || !sigHeader.trim()) {
      res.status(401).json({ error: 'Missing Stripe-Signature header.' });
      return;
    }

    const runtime = await getEffectiveRuntimeConfig();
    if (!runtime.stripeWebhookSecret) {
      res.status(503).json({ error: 'Stripe webhook secret is not configured.' });
      return;
    }

    let timestamp = '';
    const v1Signatures: string[] = [];
    for (const part of sigHeader.split(',')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k === 't') timestamp = v;
      if (k === 'v1' && v) v1Signatures.push(v);
    }

    const parsedTimestamp = Number(timestamp);
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      !/^\d+$/.test(timestamp) ||
      !Number.isFinite(parsedTimestamp) ||
      Math.abs(nowSec - parsedTimestamp) > 300 ||
      v1Signatures.length === 0
    ) {
      res.status(401).json({ error: 'Invalid or expired Stripe webhook timestamp.' });
      return;
    }

    const signedPayload = `${timestamp}.${req.body.toString('utf8')}`;
    const expectedHex = crypto
      .createHmac('sha256', runtime.stripeWebhookSecret)
      .update(signedPayload, 'utf8')
      .digest('hex');

    if (!v1Signatures.some((candidate) => timingSafeCompareStrings(expectedHex, candidate))) {
      res.status(401).json({ error: 'Invalid Stripe webhook signature.' });
      return;
    }

    let event: any;
    try {
      event = JSON.parse(req.body.toString('utf8'));
    } catch {
      res.status(400).json({ error: 'Invalid JSON webhook body.' });
      return;
    }

    const eventType = String(event?.type || '');
    const stripeEventId =
      (event?.id ? String(event.id).trim() : '') ||
      crypto.createHash('sha256').update(req.body).digest('hex');
    const claimed = await claimWebhookEvent('stripe', stripeEventId, eventType);
    if (!claimed) {
      res.status(200).json({ received: true, duplicate: true, event: eventType });
      return;
    }
    claimedEventId = stripeEventId;
    const obj = event?.data?.object;

    if (
      eventType === 'checkout.session.completed' ||
      eventType === 'checkout.session.async_payment_succeeded'
    ) {
      const sessionId = obj?.id ? String(obj.id) : '';
      const orderId = String(obj?.client_reference_id || obj?.metadata?.orderId || '');
      const filters: Record<string, any>[] = [];
      if (sessionId) filters.push({ providerSessionId: sessionId });
      if (orderId) filters.push({ orderId });

      if (filters.length === 0) {
        res.status(200).json({ received: true, ignored: 'no_session_identifiers' });
        return;
      }

      const tx = await PaymentTransaction.findOne({
        provider: 'stripe',
        $or: filters
      });

      if (!tx) {
        res.status(200).json({ received: true, ignored: 'transaction_not_found' });
        return;
      }

      if (tx.status === 'refunded') {
        res.status(200).json({ received: true, ignored: 'transaction_refunded' });
        return;
      }

      const isValidTrialZeroSession =
        tx.isTrial && tx.amount === 0 && obj?.payment_status === 'no_payment_required';

      if (obj?.payment_status !== 'paid' && !isValidTrialZeroSession) {
        res.status(200).json({ received: true, ignored: 'session_unpaid' });
        return;
      }

      if (
        (obj?.currency && String(obj.currency).toUpperCase() !== tx.currency.toUpperCase()) ||
        (!isValidTrialZeroSession &&
          !tx.isTrial &&
          obj?.amount_total !== undefined &&
          obj?.amount_total !== null &&
          Math.round(Number(obj.amount_total)) !== Math.round(tx.amount * 100))
      ) {
        res.status(400).json({ error: 'Stripe webhook amount or currency mismatch.' });
        return;
      }

      const trialPeriodEnd = tx.isTrial
        ? new Date(Date.now() + Math.min(30, Math.max(1, Number(tx.trialDays) || 7)) * 24 * 60 * 60 * 1000)
        : undefined;

      await activatePaidTransaction({
        txId: tx._id,
        paymentId: String(obj.payment_intent || obj.subscription || sessionId || tx.orderId),
        subscriptionId: obj?.subscription ? String(obj.subscription) : tx.providerSubscriptionId,
        customerId: obj?.customer ? String(obj.customer) : undefined,
        currentPeriodEnd: trialPeriodEnd,
        subscriptionStatus: tx.isTrial ? 'trialing' : 'active',
        notes: `Verified via Stripe webhook (${eventType})`
      });

      res.status(200).json({ received: true, status: 'completed', orderId: tx.orderId });
      return;
    }

    if (eventType === 'invoice.paid' || eventType === 'invoice.payment_succeeded') {
      const subId = obj?.subscription ? String(obj.subscription) : '';
      const customerId = obj?.customer ? String(obj.customer) : '';
      const metaOrderId = String(
        obj?.subscription_details?.metadata?.orderId || obj?.lines?.data?.[0]?.metadata?.orderId || ''
      );
      const periodEndUnix = obj?.lines?.data?.[0]?.period?.end;
      const periodEnd = periodEndUnix ? new Date(Number(periodEndUnix) * 1000) : undefined;

      const filters: Record<string, any>[] = [];
      if (subId) filters.push({ providerSubscriptionId: subId });
      if (metaOrderId) filters.push({ orderId: metaOrderId });

      const tx =
        filters.length > 0
          ? await PaymentTransaction.findOne({ provider: 'stripe', $or: filters })
          : null;

      if (tx && tx.status === 'refunded') {
        res.status(200).json({ received: true, ignored: 'transaction_refunded' });
        return;
      }

      if (tx && tx.status !== 'completed') {
        await activatePaidTransaction({
          txId: tx._id,
          paymentId: String(obj.payment_intent || obj.id || subId || tx.orderId),
          subscriptionId: subId || tx.providerSubscriptionId,
          customerId: customerId || undefined,
          currentPeriodEnd: periodEnd,
          notes: `Verified via Stripe webhook (${eventType})`
        });
        res.status(200).json({ received: true, status: 'completed', orderId: tx.orderId });
        return;
      }

      const subUser = tx
        ? await User.findById(tx.userId)
        : subId
          ? await User.findOne({ subscriptionId: subId })
          : null;

      if (subUser && (!subUser.subscriptionId || !subId || subUser.subscriptionId === subId)) {
        subUser.subscriptionProvider = 'stripe';
        if (subId) subUser.subscriptionId = subId;
        if (customerId) subUser.subscriptionCustomerId = customerId;
        subUser.subscriptionStatus = 'active';
        subUser.cancelAtPeriodEnd = false;
        if (periodEnd) subUser.subscriptionCurrentPeriodEnd = periodEnd;
        if (tx && isAscendingUpgrade(subUser.plan, tx.plan)) {
          subUser.plan = tx.plan;
        }
        await subUser.save();
        res.status(200).json({ received: true, status: 'renewed' });
        return;
      }

      res.status(200).json({
        received: true,
        ignored: subUser ? 'stale_subscription' : 'invoice_subscription_not_found'
      });
      return;
    }

    if (eventType === 'invoice.payment_failed') {
      const subId = obj?.subscription ? String(obj.subscription) : '';
      if (subId) {
        const subUser = await User.findOne({ subscriptionId: subId });
        if (subUser && subUser.subscriptionId === subId) {
          subUser.subscriptionStatus = 'past_due';
          await subUser.save();
        }
      }
      res.status(200).json({ received: true, event: eventType });
      return;
    }

    if (eventType === 'customer.subscription.updated') {
      const subId = obj?.id ? String(obj.id) : '';
      const rawStatus = String(obj?.status || '').toLowerCase();
      const periodEnd = obj?.current_period_end
        ? new Date(Number(obj.current_period_end) * 1000)
        : undefined;
      const cancelAtPeriodEnd = Boolean(obj?.cancel_at_period_end);

      let mappedStatus: 'active' | 'trialing' | 'past_due' | 'canceled' | 'halted' | undefined;
      if (rawStatus === 'active') mappedStatus = 'active';
      else if (rawStatus === 'trialing') mappedStatus = 'trialing';
      else if (rawStatus === 'past_due' || rawStatus === 'unpaid') mappedStatus = 'past_due';
      else if (rawStatus === 'paused') mappedStatus = 'halted';
      else if (rawStatus === 'canceled') mappedStatus = 'canceled';

      if (subId) {
        const subUser = await User.findOne({ subscriptionId: subId });
        if (subUser && subUser.subscriptionId === subId) {
          if (mappedStatus) subUser.subscriptionStatus = mappedStatus;
          subUser.cancelAtPeriodEnd = cancelAtPeriodEnd;
          if (periodEnd) subUser.subscriptionCurrentPeriodEnd = periodEnd;
          await subUser.save();
          if (mappedStatus === 'canceled') {
            await recomputeUserFallbackPlan(subUser._id, undefined, subId);
          }
        }
      }
      res.status(200).json({ received: true, event: eventType });
      return;
    }

    if (eventType === 'customer.subscription.deleted') {
      const subId = obj?.id ? String(obj.id) : '';
      if (subId) {
        let subUser = await User.findOne({ subscriptionId: subId });
        if (!subUser) {
          const tx = await PaymentTransaction.findOne({
            provider: 'stripe',
            providerSubscriptionId: subId
          });
          if (tx) subUser = await User.findById(tx.userId);
        }
        if (subUser && (!subUser.subscriptionId || subUser.subscriptionId === subId)) {
          subUser.subscriptionStatus = 'canceled';
          subUser.cancelAtPeriodEnd = false;
          await subUser.save();
          await recomputeUserFallbackPlan(subUser._id, undefined, subId);
        }
      }
      res.status(200).json({ received: true, event: eventType });
      return;
    }

    if (
      eventType === 'checkout.session.expired' ||
      eventType === 'checkout.session.async_payment_failed'
    ) {
      const sessionId = obj?.id ? String(obj.id) : '';
      if (sessionId) {
        await PaymentTransaction.findOneAndUpdate(
          { provider: 'stripe', providerSessionId: sessionId, status: 'pending' },
          { $set: { status: 'failed' } }
        );
      }
      res.status(200).json({ received: true, event: eventType });
      return;
    }

    if (eventType === 'charge.refunded') {
      const paymentIntentId = obj?.payment_intent ? String(obj.payment_intent) : '';
      if (paymentIntentId) {
        const tx = await PaymentTransaction.findOne({
          provider: 'stripe',
          paymentId: paymentIntentId,
          status: 'completed'
        });
        if (tx) {
          tx.status = 'refunded';
          tx.notes = 'Marked refunded via Stripe charge.refunded webhook';
          await tx.save();
          await recomputeUserFallbackPlan(tx.userId, tx._id);
        }
      }
    }

    res.status(200).json({ received: true, event: eventType });
  } catch (err: any) {
    if (claimedEventId) {
      await releaseWebhookEventClaim('stripe', claimedEventId);
    }
    res.status(500).json({ error: safeErrorMessage(err, 'Stripe webhook processing failed.') });
  }
});
