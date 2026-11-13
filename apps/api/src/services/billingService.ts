import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { PaymentTransaction } from '../models/PaymentTransaction.js';
import { WebhookEvent, type WebhookProvider } from '../models/WebhookEvent.js';
import { logger } from '../lib/logger.js';
import {
  SystemConfig,
  applyDiscount,
  clampDiscountPercent,
  getPlanRank,
  getSystemConfig,
  invalidateSystemConfigCache,
  isAscendingUpgrade,
  isDiscountEligibleTier,
  type ISystemConfig
} from '../models/SystemConfig.js';
import { dispatchEmail } from './notify.js';
import { getEffectiveRuntimeConfig } from './runtimeConfig.js';

export class BillingError extends Error {
  status: number;
  code: string;
  isUserSafe = true;

  constructor(status: number, message: string, code = 'BILLING_ERROR') {
    super(message);
    this.name = 'BillingError';
    this.status = status;
    this.code = code;
  }
}

export class GatewayError extends Error {
  status: number;
  code: string;
  provider: string;
  isUserSafe = true;

  constructor(status: number, provider: string, message: string, code = 'GATEWAY_ERROR') {
    super(message);
    this.name = 'GatewayError';
    this.status = status;
    this.provider = provider;
    this.code = code;
  }
}

const razorpayPlanCache = new Map<string, string>();

export function clearRazorpayPlanCache(): void {
  razorpayPlanCache.clear();
}

export function buildRazorpayPlanCacheKey(params: {
  razorpayKeyId: string;
  plan: string;
  billingCycle: 'monthly' | 'annual';
  currency: 'INR' | 'USD';
  amountPaise: number;
}): string {
  const keyPrefix = (params.razorpayKeyId || 'default').replace(/[^a-zA-Z0-9]/g, '').slice(0, 14) || 'default';
  return `${keyPrefix}_${params.plan}_${params.billingCycle}_${params.currency}_${params.amountPaise}`;
}

export async function invalidateRazorpayPlanId(cacheKey: string): Promise<void> {
  razorpayPlanCache.delete(cacheKey);
  if (SystemConfig.db?.readyState === 1) {
    await SystemConfig.updateOne(
      { key: 'global' },
      { $unset: { [`razorpayPlanIds.${cacheKey}`]: '' } }
    ).catch(() => {});
    invalidateSystemConfigCache();
  }
}

/** Reuses cached Razorpay plan IDs per (keyPrefix, tier, cycle, currency, amount) or creates & caches a new one. */
export async function resolveOrCreateRazorpayPlanId(params: {
  authHeader: string;
  razorpayKeyId: string;
  plan: string;
  billingCycle: 'monthly' | 'annual';
  currency: 'INR' | 'USD';
  amountPaise: number;
}): Promise<{ planId: string; cacheKey: string }> {
  const cacheKey = buildRazorpayPlanCacheKey(params);
  const memCached = razorpayPlanCache.get(cacheKey);
  if (memCached) {
    return { planId: memCached, cacheKey };
  }

  try {
    const sysDoc = await getSystemConfig();
    const persisted = (sysDoc as any)?.razorpayPlanIds?.[cacheKey];
    if (typeof persisted === 'string' && persisted.startsWith('plan_')) {
      razorpayPlanCache.set(cacheKey, persisted);
      return { planId: persisted, cacheKey };
    }
  } catch {
    // Ignore read errors and fall through to create
  }

  const planData = await fetchGateway<any>(
    'https://api.razorpay.com/v1/plans',
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${params.authHeader}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        period: params.billingCycle === 'annual' ? 'yearly' : 'monthly',
        interval: 1,
        item: {
          name: `Unbrekt ${params.plan.toUpperCase()} (${params.billingCycle})`,
          amount: params.amountPaise,
          currency: params.currency
        },
        notes: { plan: params.plan, billingCycle: params.billingCycle }
      })
    },
    'Razorpay'
  );
  if (!planData?.id) {
    throw new GatewayError(502, 'Razorpay', 'Razorpay did not return a subscription plan ID.');
  }

  const planId = String(planData.id);
  razorpayPlanCache.set(cacheKey, planId);
  if (SystemConfig.db?.readyState === 1) {
    await SystemConfig.updateOne(
      { key: 'global' },
      { $set: { [`razorpayPlanIds.${cacheKey}`]: planId } }
    ).catch(() => {});
    invalidateSystemConfigCache();
  }

  return { planId, cacheKey };
}

/**
 * Best-effort cancellation of a superseded gateway subscription when upgrading/switching plans
 * so an older subscription neither double-bills nor emits stale cancellation webhooks later.
 */
const SAFE_GATEWAY_ID_RE = /^[A-Za-z0-9_]{4,120}$/;

function assertSafeGatewayId(id: string | null | undefined, prefix: string): id is string {
  return Boolean(id && id.startsWith(prefix) && SAFE_GATEWAY_ID_RE.test(id));
}

