import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { config } from '../config.js';
import { requireAuth } from '../middleware/auth.js';
import { User } from '../models/User.js';
import { PaymentTransaction } from '../models/PaymentTransaction.js';
import { dispatchEmail } from '../services/notify.js';

export const billingRouter = Router();

const PLAN_PRICES: Record<string, { inr: { monthly: number; annual: number }; usd: { monthly: number; annual: number } }> = {
  developer: { inr: { monthly: 1499, annual: 14990 }, usd: { monthly: 19, annual: 190 } },
  team: { inr: { monthly: 3999, annual: 39990 }, usd: { monthly: 49, annual: 490 } },
  pro: { inr: { monthly: 9999, annual: 99990 }, usd: { monthly: 129, annual: 1290 } },
  enterprise: { inr: { monthly: 24999, annual: 249990 }, usd: { monthly: 299, annual: 2990 } }
};

/** Returns public billing runtime configuration determined by environment variables. */
billingRouter.get('/config', (req: Request, res: Response) => {
  res.json({
    paymentsEnabled: config.PAYMENTS_ENABLED,
    provider: config.PAYMENT_PROVIDER,
    upi: {
      vpa: config.UPI_VPA,
      payeeName: config.UPI_PAYEE_NAME
    },
    razorpayKeyId: config.RAZORPAY_KEY_ID || null,
    stripePublishableKey: config.STRIPE_PUBLISHABLE_KEY || null,
    prices: PLAN_PRICES
  });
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
    const planPriceObj = PLAN_PRICES[plan];
    const amount = currency === 'INR' ? planPriceObj.inr[billingCycle] : planPriceObj.usd[billingCycle];

    // If payments disabled in .env, respond gracefully with beta message
    if (!config.PAYMENTS_ENABLED) {
      res.status(200).json({
        enabled: false,
        message: 'Online checkout is currently invitation-only. Contact the DepSense admin (satyaravi612@gmail.com) for complimentary early-access tier upgrades.',
        plan,
        amount,
        currency
      });
      return;
    }

    const orderId = `ORD_${Date.now()}_${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const user = req.user!;

    // Create record in database
    await PaymentTransaction.create({
      userId: user.id,
      userEmail: user.email,
      orderId,
      plan,
      billingCycle,
      amount,
      currency,
      provider: config.PAYMENT_PROVIDER,
      status: 'pending'
    });

    let upiUrl = '';
    if (config.PAYMENT_PROVIDER === 'upi_qr' || currency === 'INR') {
      const vpa = config.UPI_VPA || 'satyaravi612@gmail.com';
      const payee = config.UPI_PAYEE_NAME || 'DepSense Technologies';
      const note = `DepSense ${plan.toUpperCase()} ${orderId}`;
      upiUrl = `upi://pay?pa=${encodeURIComponent(vpa)}&pn=${encodeURIComponent(payee)}&am=${amount}&tn=${encodeURIComponent(note)}&cu=INR`;
    }

    res.json({
      enabled: true,
      orderId,
      plan,
      billingCycle,
      amount,
      currency,
      provider: config.PAYMENT_PROVIDER,
      upiUrl,
      upiVpa: config.UPI_VPA,
      upiPayeeName: config.UPI_PAYEE_NAME,
      razorpayKeyId: config.RAZORPAY_KEY_ID
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to initialize payment order.' });
  }
});

const verifyPaymentSchema = z.object({
  orderId: z.string().min(1),
  paymentId: z.string().optional(),
  signature: z.string().optional(),
  notes: z.string().optional()
});

/** Verifies completed payment or logs UPI reference ID, then upgrades user subscription tier. */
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

    // Razorpay signature verification if configured
    if (transaction.provider === 'razorpay' && config.RAZORPAY_KEY_SECRET && signature && paymentId) {
      const generatedSignature = crypto
        .createHmac('sha256', config.RAZORPAY_KEY_SECRET)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');

      if (generatedSignature !== signature) {
        transaction.status = 'failed';
        await transaction.save();
        res.status(400).json({ error: 'Payment signature verification failed.' });
        return;
      }
    }

    // Mark transaction complete & save reference
    transaction.status = 'completed';
    transaction.paymentId = paymentId || `UPI_${Date.now()}`;
    if (notes) transaction.notes = notes;
    await transaction.save();

    // Upgrade user tier in database
    const user = await User.findById(req.user!.id);
    if (user) {
      user.plan = transaction.plan;
      await user.save();
    }

    // Notify Super Admin of the upgrade
    dispatchEmail(
      'satyaravi612@gmail.com',
      `[DepSense Upgrade] User upgraded to ${transaction.plan.toUpperCase()}`,
      `
      <div style="font-family: -apple-system, sans-serif; max-width: 600px; padding: 24px; border: 1px solid #DCD8CB; border-radius: 8px;">
        <h2 style="color: #0D0D0C; margin-top: 0;">Subscription Plan Upgrade</h2>
        <p>A user has successfully upgraded their DepSense subscription:</p>
        <ul>
          <li><strong>User:</strong> ${user?.email} (${user?.name || 'N/A'})</li>
          <li><strong>New Plan:</strong> ${transaction.plan.toUpperCase()}</li>
          <li><strong>Billing Cycle:</strong> ${transaction.billingCycle}</li>
          <li><strong>Amount:</strong> ${transaction.currency} ${transaction.amount}</li>
          <li><strong>Order ID:</strong> ${transaction.orderId}</li>
          <li><strong>Payment Ref / UTR:</strong> ${transaction.paymentId || 'N/A'}</li>
          <li><strong>Provider:</strong> ${transaction.provider}</li>
        </ul>
        <p style="color: #6B675C; font-size: 12px; margin-top: 24px;">DepSense Automated Governance System</p>
      </div>
      `
    ).catch(() => {});

    res.json({
      success: true,
      message: `Successfully upgraded to ${transaction.plan.toUpperCase()} tier!`,
      plan: transaction.plan
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Payment verification failed.' });
  }
});
