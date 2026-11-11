import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { config, isSuperAdminEmail } from '../config.js';
import { requireAuth } from '../middleware/auth.js';
import { User } from '../models/User.js';
import { PaymentTransaction } from '../models/PaymentTransaction.js';
import {
  applyDiscount,
  clampDiscountPercent,
  getPlanRank,
  getSystemConfig,
  isAscendingUpgrade,
  isDiscountEligibleTier
} from '../models/SystemConfig.js';
import { dispatchEmail } from '../services/notify.js';

export const billingRouter = Router();

/** Returns public billing runtime configuration & dynamic pricing controlled by Super-Admin. */
billingRouter.get('/config', async (_req: Request, res: Response) => {
  try {
    const sys = await getSystemConfig();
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

    res.json({
      paymentsEnabled: sys.paymentsEnabled,
      provider: sys.paymentProvider,
      upi: {
        vpa: sys.upiVpa,
        payeeName: sys.upiPayeeName
      },
      razorpayKeyId: config.RAZORPAY_KEY_ID || null,
      stripePublishableKey: config.STRIPE_PUBLISHABLE_KEY || null,
      prices: pricesMap,
      plans: normalizedPlans,
      maintenanceMode: sys.maintenanceMode,
      maintenanceMessage: sys.maintenanceMessage
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to load billing configuration.' });
  }
});

const createOrderSchema = z.object({
  plan: z.enum(['developer', 'team', 'pro', 'enterprise']),
  billingCycle: z.enum(['monthly', 'annual']).default('monthly'),
  currency: z.enum(['INR', 'USD']).default('INR')
});

/** Initiates a new subscription payment order (UPI QR, Razorpay, or Stripe). */
billingRouter.post('/create-order', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = createOrderSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid order parameters.' });
      return;
    }

    const { plan, billingCycle, currency } = parse.data;
    const currentUserPlan = (req.user?.plan || 'free').toLowerCase();
    if (!isAscendingUpgrade(currentUserPlan, plan)) {
      const sameTier = getPlanRank(currentUserPlan) === getPlanRank(plan);
      res.status(400).json({
        error: sameTier
          ? `You are already subscribed to the ${plan.toUpperCase()} tier.`
          : `Downgrading from ${currentUserPlan.toUpperCase()} to ${plan.toUpperCase()} is not allowed via self-serve checkout. Only ascending tier upgrades are supported.`
      });
      return;
    }

    const sys = await getSystemConfig();
    const tierConfig = sys.plans.find((p) => p.id === plan);

    const basePerMonthAmount = tierConfig
      ? currency === 'INR'
        ? tierConfig.pricing.inr[billingCycle]
        : tierConfig.pricing.usd[billingCycle]
      : 1499;

    const discountPercent =
      tierConfig && isDiscountEligibleTier(tierConfig.id)
        ? clampDiscountPercent(
            billingCycle === 'annual'
              ? tierConfig.annualDiscountPercent
              : tierConfig.monthlyDiscountPercent
          )
        : 0;

    const perMonthAmount = applyDiscount(basePerMonthAmount, discountPercent);
    const baseAmount = billingCycle === 'annual' ? basePerMonthAmount * 12 : basePerMonthAmount;
    const amount = billingCycle === 'annual' ? perMonthAmount * 12 : perMonthAmount;

    if (!sys.paymentsEnabled) {
      res.status(200).json({
        enabled: false,
        message:
          'Online checkout is currently invitation-only. Submit a payment request or contact the Unbrekt administrator for tier activation.',
        plan,
        baseAmount,
        discountPercent,
        perMonthAmount,
        amount,
        currency
      });
      return;
    }

    const orderId = `ORD_${Date.now()}_${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const user = req.user!;

    await PaymentTransaction.create({
      userId: user.id,
      userEmail: user.email,
      orderId,
      plan,
      billingCycle,
      amount,
      currency,
      provider: sys.paymentProvider,
      status: 'pending'
    });

    let upiUrl = '';
    if (sys.paymentProvider === 'upi_qr' || currency === 'INR') {
      const vpa = sys.upiVpa || config.UPI_VPA;
      const payee = sys.upiPayeeName || config.UPI_PAYEE_NAME;
      const note = `Unbrekt ${plan.toUpperCase()} ${orderId}`;
      upiUrl = `upi://pay?pa=${encodeURIComponent(vpa)}&pn=${encodeURIComponent(payee)}&am=${amount}&tn=${encodeURIComponent(note)}&cu=INR`;
    }

    res.json({
      enabled: true,
      orderId,
      plan,
      billingCycle,
      baseAmount,
      discountPercent,
      perMonthAmount,
      amount,
      currency,
      provider: sys.paymentProvider,
      upiUrl,
      upiVpa: sys.upiVpa,
      upiPayeeName: sys.upiPayeeName,
      razorpayKeyId: config.RAZORPAY_KEY_ID
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to initialize payment order.' });
  }
});