export async function cancelGatewaySubscriptionBestEffort(
  provider: string | null | undefined,
  subscriptionId: string | null | undefined
): Promise<void> {
  if (!provider || !assertSafeGatewayId(subscriptionId, 'sub_')) return;
  try {
    const runtime = await getEffectiveRuntimeConfig();
    if (provider === 'razorpay' && runtime.razorpayKeyId && runtime.razorpayKeySecret) {
      const auth = Buffer.from(
        `${runtime.razorpayKeyId}:${runtime.razorpayKeySecret}`,
        'utf8'
      ).toString('base64');
      await fetchGateway(
        `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ cancel_at_cycle_end: 0 })
        },
        'Razorpay',
        8000
      );
    } else if (provider === 'stripe' && runtime.stripeSecretKey) {
      await fetchGateway(
        `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(subscriptionId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${runtime.stripeSecretKey}` }
        },
        'Stripe',
        8000
      );
    }
  } catch {
    // Non-blocking best-effort cleanup of superseded gateway subscription
  }
}

export interface GatewayRefundResult {
  gatewayRefunded: boolean;
  refundId: string | null;
  provider: string;
  alreadyRefundedOnGateway?: boolean;
  message: string;
}

/**
 * Issues a live server-verified refund against Razorpay or Stripe for an admin-initiated refund.
 * Validates currency, ownership notes/metadata, and remaining refundable amount, and uses
 * gateway idempotency guards so duplicate refunds cannot occur. Never fakes success on failure.
 */
export async function issueGatewayRefund(
  tx: {
    _id: any;
    userId: any;
    orderId: string;
    plan: string;
    amount: number;
    currency: string;
    isTrial?: boolean;
    billingMode?: string;
    provider: string;
    paymentId?: string;
    providerOrderId?: string;
    providerSessionId?: string;
    providerSubscriptionId?: string;
  },
  adminEmail: string
): Promise<GatewayRefundResult> {
  const provider = String(tx.provider || '').toLowerCase();
  const amountNum = Number(tx.amount);
  const currency = String(tx.currency || 'INR').toUpperCase();

  if (tx.isTrial && amountNum === 0) {
    if (tx.billingMode === 'recurring' && tx.providerSubscriptionId) {
      await cancelGatewaySubscriptionBestEffort(provider, tx.providerSubscriptionId);
    }
    return {
      gatewayRefunded: false,
      refundId: null,
      provider,
      message: 'Free trial marked refunded and recurring subscription canceled (₹0/$0 charged).'
    };
  }

  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    throw new BillingError(
      400,
      'Cannot issue gateway refund: transaction amount is zero or invalid.',
      'INVALID_REFUND_AMOUNT'
    );
  }

  if (provider === 'upi_qr' || provider === 'manual') {
    return {
      gatewayRefunded: false,
      refundId: null,
      provider,
      message:
        'Marked refunded in database. Because this was a manual UPI/bank transfer, issue the refund directly from your UPI/bank app if pending.'
    };
  }

  const runtime = await getEffectiveRuntimeConfig();
  const expectedSubunits = Math.round(amountNum * 100);

  if (provider === 'razorpay') {
    if (!runtime.razorpayKeyId || !runtime.razorpayKeySecret) {
      throw new BillingError(
        503,
        'Razorpay credentials are not configured on the server to process an automatic refund.',
        'RAZORPAY_NOT_CONFIGURED'
      );
    }

    const auth = Buffer.from(
      `${runtime.razorpayKeyId}:${runtime.razorpayKeySecret}`,
      'utf8'
    ).toString('base64');

    let rzpPaymentId = assertSafeGatewayId(tx.paymentId, 'pay_') ? tx.paymentId : null;

    if (!rzpPaymentId && assertSafeGatewayId(tx.providerOrderId, 'order_')) {
      const orderPayments = await fetchGateway<{ items?: any[] }>(
        `https://api.razorpay.com/v1/orders/${encodeURIComponent(tx.providerOrderId)}/payments`,
        { headers: { Authorization: `Basic ${auth}` } },
        'Razorpay'
      );
      const match = (orderPayments?.items || []).find(
        (p) =>
          assertSafeGatewayId(p?.id, 'pay_') &&
          ['captured', 'refunded'].includes(String(p?.status || '').toLowerCase())
      );
      if (match?.id) rzpPaymentId = String(match.id);
    }

    if (!rzpPaymentId && assertSafeGatewayId(tx.providerSubscriptionId, 'sub_')) {
      const invoices = await fetchGateway<{ items?: any[] }>(
        `https://api.razorpay.com/v1/invoices?subscription_id=${encodeURIComponent(tx.providerSubscriptionId)}`,
        { headers: { Authorization: `Basic ${auth}` } },
        'Razorpay'
      );
      const paidInv = (invoices?.items || []).find(
        (inv) =>
          String(inv?.status || '').toLowerCase() === 'paid' &&
          assertSafeGatewayId(inv?.payment_id, 'pay_')
      );
      if (paidInv?.payment_id) rzpPaymentId = String(paidInv.payment_id);
    }

    if (!rzpPaymentId) {
      throw new BillingError(
        400,
        'Cannot issue automatic Razorpay refund: no Razorpay payment ID (pay_...) is attached to this transaction.',
        'MISSING_RAZORPAY_PAYMENT_ID'
      );
    }

    const rzpPayment = await fetchGateway<any>(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(rzpPaymentId)}`,
      { headers: { Authorization: `Basic ${auth}` } },
      'Razorpay'
    );

    if (
      rzpPayment?.currency &&
      String(rzpPayment.currency).toUpperCase() !== currency
    ) {
      throw new BillingError(400, 'Razorpay payment currency mismatch for refund.', 'CURRENCY_MISMATCH');
    }

    if (
      rzpPayment?.notes?.userId &&
      String(rzpPayment.notes.userId) !== tx.userId.toString()
    ) {
      throw new BillingError(
        403,
        'Razorpay payment ownership mismatch with transaction account.',
        'OWNERSHIP_MISMATCH'
      );
    }

    const rzpStatus = String(rzpPayment?.status || '').toLowerCase();
    const alreadyRefundedSubunits = Number(rzpPayment?.amount_refunded || 0);
    const livePaymentSubunits = Number(rzpPayment?.amount || expectedSubunits);
    const remainingSubunits = Math.max(0, livePaymentSubunits - alreadyRefundedSubunits);

    if (rzpStatus === 'refunded' || alreadyRefundedSubunits >= expectedSubunits || remainingSubunits <= 0) {
      if (tx.billingMode === 'recurring' && tx.providerSubscriptionId) {
        await cancelGatewaySubscriptionBestEffort('razorpay', tx.providerSubscriptionId);
      }
      return {
        gatewayRefunded: true,
        refundId: null,
        alreadyRefundedOnGateway: true,
        provider: 'razorpay',
        message: 'Payment was already refunded on Razorpay. Database & subscription synced.'
      };
    }

    if (rzpStatus !== 'captured') {
      throw new BillingError(
        400,
        `Cannot refund Razorpay payment in "${rzpPayment?.status || 'unknown'}" state.`,
        'INVALID_GATEWAY_PAYMENT_STATUS'
      );
    }

    const refundSubunits = Math.min(expectedSubunits, remainingSubunits);
    const refundRes = await fetchGateway<any>(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(rzpPaymentId)}/refund`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          amount: refundSubunits,
          speed: 'normal',
          receipt: tx.orderId.slice(0, 40),
          notes: {
            orderId: tx.orderId,
            refundedBy: adminEmail,
            reason: 'admin_refund'
          }
        })
      },
      'Razorpay'
    );

    if (!refundRes?.id) {
      throw new GatewayError(502, 'Razorpay', 'Razorpay did not return a refund ID.');
    }

    if (tx.billingMode === 'recurring' && tx.providerSubscriptionId) {
      await cancelGatewaySubscriptionBestEffort('razorpay', tx.providerSubscriptionId);
    }

    return {
      gatewayRefunded: true,
      refundId: String(refundRes.id),
      provider: 'razorpay',
      message: `Refunded via Razorpay (${refundRes.id}).`
    };
  }

  if (provider === 'stripe') {
    if (!runtime.stripeSecretKey) {
      throw new BillingError(
        503,
        'Stripe secret key is not configured on the server to process an automatic refund.',
        'STRIPE_NOT_CONFIGURED'
      );
    }

    let paymentIntentId = assertSafeGatewayId(tx.paymentId, 'pi_') ? tx.paymentId : null;
    let chargeId = assertSafeGatewayId(tx.paymentId, 'ch_') ? tx.paymentId : null;

    const sessionLookupId = assertSafeGatewayId(tx.providerSessionId, 'cs_')
      ? tx.providerSessionId
      : assertSafeGatewayId(tx.paymentId, 'cs_')
        ? tx.paymentId
        : null;

    if (!paymentIntentId && !chargeId && sessionLookupId) {
      const session = await fetchGateway<any>(
        `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionLookupId)}?expand[]=payment_intent`,
        { headers: { Authorization: `Bearer ${runtime.stripeSecretKey}` } },
        'Stripe'
      );
      const piRaw = session?.payment_intent;
      const piId = typeof piRaw === 'string' ? piRaw : piRaw?.id;
      if (assertSafeGatewayId(piId, 'pi_')) {
        paymentIntentId = piId;
      }
    }

    if (!paymentIntentId && !chargeId && assertSafeGatewayId(tx.providerSubscriptionId, 'sub_')) {
      const subObj = await fetchGateway<any>(
        `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(tx.providerSubscriptionId)}?expand[]=latest_invoice`,
        { headers: { Authorization: `Bearer ${runtime.stripeSecretKey}` } },
        'Stripe'
      );
      const invObj = subObj?.latest_invoice;
      const invPiRaw = invObj?.payment_intent;
      const invPiId = typeof invPiRaw === 'string' ? invPiRaw : invPiRaw?.id;
      if (assertSafeGatewayId(invPiId, 'pi_')) {
        paymentIntentId = invPiId;
      } else if (assertSafeGatewayId(invObj?.charge, 'ch_')) {
        chargeId = invObj.charge;
      }
    }

    if (!paymentIntentId && !chargeId) {
      throw new BillingError(
        400,
        'Cannot issue automatic Stripe refund: no Stripe PaymentIntent (pi_...) or Charge ID (ch_...) found on this transaction.',
        'MISSING_STRIPE_PAYMENT_INTENT'
      );
    }

    let refundSubunits = expectedSubunits;

    if (paymentIntentId) {
      const piObj = await fetchGateway<any>(
        `https://api.stripe.com/v1/payment_intents/${encodeURIComponent(paymentIntentId)}?expand[]=latest_charge`,
        { headers: { Authorization: `Bearer ${runtime.stripeSecretKey}` } },
        'Stripe'
      );

      if (piObj?.currency && String(piObj.currency).toUpperCase() !== currency) {
        throw new BillingError(400, 'Stripe payment currency mismatch for refund.', 'CURRENCY_MISMATCH');
      }

      if (piObj?.metadata?.userId && String(piObj.metadata.userId) !== tx.userId.toString()) {
        throw new BillingError(
          403,
          'Stripe payment ownership mismatch with transaction account.',
          'OWNERSHIP_MISMATCH'
        );
      }

      const latestCharge = typeof piObj?.latest_charge === 'object' ? piObj.latest_charge : null;
      const amountReceived = Number(latestCharge?.amount ?? piObj?.amount_received ?? expectedSubunits);
      const alreadyRefunded = Number(latestCharge?.amount_refunded || 0);
      const remaining = Math.max(0, amountReceived - alreadyRefunded);

      if (latestCharge?.refunded === true || alreadyRefunded >= expectedSubunits || remaining <= 0) {
        if (tx.billingMode === 'recurring' && tx.providerSubscriptionId) {
          await cancelGatewaySubscriptionBestEffort('stripe', tx.providerSubscriptionId);
        }
        return {
          gatewayRefunded: true,
          refundId: null,
          alreadyRefundedOnGateway: true,
          provider: 'stripe',
          message: 'Payment was already refunded on Stripe. Database & subscription synced.'
        };
      }

      if (String(piObj?.status || '').toLowerCase() !== 'succeeded') {
        throw new BillingError(
          400,
          `Cannot refund Stripe PaymentIntent in "${piObj?.status || 'unknown'}" state.`,
          'INVALID_GATEWAY_PAYMENT_STATUS'
        );
      }

      refundSubunits = Math.min(expectedSubunits, remaining);
    } else if (chargeId) {
      const chObj = await fetchGateway<any>(
        `https://api.stripe.com/v1/charges/${encodeURIComponent(chargeId)}`,
        { headers: { Authorization: `Bearer ${runtime.stripeSecretKey}` } },
        'Stripe'
      );

      if (chObj?.currency && String(chObj.currency).toUpperCase() !== currency) {
        throw new BillingError(400, 'Stripe charge currency mismatch for refund.', 'CURRENCY_MISMATCH');
      }

      if (chObj?.metadata?.userId && String(chObj.metadata.userId) !== tx.userId.toString()) {
        throw new BillingError(
          403,
          'Stripe charge ownership mismatch with transaction account.',
          'OWNERSHIP_MISMATCH'
        );
      }

      const amountCharged = Number(chObj?.amount ?? expectedSubunits);
      const alreadyRefunded = Number(chObj?.amount_refunded || 0);
      const remaining = Math.max(0, amountCharged - alreadyRefunded);

      if (chObj?.refunded === true || alreadyRefunded >= expectedSubunits || remaining <= 0) {
        if (tx.billingMode === 'recurring' && tx.providerSubscriptionId) {
          await cancelGatewaySubscriptionBestEffort('stripe', tx.providerSubscriptionId);
        }
        return {
          gatewayRefunded: true,
          refundId: null,
          alreadyRefundedOnGateway: true,
          provider: 'stripe',
          message: 'Charge was already refunded on Stripe. Database & subscription synced.'
        };
      }

      if (chObj?.paid === false || String(chObj?.status || '').toLowerCase() === 'failed') {
        throw new BillingError(
          400,
          `Cannot refund unpaid or failed Stripe charge (${chObj?.status || 'unpaid'}).`,
          'INVALID_GATEWAY_PAYMENT_STATUS'
        );
      }

      refundSubunits = Math.min(expectedSubunits, remaining);
    }

    const params = new URLSearchParams({
      amount: String(refundSubunits),
      reason: 'requested_by_customer',
      'metadata[orderId]': tx.orderId,
      'metadata[refundedBy]': adminEmail
    });
    if (paymentIntentId) {
      params.set('payment_intent', paymentIntentId);
    } else if (chargeId) {
      params.set('charge', chargeId);
    }

    const refundRes = await fetchGateway<any>(
      'https://api.stripe.com/v1/refunds',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${runtime.stripeSecretKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': `admin-refund-${tx.orderId}`
        },
        body: params.toString()
      },
      'Stripe'
    );

    if (!refundRes?.id) {
      throw new GatewayError(502, 'Stripe', 'Stripe did not return a refund ID.');
    }

    if (tx.billingMode === 'recurring' && tx.providerSubscriptionId) {
      await cancelGatewaySubscriptionBestEffort('stripe', tx.providerSubscriptionId);
    }

    return {
      gatewayRefunded: true,
      refundId: String(refundRes.id),
      provider: 'stripe',
      message: `Refunded via Stripe (${refundRes.id}).`
    };
  }

  throw new BillingError(
    400,
    `Automatic refunds are not supported for provider "${tx.provider}".`,
    'UNSUPPORTED_REFUND_PROVIDER'
  );
}

