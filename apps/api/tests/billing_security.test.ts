import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, it, mock } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.UNBREKT_SKIP_BOOTSTRAP = '1';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/unbrekt_test_unused';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_unbrekt_security_suite_2026_!@#';
process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.APP_URL = 'http://localhost:7509';
process.env.API_URL = 'http://localhost:4730';
process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_test_webhook_secret_1234567890';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_stripe_secret_1234567890';
process.env.RAZORPAY_KEY_ID = 'rzp_test_key_id';
process.env.RAZORPAY_KEY_SECRET = 'rzp_test_key_secret';
process.env.STRIPE_SECRET_KEY = 'sk_test_stripe_secret';
delete process.env.RESEND_API_KEY;
delete process.env.SMTP_HOST;
delete process.env.SMTP_USER;
delete process.env.SMTP_PASS;

const jwt = (await import('jsonwebtoken')).default;
const { config } = await import('../src/config.js');
const { app } = await import('../src/index.js');
const { User } = await import('../src/models/User.js');
const { PaymentTransaction } = await import('../src/models/PaymentTransaction.js');
const { AdminAuditLog } = await import('../src/models/AdminAuditLog.js');
const { DEFAULT_PLAN_TIERS, SystemConfig, invalidateSystemConfigCache } = await import(
  '../src/models/SystemConfig.js'
);
const {
  BillingError,
  GatewayError,
  computeServerOrderPricing,
  fetchGateway,
  sweepExpiredSubscriptions
} = await import('../src/services/billingService.js');
const { safeErrorMessage } = await import('../src/lib/security.js');

function makeQueryStub<T>(value: T) {
  const query: any = {
    select: () => query,
    lean: async () => value,
    sort: () => query,
    skip: () => query,
    limit: () => query,
    populate: () => query,
    then: (resolve: (v: T) => any, reject?: (e: any) => any) =>
      Promise.resolve(value).then(resolve, reject),
    catch: (reject: (e: any) => any) => Promise.resolve(value).catch(reject)
  };
  return query;
}

const nativeFetch = globalThis.fetch;