const verifyPaymentSchema = z.object({
  orderId: z.string().min(1),
  paymentId: z.string().min(4, 'Valid Payment ID or 12-digit UPI UTR reference is required').max(120),
  signature: z.string().optional(),
  notes: z.string().max(500).optional()
});

/**
 * Verifies completed payment cryptographic signature (Razorpay) or queues UPI UTR reference
 * for Super-Admin verification before upgrading user subscription tier.
 */
billingRouter.post('/verify', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const parse = verifyPaymentSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: parse.error.issues[0]?.message || 'Invalid verification data.' });
      return;
    }

    const { orderId, paymentId, signature, notes } = parse.data;
    const transaction = await PaymentTransaction.findOne({ orderId, userId: req.user!.id });

    if (!transaction) {
      res.status(404).json({ error: 'Order not found or unauthorized.' });
      return;
    }

    if (transaction.status === 'completed') {
      res.status(400).json({ error: 'This order has already been processed.' });
      return;
    }

    const isCallerAdmin = req.user!.role === 'admin' || isSuperAdminEmail(req.user!.email);

    // Case 1: Cryptographically verified Razorpay payment
    if (transaction.provider === 'razorpay') {
      if (!config.RAZORPAY_KEY_SECRET || !signature || !paymentId) {
        res.status(400).json({
          error: 'Razorpay cryptographic signature and payment ID are required for verification.'
        });
        return;
      }

      const generatedSignature = crypto
        .createHmac('sha256', config.RAZORPAY_KEY_SECRET)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');

      const sigBuf = Buffer.from(signature, 'utf8');
      const genBuf = Buffer.from(generatedSignature, 'utf8');
      if (sigBuf.length !== genBuf.length || !crypto.timingSafeEqual(sigBuf, genBuf)) {
        transaction.status = 'failed';
        await transaction.save();
        res.status(400).json({ error: 'Payment signature verification failed.' });
        return;
      }

      transaction.status = 'completed';
      transaction.paymentId = paymentId.trim();
      if (notes) transaction.notes = notes.trim();
      await transaction.save();

      const user = await User.findById(req.user!.id);
      if (user && isAscendingUpgrade(user.plan, transaction.plan)) {
        user.plan = transaction.plan;
        await user.save();
      }

      res.json({
        success: true,
        status: 'completed',
        plan: transaction.plan,
        orderId: transaction.orderId,
        message: `Successfully upgraded to ${transaction.plan.toUpperCase()} tier.`
      });
      return;
    }

    // Case 2: UPI QR / Manual UTR Reference — Queue for Super-Admin verification unless caller is Admin
    transaction.paymentId = paymentId.trim();
    if (notes) transaction.notes = notes.trim();

    if (isCallerAdmin) {
      transaction.status = 'completed';
      await transaction.save();

      const user = await User.findById(req.user!.id);
      if (user && isAscendingUpgrade(user.plan, transaction.plan)) {
        user.plan = transaction.plan;
        await user.save();
      }

      res.json({
        success: true,
        status: 'completed',
        plan: transaction.plan,
        orderId: transaction.orderId,
        message: `Admin self-upgrade to ${transaction.plan.toUpperCase()} completed.`
      });
      return;
    }

    // Standard user UPI / manual submission -> pending_approval (prevents unverified free tier upgrades)
    transaction.status = 'pending_approval';
    await transaction.save();

    const user = await User.findById(req.user!.id);
    const adminRecipient = config.SUPERADMIN_EMAILS.split(',')[0]?.trim() || 'satyaravi612@gmail.com';

    dispatchEmail(
      adminRecipient,
      `[Unbrekt Action Required] Verify Payment UTR for ${transaction.plan.toUpperCase()}`,
      `A user submitted a payment reference for manual verification:\n\nUser: ${user?.email}\nPlan: ${transaction.plan.toUpperCase()} (${transaction.billingCycle})\nAmount: ${transaction.currency} ${transaction.amount}\nOrder ID: ${transaction.orderId}\nUTR / Payment Ref: ${transaction.paymentId}\n\nApprove or reject this transaction in the Unbrekt Super-Admin Dashboard (/admin).`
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
    res.status(500).json({ error: err.message || 'Payment verification failed.' });
  }
});