export function computeDefaultPeriodEnd(billingCycle?: string | null): Date {
  const days = billingCycle === 'annual' ? 365 : 30;
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

/**
 * Wraps outbound payment gateway requests (Razorpay / Stripe) with strict timeout,
 * network cause extraction (`ETIMEDOUT`, `ENOTFOUND`, `ECONNREFUSED`), and safe error formatting.
 */
export async function fetchGateway<T = any>(
  url: string,
  init: RequestInit,
  providerLabel: 'Razorpay' | 'Stripe',
  timeoutMs = 15000
): Promise<T> {
  let res: globalThis.Response;
  try {
    res = await fetch(url, {
      ...init,
      signal: init.signal ?? AbortSignal.timeout(timeoutMs)
    });
  } catch (err: any) {
    const causeCode = err?.cause?.code || err?.code || '';
    const errName = err?.name || '';
    if (errName === 'TimeoutError' || errName === 'AbortError' || causeCode === 'UND_ERR_CONNECT_TIMEOUT') {
      throw new GatewayError(
        504,
        providerLabel,
        `${providerLabel} gateway timed out after ${Math.round(timeoutMs / 1000)}s. Please try again.`,
        'GATEWAY_TIMEOUT'
      );
    }
    const detail = causeCode ? ` (${causeCode})` : '';
    throw new GatewayError(
      502,
      providerLabel,
      `Could not reach ${providerLabel} servers${detail}. Check server outbound connectivity or DNS.`,
      'GATEWAY_UNREACHABLE'
    );
  }

  const rawText = await res.text().catch(() => '');
  let parsed: any = {};
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = {};
    }
  }

  if (!res.ok) {
    const providerMessage =
      parsed?.error?.description ||
      parsed?.error?.message ||
      parsed?.message ||
      (rawText && !rawText.trim().startsWith('<')
        ? rawText.trim().slice(0, 180)
        : `HTTP ${res.status}`);

    if (res.status === 401 || res.status === 403) {
      throw new GatewayError(
        502,
        providerLabel,
        `${providerLabel} authentication failed (${providerMessage}). Verify your server .env API keys.`,
        'GATEWAY_AUTH_FAILED'
      );
    }

    throw new GatewayError(
      res.status >= 500 ? 502 : 400,
      providerLabel,
      `${providerLabel} rejected request: ${providerMessage}`,
      parsed?.error?.code || 'GATEWAY_REJECTED'
    );
  }

  return parsed as T;
}