describe('Billing Security, Trial Controls & Gateway Diagnostics Suite', () => {
  let server: http.Server;
  let baseUrl: string;

  before(async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as any;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('rejects missing or zero tier prices cleanly instead of falling back to hardcoded amounts', () => {
    assert.throws(
      () =>
        computeServerOrderPricing(
          { plans: DEFAULT_PLAN_TIERS.filter((t) => t.id !== 'developer') as any },
          'developer',
          'monthly',
          'INR'
        ),
      (err: any) => err instanceof BillingError && err.status === 500 && err.code === 'PLAN_CONFIG_MISSING'
    );

    const brokenPlans = DEFAULT_PLAN_TIERS.map((t) =>
      t.id === 'team' ? { ...t, pricing: { inr: { monthly: 0, annual: 0 }, usd: t.pricing.usd } } : t
    );
    assert.throws(
      () => computeServerOrderPricing({ plans: brokenPlans as any }, 'team', 'monthly', 'INR'),
      (err: any) => err instanceof BillingError && err.status === 500 && err.code === 'INVALID_TIER_PRICE'
    );
  });

  it('fetchGateway preserves real timeout, DNS/network, and 401 auth errors even under production safeErrorMessage', async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const timeoutStub = mock.method(globalThis, 'fetch', async () => {
      const err: any = new Error('The operation was aborted due to timeout');
      err.name = 'TimeoutError';
      throw err;
    });

    try {
      await assert.rejects(
        () => fetchGateway('https://api.razorpay.com/v1/orders', { method: 'POST' }, 'Razorpay', 15000),
        (err: any) => {
          assert.ok(err instanceof GatewayError);
          assert.equal(err.status, 504);
          assert.match(safeErrorMessage(err, 'Fallback'), /timed out after 15s/i);
          return true;
        }
      );
    } finally {
      timeoutStub.mock.restore();
    }

    const authStub = mock.method(globalThis, 'fetch', async () => {
      return new Response(
        JSON.stringify({ error: { description: 'Authentication failed' } }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    });

    try {
      await assert.rejects(
        () => fetchGateway('https://api.razorpay.com/v1/orders', { method: 'POST' }, 'Razorpay', 15000),
        (err: any) => {
          assert.ok(err instanceof GatewayError);
          assert.equal(err.status, 502);
          assert.match(safeErrorMessage(err, 'Fallback'), /authentication failed/i);
          return true;
        }
      );
    } finally {
      authStub.mock.restore();
      process.env.NODE_ENV = prevEnv;
    }
  });

  it('rejects Razorpay /verify when payment owner notes or captured amount are tampered despite valid HMAC', async () => {
    invalidateSystemConfigCache();
    const USER_A = '507f1f77bcf86cd799439801';
    const USER_B = '507f1f77bcf86cd799439802';
    const orderId = 'ORD_TAMPER_001';
    const rzpOrderId = 'order_tamper_001';

    const userRecord: any = {
      _id: USER_A,
      email: 'alice@unbrekt.com',
      plan: 'free',
      role: 'user',
      status: 'active',
      tokenVersion: 0,
      hasUsedTrial: false,
      save: async () => userRecord
    };

    const txRecord: any = {
      _id: '507f1f77bcf86cd799439899',
      orderId,
      userId: USER_A,
      plan: 'team',
      billingCycle: 'monthly',
      billingMode: 'one_time',
      isTrial: false,
      amount: 5999,
      currency: 'INR',
      provider: 'razorpay',
      providerOrderId: rzpOrderId,
      status: 'pending'
    };

    const origPaymentsEnabled = config.PAYMENTS_ENABLED;
    const origProvider = config.PAYMENT_PROVIDER;
    config.PAYMENTS_ENABLED = true;
    config.PAYMENT_PROVIDER = 'razorpay';

    const sysStub = mock.method(SystemConfig, 'findOne', () =>
      makeQueryStub({
        key: 'global',
        paymentsEnabled: true,
        paymentProvider: 'razorpay',
        plans: DEFAULT_PLAN_TIERS
      })
    );
    const userFindByIdStub = mock.method(User, 'findById', () => makeQueryStub(userRecord));
    const txFindOneStub = mock.method(PaymentTransaction, 'findOne', (q: any) => {
      if (q?.orderId === orderId) return makeQueryStub(txRecord);
      return makeQueryStub(null);
    });

    let gatewayMode: 'wrong_user' | 'wrong_amount' | 'not_captured' = 'wrong_user';
    const fetchStub = mock.method(globalThis, 'fetch', async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (url.startsWith(baseUrl)) return nativeFetch(input, init);
      if (url.startsWith('https://api.razorpay.com/v1/payments/')) {
        if (gatewayMode === 'wrong_user') {
          return new Response(
            JSON.stringify({
              id: 'pay_tamper_1',
              status: 'captured',
              amount: 599900,
              currency: 'INR',
              order_id: rzpOrderId,
              notes: { userId: USER_B }
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (gatewayMode === 'wrong_amount') {
          return new Response(
            JSON.stringify({
              id: 'pay_tamper_2',
              status: 'captured',
              amount: 100, // INR 1 instead of 5999
              currency: 'INR',
              order_id: rzpOrderId,
              notes: { userId: USER_A }
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            id: 'pay_tamper_3',
            status: 'created',
            amount: 599900,
            currency: 'INR',
            order_id: rzpOrderId,
            notes: { userId: USER_A }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });

    try {
      const token = jwt.sign(
        { id: USER_A, email: 'alice@unbrekt.com', plan: 'free', role: 'user', tv: 0 },
        process.env.JWT_SECRET!,
        { expiresIn: '1h' }
      );

      for (const [mode, payId, expectedStatus, regex] of [
        ['wrong_user', 'pay_tamper_1', 403, /ownership mismatch|another account/i],
        ['wrong_amount', 'pay_tamper_2', 400, /less than order total|amount mismatch/i],
        ['not_captured', 'pay_tamper_3', 400, /cannot unlock access yet|status is "created"/i]
      ] as const) {
        gatewayMode = mode;
        const sig = crypto
          .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET!)
          .update(`${rzpOrderId}|${payId}`)
          .digest('hex');

        const res = await nativeFetch(`${baseUrl}/api/billing/verify`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId, paymentId: payId, signature: sig })
        });
        assert.equal(res.status, expectedStatus);
        const body = (await res.json()) as { error?: string };
        assert.match(body.error || '', regex);
      }
      assert.equal(userRecord.plan, 'free');
    } finally {
      config.PAYMENTS_ENABLED = origPaymentsEnabled;
      config.PAYMENT_PROVIDER = origProvider;
      sysStub.mock.restore();
      userFindByIdStub.mock.restore();
      txFindOneStub.mock.restore();
      fetchStub.mock.restore();
      invalidateSystemConfigCache();
    }
  });

  it('enforces 7-day trial + auto-pay rules, atomic single-claim lock, and admin disable gates', async () => {
    invalidateSystemConfigCache();
    const TRIAL_USER_ID = '507f1f77bcf86cd799439901';
    const userState: any = {
      _id: TRIAL_USER_ID,
      name: 'Trial User',
      email: 'trial@unbrekt.com',
      plan: 'free',
      role: 'user',
      status: 'active',
      tokenVersion: 0,
      hasUsedTrial: false,
      subscriptionStatus: 'none',
      save: async () => userState
    };

    const sysSettings: any = {
      key: 'global',
      paymentsEnabled: true,
      paymentProvider: 'razorpay',
      trialEnabled: true,
      trialDays: 7,
      trialEligiblePlans: ['developer', 'team'],
      plans: DEFAULT_PLAN_TIERS
    };

    const txStore: any[] = [];
    let capturedSubPayload: any = null;

    const origPaymentsEnabled = config.PAYMENTS_ENABLED;
    const origProvider = config.PAYMENT_PROVIDER;
    const origTrialEnabled = config.TRIAL_ENABLED;
    config.PAYMENTS_ENABLED = true;
    config.PAYMENT_PROVIDER = 'razorpay';
    config.TRIAL_ENABLED = true;

    const sysStub = mock.method(SystemConfig, 'findOne', () => makeQueryStub(sysSettings));
    const userFindByIdStub = mock.method(User, 'findById', () => makeQueryStub(userState));
    const userFindOneAndUpdateStub = mock.method(User, 'findOneAndUpdate', (filter: any, update: any) => {
      if (String(filter._id) !== TRIAL_USER_ID) return makeQueryStub(null);
      if (filter.hasUsedTrial?.$ne === true && userState.hasUsedTrial) return makeQueryStub(null);
      Object.assign(userState, update.$set || {});
      return makeQueryStub(userState);
    });
    const txCreateStub = mock.method(PaymentTransaction, 'create', (doc: any) => {
      const saved = { _id: `507f1f77bcf86cd7994399${10 + txStore.length}`, ...doc };
      txStore.push(saved);
      return Promise.resolve(saved);
    });
    const txUpdateManyStub = mock.method(PaymentTransaction, 'updateMany', async () => ({ modifiedCount: 0 }));
    const txFindOneStub = mock.method(PaymentTransaction, 'findOne', (q: any) => {
      if (q?.orderId) return makeQueryStub(txStore.find((t) => t.orderId === q.orderId) || null);
      if (q?.paymentId && q?._id?.$ne) {
        return makeQueryStub(
          txStore.find(
            (t) =>
              t.paymentId === q.paymentId &&
              String(t._id) !== String(q._id.$ne) &&
              ['completed', 'pending_approval'].includes(t.status)
          ) || null
        );
      }
      return makeQueryStub(null);
    });
    const txFindByIdStub = mock.method(PaymentTransaction, 'findById', (id: any) =>
      makeQueryStub(txStore.find((t) => String(t._id) === String(id)) || null)
    );
    const txFindOneAndUpdateStub = mock.method(PaymentTransaction, 'findOneAndUpdate', (filter: any, update: any) => {
      const match = txStore.find((t) => String(t._id) === String(filter._id));
      if (!match) return Promise.resolve(null);
      if (filter.status?.$in && !filter.status.$in.includes(match.status)) return Promise.resolve(null);
      Object.assign(match, update.$set || {});
      return Promise.resolve(match);
    });

    const fetchStub = mock.method(globalThis, 'fetch', async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (url.startsWith(baseUrl)) return nativeFetch(input, init);
      if (url === 'https://api.razorpay.com/v1/plans') {
        return new Response(JSON.stringify({ id: 'plan_trial_001' }), { status: 200 });
      }
      if (url === 'https://api.razorpay.com/v1/subscriptions') {
        capturedSubPayload = JSON.parse(String(init?.body || '{}'));
        return new Response(JSON.stringify({ id: 'sub_trial_001' }), { status: 200 });
      }
      if (url.startsWith('https://api.razorpay.com/v1/payments/')) {
        return new Response(
          JSON.stringify({
            id: 'pay_trial_001',
            status: 'authorized',
            amount: 100, // ₹1 mandate auth allowed for Razorpay trials
            currency: 'INR',
            notes: { userId: TRIAL_USER_ID }
          }),
          { status: 200 }
        );
      }
      if (url.startsWith('https://api.razorpay.com/v1/subscriptions/')) {
        return new Response(
          JSON.stringify({
            id: 'sub_trial_001',
            status: 'authenticated',
            start_at: capturedSubPayload?.start_at,
            notes: { userId: TRIAL_USER_ID }
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    try {
      const token = jwt.sign(
        { id: TRIAL_USER_ID, email: 'trial@unbrekt.com', plan: 'free', role: 'user', tv: 0 },
        process.env.JWT_SECRET!,
        { expiresIn: '1h' }
      );

      // 1. Ineligible plan rejected ('pro' excluded from trialEligiblePlans)
      const ineligibleRes = await nativeFetch(`${baseUrl}/api/billing/create-order`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: 'pro', billingCycle: 'monthly', currency: 'INR', startTrial: true })
      });
      assert.equal(ineligibleRes.status, 400);

      // 2. Create eligible 7-day ₹0 trial for 'team'
      const orderRes = await nativeFetch(`${baseUrl}/api/billing/create-order`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: 'team', billingCycle: 'monthly', currency: 'INR', startTrial: true })
      });
      assert.equal(orderRes.status, 200);
      const orderJson = (await orderRes.json()) as {
        orderId: string;
        isTrial: boolean;
        amount: number;
        razorpaySubscriptionId: string;
      };
      assert.equal(orderJson.isTrial, true);
      assert.equal(orderJson.amount, 0);
      assert.equal(orderJson.razorpaySubscriptionId, 'sub_trial_001');
      assert.ok(capturedSubPayload?.start_at > Math.floor(Date.now() / 1000) + 6 * 86400);

      // 3. Verify Razorpay trial mandate
      const subSig = crypto
        .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET!)
        .update(`pay_trial_001|${orderJson.razorpaySubscriptionId}`)
        .digest('hex');

      const verifyRes = await nativeFetch(`${baseUrl}/api/billing/verify`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: orderJson.orderId,
          paymentId: 'pay_trial_001',
          signature: subSig
        })
      });
      assert.equal(verifyRes.status, 200);
      assert.equal(userState.plan, 'team');
      assert.equal(userState.hasUsedTrial, true);
      assert.equal(userState.subscriptionStatus, 'trialing');

      // 4. Subsequent trial attempt blocked even if downgraded back to free
      userState.plan = 'free';
      const replayRes = await nativeFetch(`${baseUrl}/api/billing/create-order`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: 'developer', billingCycle: 'monthly', currency: 'INR', startTrial: true })
      });
      assert.equal(replayRes.status, 409);

      // 5. Admin disable gate blocks new users too
      userState.hasUsedTrial = false;
      sysSettings.trialEnabled = false;
      invalidateSystemConfigCache();
      const disabledRes = await nativeFetch(`${baseUrl}/api/billing/create-order`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: 'developer', billingCycle: 'monthly', currency: 'INR', startTrial: true })
      });
      assert.equal(disabledRes.status, 400);
    } finally {
      config.PAYMENTS_ENABLED = origPaymentsEnabled;
      config.PAYMENT_PROVIDER = origProvider;
      config.TRIAL_ENABLED = origTrialEnabled;
      sysStub.mock.restore();
      userFindByIdStub.mock.restore();
      userFindOneAndUpdateStub.mock.restore();
      txCreateStub.mock.restore();
      txUpdateManyStub.mock.restore();
      txFindOneStub.mock.restore();
      txFindByIdStub.mock.restore();
      txFindOneAndUpdateStub.mock.restore();
      fetchStub.mock.restore();
      invalidateSystemConfigCache();
    }
  });

  it('sweepExpiredSubscriptions renews active remote subscriptions and downgrades expired canceled ones', async () => {
    invalidateSystemConfigCache();
    const pastEnd = new Date(Date.now() - 12 * 60 * 60 * 1000);
    const futureRemoteSec = Math.floor(Date.now() / 1000) + 25 * 86400;

    const renewedUser: any = {
      _id: '507f1f77bcf86cd799439951',
      plan: 'team',
      subscriptionProvider: 'razorpay',
      subscriptionId: 'sub_active_remote',
      subscriptionStatus: 'trialing',
      subscriptionCurrentPeriodEnd: pastEnd,
      cancelAtPeriodEnd: false,
      save: async () => renewedUser
    };

    const expiredUser: any = {
      _id: '507f1f77bcf86cd799439952',
      plan: 'developer',
      subscriptionProvider: 'stripe',
      subscriptionId: 'sub_expired_remote',
      subscriptionStatus: 'trialing',
      subscriptionCurrentPeriodEnd: pastEnd,
      cancelAtPeriodEnd: false,
      save: async () => expiredUser
    };

    const sysStub = mock.method(SystemConfig, 'findOne', () =>
      makeQueryStub({ key: 'global', plans: DEFAULT_PLAN_TIERS })
    );
    const userFindStub = mock.method(User, 'find', () =>
      makeQueryStub([renewedUser, expiredUser])
    );
    const userFindByIdStub = mock.method(User, 'findById', (id: any) =>
      makeQueryStub(String(id) === expiredUser._id ? expiredUser : renewedUser)
    );
    const txFindStub = mock.method(PaymentTransaction, 'find', () => makeQueryStub([]));

    const fetchStub = mock.method(globalThis, 'fetch', async (input: any) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (url.includes('sub_active_remote')) {
        return new Response(
          JSON.stringify({ id: 'sub_active_remote', status: 'active', current_end: futureRemoteSec }),
          { status: 200 }
        );
      }
      if (url.includes('sub_expired_remote')) {
        return new Response(
          JSON.stringify({
            id: 'sub_expired_remote',
            status: 'canceled',
            current_period_end: Math.floor(pastEnd.getTime() / 1000)
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    try {
      const result = await sweepExpiredSubscriptions();
      assert.equal(result.checked, 2);
      assert.equal(result.renewed, 1);
      assert.equal(result.downgraded, 1);

      assert.equal(renewedUser.plan, 'team');
      assert.equal(renewedUser.subscriptionStatus, 'active');

      assert.equal(expiredUser.plan, 'free');
      assert.equal(expiredUser.subscriptionStatus, 'canceled');
    } finally {
      sysStub.mock.restore();
      userFindStub.mock.restore();
      userFindByIdStub.mock.restore();
      txFindStub.mock.restore();
      fetchStub.mock.restore();
      invalidateSystemConfigCache();
    }
  });

  it('rejects uncaptured authorized status on paid Razorpay orders while activating Stripe $0 trial webhooks', async () => {
    const PAY_USER = '507f1f77bcf86cd799439961';
    const orderId = 'ORD_RZP_AUTH_PAID_1';
    const paidTx: any = {
      _id: '507f1f77bcf86cd799439962',
      userId: PAY_USER,
      orderId,
      plan: 'developer',
      billingCycle: 'monthly',
      billingMode: 'one_time',
      currency: 'INR',
      amount: 1499,
      isTrial: false,
      provider: 'razorpay',
      providerOrderId: 'order_rzp_auth_1',
      status: 'pending',
      save: async () => paidTx
    };

    const stripeTrialTx: any = {
      _id: '507f1f77bcf86cd799439963',
      userId: PAY_USER,
      orderId: 'ORD_STRIPE_TRIAL_WH_1',
      plan: 'team',
      billingCycle: 'monthly',
      billingMode: 'recurring',
      currency: 'USD',
      amount: 0,
      recurringAmount: 79,
      isTrial: true,
      trialDays: 7,
      provider: 'stripe',
      providerSessionId: 'cs_trial_wh_1',
      status: 'pending',
      save: async () => stripeTrialTx
    };

    const userDoc: any = {
      _id: PAY_USER,
      email: 'billing-guard@unbrekt.com',
      plan: 'free',
      role: 'user',
      status: 'active',
      hasUsedTrial: false,
      tokenVersion: 0,
      save: async () => userDoc
    };

    const sysStub = mock.method(SystemConfig, 'findOne', () =>
      makeQueryStub({
        key: 'global',
        plans: DEFAULT_PLAN_TIERS,
        paymentsEnabled: true,
        paymentProvider: 'razorpay',
        razorpayKeyId: 'rzp_test_key_guard',
        stripeSecretKey: 'sk_test_guard'
      })
    );
    const userFindByIdStub = mock.method(User, 'findById', () => makeQueryStub(userDoc));
    const userFindOneAndUpdateStub = mock.method(User, 'findOneAndUpdate', (filter: any, update: any) => {
      if (filter?.hasUsedTrial?.$ne && userDoc.hasUsedTrial) return Promise.resolve(null);
      Object.assign(userDoc, update?.$set || {});
      return Promise.resolve(userDoc);
    });
    const txFindByIdStub = mock.method(PaymentTransaction, 'findById', (id: any) =>
      makeQueryStub(String(id) === String(stripeTrialTx._id) ? stripeTrialTx : paidTx)
    );
    const txFindOneStub = mock.method(PaymentTransaction, 'findOne', (q: any) => {
      if (q?.orderId === orderId) return makeQueryStub(paidTx);
      if (q?.provider === 'stripe') return makeQueryStub(stripeTrialTx);
      return makeQueryStub(null);
    });
    const txUpdateStub = mock.method(PaymentTransaction, 'findOneAndUpdate', (filter: any, update: any) => {
      if (String(filter?._id) === String(stripeTrialTx._id)) {
        Object.assign(stripeTrialTx, update?.$set || {});
        return Promise.resolve(stripeTrialTx);
      }
      return Promise.resolve(null);
    });

    const fetchStub = mock.method(globalThis, 'fetch', async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (url.startsWith(baseUrl)) return nativeFetch(input, init);
      if (url.startsWith('https://api.razorpay.com/v1/payments/')) {
        return new Response(
          JSON.stringify({
            id: 'pay_auth_uncaptured',
            status: 'authorized',
            amount: 149900,
            currency: 'INR',
            order_id: 'order_rzp_auth_1',
            notes: { userId: PAY_USER }
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    try {
      invalidateSystemConfigCache();
      process.env.RAZORPAY_KEY_ID = 'rzp_test_key_guard';
      process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret_guard';
      process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_stripe_secret_1234567890';

      const token = jwt.sign(
        { id: PAY_USER, email: 'billing-guard@unbrekt.com', plan: 'free', role: 'user', tv: 0 },
        process.env.JWT_SECRET!,
        { expiresIn: '1h' }
      );
      const validRzpSig = crypto
        .createHmac('sha256', 'rzp_test_secret_guard')
        .update(`order_rzp_auth_1|pay_auth_uncaptured`)
        .digest('hex');

      // 1. Paid Razorpay order with status 'authorized' must fail with 400 (must be 'captured')
      const uncapturedRes = await nativeFetch(`${baseUrl}/api/billing/verify`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId,
          paymentId: 'pay_auth_uncaptured',
          razorpaySignature: validRzpSig
        })
      });
      assert.equal(uncapturedRes.status, 400);
      assert.equal(userDoc.plan, 'free');

      // 2. Stripe $0 trial checkout.session.completed webhook (`no_payment_required`) activates trial
      const webhookPayload = JSON.stringify({
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_trial_wh_1',
            client_reference_id: 'ORD_STRIPE_TRIAL_WH_1',
            payment_status: 'no_payment_required',
            currency: 'usd',
            amount_total: 0,
            subscription: 'sub_stripe_trial_1',
            customer: 'cus_stripe_1'
          }
        }
      });
      const nowSec = String(Math.floor(Date.now() / 1000));
      const stripeSig = crypto
        .createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET!)
        .update(`${nowSec}.${webhookPayload}`, 'utf8')
        .digest('hex');

      const whRes = await nativeFetch(`${baseUrl}/api/billing/webhook/stripe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Stripe-Signature': `t=${nowSec},v1=${stripeSig}`
        },
        body: webhookPayload
      });
      assert.equal(whRes.status, 200);
      assert.equal(userDoc.plan, 'team');
      assert.equal(userDoc.subscriptionStatus, 'trialing');
      assert.equal(userDoc.subscriptionId, 'sub_stripe_trial_1');
    } finally {
      invalidateSystemConfigCache();
      sysStub.mock.restore();
      userFindByIdStub.mock.restore();
      userFindOneAndUpdateStub.mock.restore();
      txFindByIdStub.mock.restore();
      txFindOneStub.mock.restore();
      txUpdateStub.mock.restore();
      fetchStub.mock.restore();
    }
  });

  it('prevents refunded transactions from reactivating, cancels old subscriptions on upgrade, ignores stale cancellation webhooks, and caches Razorpay plans', async () => {
    const {
      activatePaidTransaction,
      clearRazorpayPlanCache,
      resolveOrCreateRazorpayPlanId
    } = await import('../src/services/billingService.js');

    const UPGRADE_USER = '507f1f77bcf86cd799439971';
    const userDoc: any = {
      _id: UPGRADE_USER,
      email: 'upgrade@unbrekt.com',
      plan: 'developer',
      subscriptionProvider: 'razorpay',
      subscriptionId: 'sub_old_dev_1',
      subscriptionStatus: 'active',
      cancelAtPeriodEnd: false,
      save: async () => userDoc
    };

    const refundedTx: any = {
      _id: '507f1f77bcf86cd799439972',
      userId: UPGRADE_USER,
      orderId: 'ORD_REFUNDED_1',
      plan: 'pro',
      status: 'refunded'
    };

    const upgradeTx: any = {
      _id: '507f1f77bcf86cd799439973',
      userId: UPGRADE_USER,
      orderId: 'ORD_UPGRADE_TEAM_1',
      plan: 'team',
      billingCycle: 'monthly',
      billingMode: 'recurring',
      currency: 'INR',
      provider: 'razorpay',
      providerSubscriptionId: 'sub_new_team_2',
      isTrial: false,
      status: 'pending'
    };

    const cancelCalls: string[] = [];
    let planCreateCount = 0;

    const sysStub = mock.method(SystemConfig, 'findOne', () =>
      makeQueryStub({
        key: 'global',
        plans: DEFAULT_PLAN_TIERS,
        paymentsEnabled: true,
        paymentProvider: 'razorpay'
      })
    );
    const userFindByIdStub = mock.method(User, 'findById', () => makeQueryStub(userDoc));
    const userFindOneStub = mock.method(User, 'findOne', (q: any) =>
      makeQueryStub(q?.subscriptionId === userDoc.subscriptionId ? userDoc : null)
    );
    const txFindByIdStub = mock.method(PaymentTransaction, 'findById', (id: any) =>
      makeQueryStub(String(id) === refundedTx._id ? refundedTx : upgradeTx)
    );
    const txFindOneStub = mock.method(PaymentTransaction, 'findOne', (q: any) => {
      if (JSON.stringify(q).includes('sub_old_dev_1')) {
        return makeQueryStub({ _id: 'tx_old', userId: UPGRADE_USER, status: 'completed', orderId: 'ORD_OLD' });
      }
      return makeQueryStub(null);
    });
    const txFindStub = mock.method(PaymentTransaction, 'find', () =>
      makeQueryStub([
        { plan: 'team', billingMode: 'recurring', providerSubscriptionId: 'sub_new_team_2' }
      ])
    );
    const txUpdateStub = mock.method(PaymentTransaction, 'findOneAndUpdate', (filter: any, update: any) => {
      if (String(filter?._id) === upgradeTx._id) {
        Object.assign(upgradeTx, update?.$set || {});
        return Promise.resolve(upgradeTx);
      }
      return Promise.resolve(null);
    });

    const fetchStub = mock.method(globalThis, 'fetch', async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (url.startsWith(baseUrl)) return nativeFetch(input, init);
      if (url === 'https://api.razorpay.com/v1/plans') {
        planCreateCount += 1;
        return new Response(JSON.stringify({ id: `plan_cached_${planCreateCount}` }), { status: 200 });
      }
      if (url.includes('/cancel')) {
        cancelCalls.push(url);
        return new Response(JSON.stringify({ status: 'cancelled' }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });

    try {
      invalidateSystemConfigCache();
      clearRazorpayPlanCache();
      process.env.RAZORPAY_KEY_ID = 'rzp_test_cache_key';
      process.env.RAZORPAY_KEY_SECRET = 'rzp_test_cache_secret';
      process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_test_webhook_secret_1234567890';

      // 1. Refunded transaction is never reactivated
      const refundAttempt = await activatePaidTransaction({
        txId: refundedTx._id,
        paymentId: 'pay_refunded_late'
      });
      assert.equal(refundAttempt.activated, false);
      assert.equal(userDoc.plan, 'developer');

      // 2. Upgrading from developer (sub_old_dev_1) -> team (sub_new_team_2) cancels sub_old_dev_1
      const upgradeResult = await activatePaidTransaction({
        txId: upgradeTx._id,
        paymentId: 'pay_upgrade_team_2',
        subscriptionId: 'sub_new_team_2'
      });
      assert.equal(upgradeResult.activated, true);
      assert.equal(userDoc.plan, 'team');
      assert.equal(userDoc.subscriptionId, 'sub_new_team_2');
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(cancelCalls.some((u) => u.includes('sub_old_dev_1/cancel')), true);

      // 3. Delayed cancellation webhook from superseded sub_old_dev_1 MUST NOT downgrade user
      const staleCancelBody = JSON.stringify({
        event: 'subscription.cancelled',
        payload: { subscription: { entity: { id: 'sub_old_dev_1', status: 'cancelled' } } }
      });
      const staleSig = crypto
        .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!)
        .update(staleCancelBody, 'utf8')
        .digest('hex');

      const staleRes = await nativeFetch(`${baseUrl}/api/billing/webhook/razorpay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': staleSig },
        body: staleCancelBody
      });
      assert.equal(staleRes.status, 200);
      assert.equal(userDoc.plan, 'team');
      assert.equal(userDoc.subscriptionStatus, 'active');

      // 4. Razorpay plan creation caches across identical requests
      const firstPlan = await resolveOrCreateRazorpayPlanId({
        authHeader: 'dGVzdA==',
        razorpayKeyId: 'rzp_test_cache_key',
        plan: 'team',
        billingCycle: 'monthly',
        currency: 'INR',
        amountPaise: 599900
      });
      const secondPlan = await resolveOrCreateRazorpayPlanId({
        authHeader: 'dGVzdA==',
        razorpayKeyId: 'rzp_test_cache_key',
        plan: 'team',
        billingCycle: 'monthly',
        currency: 'INR',
        amountPaise: 599900
      });
      assert.equal(firstPlan.planId, secondPlan.planId);
      assert.equal(planCreateCount, 1);
    } finally {
      clearRazorpayPlanCache();
      invalidateSystemConfigCache();
      sysStub.mock.restore();
      userFindByIdStub.mock.restore();
      userFindOneStub.mock.restore();
      txFindByIdStub.mock.restore();
      txFindOneStub.mock.restore();
      txFindStub.mock.restore();
      txUpdateStub.mock.restore();
      fetchStub.mock.restore();
    }
  });

  it('unlocks Razorpay 7-day trial when ₹5 mandate fee auto-refunds before /verify, ignores token refund webhook, and blocks unauthenticated refunded trials', async () => {
    invalidateSystemConfigCache();
    const USER_ID = '507f1f77bcf86cd799439955';
    const userState: any = {
      _id: USER_ID,
      name: 'UPI AutoPay User',
      email: 'upi-trial@unbrekt.com',
      plan: 'free',
      role: 'user',
      status: 'active',
      tokenVersion: 0,
      hasUsedTrial: false,
      subscriptionStatus: 'none',
      save: async () => userState
    };

    const txRecord: any = {
      _id: '507f1f77bcf86cd799439966',
      orderId: 'ORD_TRIAL_AUTOREFUND_1',
      userId: USER_ID,
      plan: 'developer',
      billingCycle: 'monthly',
      billingMode: 'recurring',
      isTrial: true,
      trialDays: 7,
      amount: 0,
      recurringAmount: 1499,
      currency: 'INR',
      provider: 'razorpay',
      providerSubscriptionId: 'sub_trial_autorefund_1',
      status: 'pending',
      save: async () => txRecord
    };

    let mockSubStatus = 'created';
    const origPaymentsEnabled = config.PAYMENTS_ENABLED;
    const origProvider = config.PAYMENT_PROVIDER;
    config.PAYMENTS_ENABLED = true;
    config.PAYMENT_PROVIDER = 'razorpay';

    const sysStub = mock.method(SystemConfig, 'findOne', () =>
      makeQueryStub({
        key: 'global',
        paymentsEnabled: true,
        paymentProvider: 'razorpay',
        trialEnabled: true,
        trialDays: 7,
        plans: DEFAULT_PLAN_TIERS
      })
    );
    const userFindByIdStub = mock.method(User, 'findById', () => makeQueryStub(userState));
    const userFindOneAndUpdateStub = mock.method(User, 'findOneAndUpdate', (filter: any, update: any) => {
      if (String(filter._id) !== USER_ID) return makeQueryStub(null);
      Object.assign(userState, update.$set || {});
      return makeQueryStub(userState);
    });
    const txFindOneStub = mock.method(PaymentTransaction, 'findOne', (q: any) => {
      const orClauses: any[] = Array.isArray(q?.$or) ? q.$or : [q];
      const matches = orClauses.some(
        (c) =>
          (c?.orderId && c.orderId === txRecord.orderId) ||
          (c?.providerSubscriptionId && c.providerSubscriptionId === txRecord.providerSubscriptionId) ||
          (c?.paymentId && c.paymentId === txRecord.paymentId)
      );
      if (q?._id?.$ne) return makeQueryStub(null);
      return makeQueryStub(matches ? txRecord : null);
    });
    const txFindByIdStub = mock.method(PaymentTransaction, 'findById', () => makeQueryStub(txRecord));
    const txFindOneAndUpdateStub = mock.method(PaymentTransaction, 'findOneAndUpdate', (_f: any, update: any) => {
      Object.assign(txRecord, update.$set || {});
      return Promise.resolve(txRecord);
    });
    const txUpdateManyStub = mock.method(PaymentTransaction, 'updateMany', async () => ({ modifiedCount: 0 }));

    const fetchStub = mock.method(globalThis, 'fetch', async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (url.startsWith(baseUrl)) return nativeFetch(input, init);
      if (url.startsWith('https://api.razorpay.com/v1/payments/')) {
        return new Response(
          JSON.stringify({
            id: 'pay_trial_autorefund_1',
            status: 'refunded',
            amount: 500, // ₹5 refundable mandate verification charge
            currency: 'INR',
            notes: { userId: USER_ID }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.startsWith('https://api.razorpay.com/v1/subscriptions/')) {
        return new Response(
          JSON.stringify({
            id: 'sub_trial_autorefund_1',
            status: mockSubStatus,
            start_at: Math.floor(Date.now() / 1000) + 7 * 86400,
            notes: { userId: USER_ID }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });

    try {
      const token = jwt.sign(
        { id: USER_ID, email: 'upi-trial@unbrekt.com', plan: 'free', role: 'user', tv: 0 },
        process.env.JWT_SECRET!,
        { expiresIn: '1h' }
      );
      const rzpSecret = config.RAZORPAY_KEY_SECRET || process.env.RAZORPAY_KEY_SECRET!;
      const sig = crypto
        .createHmac('sha256', rzpSecret)
        .update('pay_trial_autorefund_1|sub_trial_autorefund_1')
        .digest('hex');

      // 1. If subscription is still 'created' (mandate NOT authenticated), refunded payment stays blocked
      mockSubStatus = 'created';
      const unauthRes = await nativeFetch(`${baseUrl}/api/billing/verify`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: txRecord.orderId,
          paymentId: 'pay_trial_autorefund_1',
          signature: sig
        })
      });
      assert.equal(unauthRes.status, 400);
      const unauthJson = (await unauthRes.json()) as { error?: string };
      assert.match(unauthJson.error || '', /mandate status is "created"/i);
      assert.equal(userState.plan, 'free');

      // 2. When subscription is 'authenticated' and ₹5 verification fee already shows 'refunded', trial unlocks cleanly
      mockSubStatus = 'authenticated';
      const okRes = await nativeFetch(`${baseUrl}/api/billing/verify`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: txRecord.orderId,
          paymentId: 'pay_trial_autorefund_1',
          signature: sig
        })
      });
      const okBody = await okRes.text();
      assert.equal(okRes.status, 200, okBody);
      assert.equal(userState.plan, 'developer');
      assert.equal(userState.subscriptionStatus, 'trialing');
      assert.equal(txRecord.status, 'completed');

      // 3. Delayed payment.refunded webhook for that ₹5 mandate fee MUST NOT downgrade active trial
      const refundWebhookBody = JSON.stringify({
        event: 'payment.refunded',
        payload: {
          payment: {
            entity: {
              id: 'pay_trial_autorefund_1',
              subscription_id: 'sub_trial_autorefund_1',
              amount: 500,
              currency: 'INR',
              notes: { orderId: txRecord.orderId }
            }
          }
        }
      });
      const whSig = crypto
        .createHmac('sha256', config.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_WEBHOOK_SECRET!)
        .update(refundWebhookBody, 'utf8')
        .digest('hex');
      const whRes = await nativeFetch(`${baseUrl}/api/billing/webhook/razorpay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': whSig },
        body: refundWebhookBody
      });
      assert.equal(whRes.status, 200);
      const whJson = (await whRes.json()) as { ignored?: string };
      assert.equal(whJson.ignored, 'trial_mandate_token_refund');
      assert.equal(txRecord.status, 'completed');
      assert.equal(userState.plan, 'developer');
      assert.equal(userState.subscriptionStatus, 'trialing');
    } finally {
      config.PAYMENTS_ENABLED = origPaymentsEnabled;
      config.PAYMENT_PROVIDER = origProvider;
      sysStub.mock.restore();
      userFindByIdStub.mock.restore();
      userFindOneAndUpdateStub.mock.restore();
      txFindOneStub.mock.restore();
      txFindByIdStub.mock.restore();
      txFindOneAndUpdateStub.mock.restore();
      txUpdateManyStub.mock.restore();
      fetchStub.mock.restore();
      invalidateSystemConfigCache();
    }
  });

  it('executes real Razorpay & Stripe refunds on admin refund, cancels recurring subs, enforces immutability/idempotency, and aborts DB update if gateway fails', async () => {
    invalidateSystemConfigCache();
    const ADMIN_ID = '507f1f77bcf86cd799439901';
    const CUSTOMER_ID = '507f1f77bcf86cd799439988';

    const adminUser: any = {
      _id: ADMIN_ID,
      email: 'admin@unbrekt.com',
      plan: 'enterprise',
      role: 'admin',
      status: 'active',
      tokenVersion: 0
    };

    const customerState: any = {
      _id: CUSTOMER_ID,
      name: 'Refund Test User',
      email: 'customer-refund@unbrekt.com',
      plan: 'developer',
      role: 'user',
      status: 'active',
      tokenVersion: 0,
      subscriptionProvider: 'razorpay',
      subscriptionId: 'sub_rzp_live_1',
      subscriptionStatus: 'active',
      cancelAtPeriodEnd: false,
      save: async () => customerState
    };

    const rzpTx: any = {
      _id: '507f1f77bcf86cd799439811',
      orderId: 'ORD_RZP_REFUND_1',
      userId: CUSTOMER_ID,
      userEmail: customerState.email,
      plan: 'developer',
      billingCycle: 'monthly',
      billingMode: 'recurring',
      amount: 1499,
      currency: 'INR',
      provider: 'razorpay',
      paymentId: 'pay_rzp_live_1',
      providerSubscriptionId: 'sub_rzp_live_1',
      status: 'completed',
      notes: '',
      save: async () => rzpTx
    };

    const stripeTx: any = {
      _id: '507f1f77bcf86cd799439812',
      orderId: 'ORD_STRIPE_REFUND_1',
      userId: CUSTOMER_ID,
      userEmail: customerState.email,
      plan: 'pro',
      billingCycle: 'monthly',
      billingMode: 'recurring',
      amount: 29,
      currency: 'USD',
      provider: 'stripe',
      providerSessionId: 'cs_test_refund_1',
      providerSubscriptionId: 'sub_stripe_live_1',
      status: 'completed',
      notes: '',
      save: async () => stripeTx
    };

    const pendingTx: any = {
      _id: '507f1f77bcf86cd799439813',
      orderId: 'ORD_PENDING_1',
      userId: CUSTOMER_ID,
      plan: 'developer',
      billingCycle: 'monthly',
      amount: 1499,
      currency: 'INR',
      provider: 'razorpay',
      status: 'pending',
      save: async () => pendingTx
    };

    const trialZeroTx: any = {
      _id: '507f1f77bcf86cd799439814',
      orderId: 'ORD_TRIAL_ZERO_REFUND_1',
      userId: CUSTOMER_ID,
      plan: 'developer',
      billingCycle: 'monthly',
      billingMode: 'recurring',
      isTrial: true,
      amount: 0,
      currency: 'INR',
      provider: 'razorpay',
      providerSubscriptionId: 'sub_trial_zero_1',
      status: 'completed',
      notes: '',
      save: async () => trialZeroTx
    };

    const txById = new Map<string, any>([
      [rzpTx._id, rzpTx],
      [stripeTx._id, stripeTx],
      [pendingTx._id, pendingTx],
      [trialZeroTx._id, trialZeroTx]
    ]);

    let failRazorpayRefund = false;
    let rzpOwnerOverride = CUSTOMER_ID;
    const gatewayCalls: Array<{ method: string; url: string; body?: any; headers?: any }> = [];

    const sysStub = mock.method(SystemConfig, 'findOne', () =>
      makeQueryStub({
        key: 'global',
        paymentsEnabled: true,
        paymentProvider: 'razorpay',
        plans: DEFAULT_PLAN_TIERS
      })
    );
    const auditStub = mock.method(AdminAuditLog, 'create', async () => ({}));
    const userFindByIdStub = mock.method(User, 'findById', (id: any) => {
      const key = String(id);
      if (key === ADMIN_ID) return makeQueryStub(adminUser);
      if (key === CUSTOMER_ID) return makeQueryStub(customerState);
      return makeQueryStub(null);
    });
    const txFindByIdStub = mock.method(PaymentTransaction, 'findById', (id: any) =>
      makeQueryStub(txById.get(String(id)) || null)
    );
    const txFindOneAndUpdateStub = mock.method(
      PaymentTransaction,
      'findOneAndUpdate',
      (filter: any, update: any) => {
        const doc = txById.get(String(filter._id));
        if (!doc || (filter.status && doc.status !== filter.status)) {
          return Promise.resolve(null);
        }
        Object.assign(doc, update.$set || {});
        return Promise.resolve(doc);
      }
    );
    const txFindStub = mock.method(PaymentTransaction, 'find', () => makeQueryStub([]));

    const fetchStub = mock.method(globalThis, 'fetch', async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (url.startsWith(baseUrl)) return nativeFetch(input, init);
      const method = (init?.method || 'GET').toUpperCase();
      gatewayCalls.push({ method, url, body: init?.body, headers: init?.headers });

      // Razorpay mocks
      if (url === 'https://api.razorpay.com/v1/payments/pay_rzp_live_1' && method === 'GET') {
        return new Response(
          JSON.stringify({
            id: 'pay_rzp_live_1',
            status: 'captured',
            amount: 149900,
            amount_refunded: 0,
            currency: 'INR',
            notes: { userId: rzpOwnerOverride }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://api.razorpay.com/v1/payments/pay_rzp_live_1/refund' && method === 'POST') {
        if (failRazorpayRefund) {
          return new Response(
            JSON.stringify({ error: { description: 'Razorpay upstream refund failed' } }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({ id: 'rfnd_rzp_12345', status: 'processed', amount: 149900 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.startsWith('https://api.razorpay.com/v1/subscriptions/') && url.endsWith('/cancel')) {
        return new Response(JSON.stringify({ status: 'cancelled' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      // Stripe mocks
      if (url.startsWith('https://api.stripe.com/v1/checkout/sessions/cs_test_refund_1')) {
        return new Response(
          JSON.stringify({ id: 'cs_test_refund_1', payment_intent: 'pi_stripe_live_1' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.startsWith('https://api.stripe.com/v1/payment_intents/pi_stripe_live_1')) {
        return new Response(
          JSON.stringify({
            id: 'pi_stripe_live_1',
            status: 'succeeded',
            currency: 'usd',
            amount_received: 2900,
            metadata: { userId: CUSTOMER_ID },
            latest_charge: { id: 'ch_1', amount: 2900, amount_refunded: 0, refunded: false }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://api.stripe.com/v1/refunds' && method === 'POST') {
        return new Response(
          JSON.stringify({ id: 're_stripe_98765', status: 'succeeded', amount: 2900 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://api.stripe.com/v1/subscriptions/sub_stripe_live_1' && method === 'DELETE') {
        return new Response(JSON.stringify({ id: 'sub_stripe_live_1', status: 'canceled' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      return new Response('{}', { status: 404 });
    });

    try {
      const adminToken = jwt.sign(
        { id: ADMIN_ID, email: adminUser.email, plan: 'enterprise', role: 'admin', tv: 0 },
        process.env.JWT_SECRET!,
        { expiresIn: '1h' }
      );

      // 1. Non-completed transaction cannot be refunded
      const pendingRes = await nativeFetch(`${baseUrl}/api/admin/transactions/${pendingTx._id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'refunded' })
      });
      assert.equal(pendingRes.status, 400);
      assert.equal(pendingTx.status, 'pending');

      // 2. Ownership mismatch on Razorpay payment aborts refund safely
      rzpOwnerOverride = '507f1f77bcf86cd799430000';
      const mismatchRes = await nativeFetch(`${baseUrl}/api/admin/transactions/${rzpTx._id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'refunded' })
      });
      assert.equal(mismatchRes.status, 403);
      assert.equal(rzpTx.status, 'completed');
      rzpOwnerOverride = CUSTOMER_ID;

      // 3. Failed gateway refund leaves transaction 'completed' and keeps user's plan intact
      failRazorpayRefund = true;
      const failRes = await nativeFetch(`${baseUrl}/api/admin/transactions/${rzpTx._id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'refunded' })
      });
      assert.equal(failRes.status, 400);
      assert.equal(rzpTx.status, 'completed');
      assert.equal(customerState.plan, 'developer');
      assert.equal(customerState.subscriptionStatus, 'active');

      // 4. Successful Razorpay refund returns refundId, cancels recurring sub, & downgrades user
      failRazorpayRefund = false;
      gatewayCalls.length = 0;
      const okRzpRes = await nativeFetch(`${baseUrl}/api/admin/transactions/${rzpTx._id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'refunded' })
      });
      const okRzpJson = (await okRzpRes.json()) as any;
      assert.equal(okRzpRes.status, 200, JSON.stringify(okRzpJson));
      assert.equal(okRzpJson.refundId, 'rfnd_rzp_12345');
      assert.equal(okRzpJson.gatewayRefunded, true);
      assert.equal(rzpTx.status, 'refunded');
      assert.equal(customerState.subscriptionStatus, 'canceled');
      assert.equal(customerState.plan, 'free');

      const rzpRefundPost = gatewayCalls.find((c) => c.url.endsWith('/refund'));
      assert.ok(rzpRefundPost, 'Razorpay POST /refund should be called');
      assert.equal(JSON.parse(rzpRefundPost.body).amount, 149900);
      assert.ok(
        gatewayCalls.some((c) => c.url === 'https://api.razorpay.com/v1/subscriptions/sub_rzp_live_1/cancel'),
        'Razorpay recurring subscription should be canceled after refund'
      );

      // 5. Duplicate refund returns 409 & mutating refunded tx returns 400 without hitting gateway again
      gatewayCalls.length = 0;
      const dupRes = await nativeFetch(`${baseUrl}/api/admin/transactions/${rzpTx._id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'refunded' })
      });
      assert.equal(dupRes.status, 409);
      const reApproveRes = await nativeFetch(`${baseUrl}/api/admin/transactions/${rzpTx._id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'completed' })
      });
      assert.equal(reApproveRes.status, 400);
      assert.equal(gatewayCalls.length, 0);

      // 6. Successful Stripe refund uses Idempotency-Key & cancels recurring sub
      customerState.plan = 'pro';
      customerState.subscriptionProvider = 'stripe';
      customerState.subscriptionId = 'sub_stripe_live_1';
      customerState.subscriptionStatus = 'active';
      gatewayCalls.length = 0;
      const okStripeRes = await nativeFetch(`${baseUrl}/api/admin/transactions/${stripeTx._id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'refunded' })
      });
      const okStripeJson = (await okStripeRes.json()) as any;
      assert.equal(okStripeRes.status, 200, JSON.stringify(okStripeJson));
      assert.equal(okStripeJson.refundId, 're_stripe_98765');
      assert.equal(okStripeJson.gatewayRefunded, true);
      assert.equal(stripeTx.status, 'refunded');
      assert.equal(customerState.plan, 'free');
      assert.equal(customerState.subscriptionStatus, 'canceled');

      const stripeRefundPost = gatewayCalls.find((c) => c.url === 'https://api.stripe.com/v1/refunds');
      assert.ok(stripeRefundPost, 'Stripe POST /v1/refunds should be called');
      assert.equal(stripeRefundPost.headers?.['Idempotency-Key'], `admin-refund-${stripeTx.orderId}`);
      assert.ok(
        gatewayCalls.some((c) => c.url === 'https://api.stripe.com/v1/subscriptions/sub_stripe_live_1' && c.method === 'DELETE'),
        'Stripe recurring subscription should be canceled after refund'
      );

      // 7. Free ₹0 trial refund cancels subscription without calling gateway POST /refund
      customerState.plan = 'developer';
      customerState.subscriptionId = 'sub_trial_zero_1';
      customerState.subscriptionStatus = 'trialing';
      gatewayCalls.length = 0;
      const trialRefundRes = await nativeFetch(`${baseUrl}/api/admin/transactions/${trialZeroTx._id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'refunded' })
      });
      const trialRefundJson = (await trialRefundRes.json()) as any;
      assert.equal(trialRefundRes.status, 200, JSON.stringify(trialRefundJson));
      assert.equal(trialRefundJson.gatewayRefunded, false);
      assert.equal(trialRefundJson.refundId, null);
      assert.equal(trialZeroTx.status, 'refunded');
      assert.equal(customerState.plan, 'free');
      assert.equal(customerState.subscriptionStatus, 'canceled');
      assert.ok(!gatewayCalls.some((c) => c.url.endsWith('/refund')));
      assert.ok(gatewayCalls.some((c) => c.url === 'https://api.razorpay.com/v1/subscriptions/sub_trial_zero_1/cancel'));
    } finally {
      sysStub.mock.restore();
      auditStub.mock.restore();
      userFindByIdStub.mock.restore();
      txFindByIdStub.mock.restore();
      txFindOneAndUpdateStub.mock.restore();
      txFindStub.mock.restore();
      fetchStub.mock.restore();
      invalidateSystemConfigCache();
    }
  });
});