export interface ComputedOrderPricing {
  basePerMonthAmount: number;
  discountPercent: number;
  perMonthAmount: number;
  baseAmount: number;
  recurringAmount: number;
}

/** Computes authoritative server-side pricing for a paid tier with zero client trust or unsafe fallbacks. */
export function computeServerOrderPricing(
  sys: Pick<ISystemConfig, 'plans'>,
  plan: 'developer' | 'team' | 'pro',
  billingCycle: 'monthly' | 'annual',
  currency: 'INR' | 'USD'
): ComputedOrderPricing {
  const tierConfig = sys.plans.find((p) => p.id === plan);
  if (!tierConfig) {
    throw new BillingError(
      500,
      `Pricing tier "${plan}" is not configured on the server.`,
      'PLAN_CONFIG_MISSING'
    );
  }

  const rawPrice =
    currency === 'INR' ? tierConfig.pricing?.inr?.[billingCycle] : tierConfig.pricing?.usd?.[billingCycle];

  if (typeof rawPrice !== 'number' || !Number.isFinite(rawPrice) || rawPrice <= 0) {
    throw new BillingError(
      500,
      `Invalid server pricing configuration for ${plan.toUpperCase()} (${currency} ${billingCycle}).`,
      'INVALID_TIER_PRICE'
    );
  }

  const discountPercent = isDiscountEligibleTier(tierConfig.id)
    ? clampDiscountPercent(
        billingCycle === 'annual' ? tierConfig.annualDiscountPercent : tierConfig.monthlyDiscountPercent
      )
    : 0;

  const perMonthAmount = applyDiscount(rawPrice, discountPercent);
  const baseAmount = billingCycle === 'annual' ? rawPrice * 12 : rawPrice;
  const recurringAmount = billingCycle === 'annual' ? perMonthAmount * 12 : perMonthAmount;

  return {
    basePerMonthAmount: rawPrice,
    discountPercent,
    perMonthAmount,
    baseAmount,
    recurringAmount
  };
}

/**
 * Atomically marks a transaction completed once and upgrades the user's tier if strictly ascending.
 * Handles 7-day trial atomic claiming (`hasUsedTrial`) and syncs recurring subscription metadata.
 */
export async function activatePaidTransaction(params: {
  txId: any;
  paymentId: string;
  notes?: string;
  subscriptionId?: string;
  customerId?: string;
  currentPeriodEnd?: Date;
  subscriptionStatus?: 'active' | 'trialing';
}): Promise<{ activated: boolean; tx: any; user: any }> {
  const existingPre = await PaymentTransaction.findById(params.txId).lean();
  if (!existingPre) {
    throw new BillingError(404, 'Payment transaction record not found.', 'TX_NOT_FOUND');
  }

  // Never allow delayed checkout verification or webhooks to reactivate a refunded transaction
  if (existingPre.status === 'refunded') {
    const existingUser = await User.findById(existingPre.userId);
    return { activated: false, tx: existingPre, user: existingUser };
  }

  const now = new Date();
  let claimedTrialEnd: Date | undefined;

  // Enforce one-trial-per-account atomically before marking a trial order completed
  if (existingPre.isTrial && existingPre.status !== 'completed') {
    const trialDays = Math.min(30, Math.max(1, Number(existingPre.trialDays) || 7));
    claimedTrialEnd =
      params.currentPeriodEnd || new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000);

    const trialLockUser = await User.findOneAndUpdate(
      { _id: existingPre.userId, hasUsedTrial: { $ne: true } },
      {
        $set: {
          hasUsedTrial: true,
          trialStartedAt: now,
          trialEndsAt: claimedTrialEnd,
          trialPlan: existingPre.plan
        }
      },
      { new: true }
    );

    if (!trialLockUser) {
      await PaymentTransaction.findByIdAndUpdate(existingPre._id, {
        $set: {
          status: 'failed',
          notes: 'Rejected: free trial already claimed by this account.'
        }
      }).catch(() => {});
      throw new BillingError(
        409,
        'Your account has already used its one-time free trial.',
        'TRIAL_ALREADY_USED'
      );
    }
  }

  let updatedTx: any = null;
  try {
    updatedTx = await PaymentTransaction.findOneAndUpdate(
      {
        _id: params.txId,
        status: { $in: ['pending', 'pending_approval', 'failed'] }
      },
      {
        $set: {
          status: 'completed',
          paymentId: params.paymentId,
          ...(params.subscriptionId ? { providerSubscriptionId: params.subscriptionId } : {}),
          ...(params.notes ? { notes: params.notes } : {})
        }
      },
      { new: true }
    );
  } catch (err: any) {
    if (err?.code === 11000) {
      throw new BillingError(
        409,
        'This payment reference / UTR has already been claimed by another order.',
        'DUPLICATE_PAYMENT_REFERENCE'
      );
    }
    throw err;
  }

  if (!updatedTx) {
    const existing = await PaymentTransaction.findById(params.txId);
    const existingUser = existing ? await User.findById(existing.userId) : null;
    if (
      existing &&
      existing.status === 'completed' &&
      existingUser &&
      (existing.billingMode === 'recurring' || params.subscriptionId)
    ) {
      let needsSave = false;
      if (params.subscriptionId && existingUser.subscriptionId !== params.subscriptionId) {
        existingUser.subscriptionId = params.subscriptionId;
        needsSave = true;
      }
      if (params.customerId && existingUser.subscriptionCustomerId !== params.customerId) {
        existingUser.subscriptionCustomerId = params.customerId;
        needsSave = true;
      }
      if (params.currentPeriodEnd) {
        existingUser.subscriptionCurrentPeriodEnd = params.currentPeriodEnd;
        needsSave = true;
      }
      if (needsSave) {
        await existingUser.save();
      }
    }
    return { activated: false, tx: existing, user: existingUser };
  }

  const user = await User.findById(updatedTx.userId);
  if (user) {
    let userChanged = false;
    if (isAscendingUpgrade(user.plan, updatedTx.plan)) {
      user.plan = updatedTx.plan;
      userChanged = true;
    }

    const effectiveSubId = params.subscriptionId || updatedTx.providerSubscriptionId;
    if (updatedTx.billingMode === 'recurring' || effectiveSubId || updatedTx.isTrial) {
      const prevSubId = user.subscriptionId;
      const prevProvider = user.subscriptionProvider;
      const prevSubStatus = user.subscriptionStatus || '';
      const shouldCancelSupersededSub = Boolean(
        prevSubId &&
          effectiveSubId &&
          prevSubId !== effectiveSubId &&
          (prevProvider === 'razorpay' || prevProvider === 'stripe') &&
          ['active', 'trialing', 'authenticated', 'past_due'].includes(prevSubStatus)
      );

      if (updatedTx.provider === 'stripe' || updatedTx.provider === 'razorpay') {
        user.subscriptionProvider = updatedTx.provider;
      } else {
        user.subscriptionProvider = null;
      }
      if (effectiveSubId) {
        user.subscriptionId = effectiveSubId;
      }
      if (params.customerId) {
        user.subscriptionCustomerId = params.customerId;
      }

      const nextStatus =
        params.subscriptionStatus || (updatedTx.isTrial ? 'trialing' : 'active');
      user.subscriptionStatus = nextStatus;
      user.subscriptionBillingCycle = updatedTx.billingCycle;
      user.subscriptionCurrentPeriodEnd =
        params.currentPeriodEnd ||
        claimedTrialEnd ||
        computeDefaultPeriodEnd(updatedTx.billingCycle);
      user.cancelAtPeriodEnd = false;
      userChanged = true;

      if (shouldCancelSupersededSub) {
        cancelGatewaySubscriptionBestEffort(prevProvider, prevSubId).catch(() => {});
      }
    }

    if (userChanged) {
      await user.save();
    }

    const runtime = await getEffectiveRuntimeConfig();
    const subject = updatedTx.isTrial
      ? `[Unbrekt] Your ${updatedTx.trialDays || 7}-Day ${updatedTx.plan.toUpperCase()} Trial is Active`
      : `[Unbrekt] Your ${updatedTx.plan.toUpperCase()} Subscription is Now Active!`;
    const body = updatedTx.isTrial
      ? `Hello ${user.name || 'there'},\n\nYour ${updatedTx.trialDays || 7}-day ₹0 trial for Unbrekt ${updatedTx.plan.toUpperCase()} is now active.\nAuto-pay is scheduled at ${updatedTx.currency} ${updatedTx.recurringAmount || ''} / ${updatedTx.billingCycle} after the trial ends unless cancelled beforehand in Account Settings.\n\nReference: ${params.paymentId}\n\nThank you for choosing Unbrekt!`
      : `Hello ${user.name || 'there'},\n\nYour ${updatedTx.plan.toUpperCase()} payment (Order: ${updatedTx.orderId}, Ref: ${params.paymentId}) has been verified.\nYour workspace is now active on the ${updatedTx.plan.toUpperCase()} tier.\n\nThank you for choosing Unbrekt!`;

    dispatchEmail(user.email, subject, body, undefined, {
      from: runtime.emailSupportFrom,
      replyTo: runtime.emailReplyTo
    }).catch(() => {});
  }

  return { activated: true, tx: updatedTx, user };
}

/** Recomputes a user's highest remaining non-refunded / non-canceled plan tier after a refund or subscription end. */
export async function recomputeUserFallbackPlan(
  userId: any,
  excludeTxId?: any,
  excludeSubscriptionId?: string
): Promise<void> {
  const user = await User.findById(userId);
  if (!user) return;

  const remainingCompleted = await PaymentTransaction.find({
    userId: user._id,
    status: 'completed',
    ...(excludeTxId ? { _id: { $ne: excludeTxId } } : {})
  })
    .select('plan billingMode providerSubscriptionId')
    .lean();

  let fallbackPlan = 'free';
  for (const row of remainingCompleted) {
    if (excludeSubscriptionId && row.providerSubscriptionId === excludeSubscriptionId) {
      continue;
    }
    if (row.billingMode === 'recurring') {
      const subStillActive = Boolean(
        user.subscriptionId &&
          row.providerSubscriptionId === user.subscriptionId &&
          !['canceled', 'halted', 'none', 'completed'].includes(user.subscriptionStatus || '')
      );
      if (!subStillActive) continue;
    }
    if (getPlanRank(row.plan) > getPlanRank(fallbackPlan)) {
      fallbackPlan = row.plan;
    }
  }
  user.plan = fallbackPlan as any;
  await user.save();
}

/**
 * Checks expired subscriptions & ended trials that may have missed a webhook (with a 6-hour grace buffer).
 * Queries Razorpay/Stripe live status when possible before downgrading so genuine renewals are never interrupted.
 */
export async function sweepExpiredSubscriptions(nowMs = Date.now()): Promise<{ checked: number; downgraded: number; renewed: number }> {
  const graceCutoff = new Date(nowMs - 6 * 60 * 60 * 1000);
  const candidates = await User.find({
    plan: { $ne: 'free' },
    subscriptionCurrentPeriodEnd: { $ne: null, $lt: graceCutoff },
    subscriptionStatus: { $in: ['active', 'trialing', 'authenticated', 'past_due', 'canceled'] }
  }).limit(100);

  if (candidates.length === 0) {
    return { checked: 0, downgraded: 0, renewed: 0 };
  }

  const runtime = await getEffectiveRuntimeConfig();
  let downgraded = 0;
  let renewed = 0;

  for (const user of candidates) {
    try {
      if (user.subscriptionId && user.subscriptionProvider === 'razorpay' && runtime.razorpayKeyId && runtime.razorpayKeySecret) {
        const auth = Buffer.from(`${runtime.razorpayKeyId}:${runtime.razorpayKeySecret}`, 'utf8').toString('base64');
        const sub = await fetchGateway<any>(
          `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(user.subscriptionId)}`,
          { headers: { Authorization: `Basic ${auth}` } },
          'Razorpay',
          8000
        ).catch(() => null);

        if (sub && sub.status === 'active' && sub.current_end) {
          const remoteEndMs = Number(sub.current_end) * 1000;
          if (remoteEndMs > nowMs) {
            user.subscriptionStatus = 'active';
            user.cancelAtPeriodEnd = false;
            user.subscriptionCurrentPeriodEnd = new Date(remoteEndMs);
            await user.save();
            renewed += 1;
            continue;
          }
        }
      } else if (user.subscriptionId && user.subscriptionProvider === 'stripe' && runtime.stripeSecretKey) {
        const sub = await fetchGateway<any>(
          `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(user.subscriptionId)}`,
          { headers: { Authorization: `Bearer ${runtime.stripeSecretKey}` } },
          'Stripe',
          8000
        ).catch(() => null);

        if (sub && (sub.status === 'active' || sub.status === 'trialing') && sub.current_period_end) {
          const remoteEndMs = Number(sub.current_period_end) * 1000;
          if (remoteEndMs > nowMs) {
            user.subscriptionStatus = sub.status;
            user.cancelAtPeriodEnd = Boolean(sub.cancel_at_period_end);
            user.subscriptionCurrentPeriodEnd = new Date(remoteEndMs);
            await user.save();
            renewed += 1;
            continue;
          }
        }
      }

      user.subscriptionStatus = 'canceled';
      user.cancelAtPeriodEnd = false;
      await user.save();
      await recomputeUserFallbackPlan(user._id, undefined, user.subscriptionId || undefined);
      downgraded += 1;
    } catch {
      // Non-fatal individual user sweep failure
    }
  }

  return { checked: candidates.length, downgraded, renewed };
}

/**
 * Claims an idempotency record for an inbound webhook delivery so replays return 200 without duplicate processing.
 */
export async function claimWebhookEvent(
  provider: WebhookProvider,
  eventId: string,
  eventType: string
): Promise<boolean> {
  const cleanId = (eventId || '').trim();
  if (!cleanId) return true;
  if (
    mongoose.connection.readyState !== 1 &&
    typeof (WebhookEvent.create as any)?.mock === 'undefined'
  ) {
    return true;
  }
  try {
    await WebhookEvent.create({
      provider,
      eventId: cleanId,
      eventType: eventType || 'unknown',
      processedAt: new Date()
    });
    return true;
  } catch (err: any) {
    if (err?.code === 11000) {
      logger.info('webhook.duplicate_ignored', { provider, eventId: cleanId, eventType });
      return false;
    }
    throw err;
  }
}

/** Releases a webhook idempotency claim when transient internal processing fails so gateway retries succeed. */
export async function releaseWebhookEventClaim(
  provider: WebhookProvider,
  eventId: string
): Promise<void> {
  const cleanId = (eventId || '').trim();
  if (!cleanId) return;
  if (
    mongoose.connection.readyState !== 1 &&
    typeof (WebhookEvent.deleteOne as any)?.mock === 'undefined'
  ) {
    return;
  }
  await WebhookEvent.deleteOne({ provider, eventId: cleanId }).catch(() => {});
}

/**
 * Reconciles stale pending Razorpay/Stripe checkout transactions against live provider APIs
 * in case customer closed the browser or webhook delivery was missed.
 */
export async function reconcilePendingTransactions(
  minAgeMinutes = 15,
  limit = 50
): Promise<{ checked: number; reconciled: number; expired: number }> {
  const ageCutoff = new Date(Date.now() - Math.max(1, minAgeMinutes) * 60 * 1000);
  const expireCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const pending = await PaymentTransaction.find({
    status: 'pending',
    provider: { $in: ['razorpay', 'stripe'] },
    createdAt: { $lte: ageCutoff }
  })
    .sort({ createdAt: 1 })
    .limit(limit);

  if (pending.length === 0) {
    return { checked: 0, reconciled: 0, expired: 0 };
  }

  const runtime = await getEffectiveRuntimeConfig();
  let reconciled = 0;
  let expired = 0;

  for (const tx of pending) {
    try {
      if (
        tx.provider === 'razorpay' &&
        tx.providerOrderId &&
        runtime.razorpayKeyId &&
        runtime.razorpayKeySecret
      ) {
        const auth = Buffer.from(`${runtime.razorpayKeyId}:${runtime.razorpayKeySecret}`, 'utf8').toString('base64');
        const list = await fetchGateway<{ items?: any[] }>(
          `https://api.razorpay.com/v1/orders/${encodeURIComponent(tx.providerOrderId)}/payments`,
          { headers: { Authorization: `Basic ${auth}` } },
          'Razorpay',
          8000
        ).catch(() => null);

        const captured = list?.items?.find((p: any) => p.status === 'captured');
        if (captured?.id) {
          await activatePaidTransaction({
            txId: tx._id,
            paymentId: String(captured.id),
            notes: 'Recovered by server-side Razorpay reconciliation job'
          });
          reconciled += 1;
          continue;
        }
      } else if (
        tx.provider === 'stripe' &&
        tx.providerSessionId &&
        runtime.stripeSecretKey
      ) {
        const session = await fetchGateway<any>(
          `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(tx.providerSessionId)}`,
          { headers: { Authorization: `Bearer ${runtime.stripeSecretKey}` } },
          'Stripe',
          8000
        ).catch(() => null);

        if (session?.payment_status === 'paid') {
          await activatePaidTransaction({
            txId: tx._id,
            paymentId: String(session.payment_intent || session.id),
            subscriptionId:
              typeof session.subscription === 'string' ? session.subscription : undefined,
            notes: 'Recovered by server-side Stripe reconciliation job'
          });
          reconciled += 1;
          continue;
        }
      }

      if (tx.createdAt && new Date(tx.createdAt).getTime() < expireCutoff.getTime()) {
        tx.status = 'failed';
        tx.notes = `${tx.notes ? `${tx.notes} | ` : ''}Auto-expired after 24h unresolved pending state`;
        await tx.save();
        expired += 1;
      }
    } catch (err: any) {
      logger.warn('billing.reconcile_tx_error', { txId: String(tx._id), error: err?.message });
    }
  }

  return { checked: pending.length, reconciled, expired };
}
