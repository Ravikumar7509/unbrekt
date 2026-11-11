import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, it, mock } from 'node:test';

// Configure isolated test environment BEFORE dynamically importing config/app modules
process.env.NODE_ENV = 'test';
process.env.UNBREKT_SKIP_BOOTSTRAP = '1';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/unbrekt_test_unused';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_unbrekt_security_suite_2026_!@#';
process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.APP_URL = 'http://localhost:7509';
process.env.API_URL = 'http://localhost:4730';
process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_test_webhook_secret_1234567890';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_stripe_secret_1234567890';

const jwt = (await import('jsonwebtoken')).default;
const { validateSafeTargetUrl } = await import('@unbrekt/core');
const { app } = await import('../src/index.js');
const { User } = await import('../src/models/User.js');
const { Project } = await import('../src/models/Project.js');
const { SystemConfig, DEFAULT_PLAN_TIERS, invalidateSystemConfigCache } = await import(
  '../src/models/SystemConfig.js'
);
const { PaymentTransaction } = await import('../src/models/PaymentTransaction.js');
const {
  computeTotpAtStep,
  consumeBackupCode,
  generateBackupCodes,
  generateTotpSecret,
  verifyTotpCode
} = await import('../src/lib/totp.js');
const { CSRF_COOKIE_NAME, SESSION_COOKIE_NAME } = await import('../src/lib/authCookies.js');

/** Helper producing a thenable Mongoose-like query chain for unit/integration mocking. */
function makeQueryStub<T>(value: T) {
  const query: any = {
    select: () => query,
    lean: async () => value,
    sort: () => query,
    limit: () => query,
    populate: () => query,
    then: (resolve: (v: T) => any, reject?: (e: any) => any) =>
      Promise.resolve(value).then(resolve, reject)
  };
  return query;
}

describe('Unbrekt Enterprise Security & Integration Suite', () => {
  let server: http.Server;
  let baseUrl = '';

  const TEST_USER_ID = '507f1f77bcf86cd799439011';
  const OTHER_PROJECT_ID = '507f1f77bcf86cd799439099';

  before(async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind ephemeral test HTTP server');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    mock.restoreAll();
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });

  it('validates TOTP RFC 6238 generation, replay protection, and single-use backup codes', () => {
    const secret = generateTotpSecret();
    assert.match(secret, /^[A-Z2-7]{32,}$/);

    const fixedNowMs = 1_760_000_000_000;
    const step = Math.floor(fixedNowMs / 1000 / 30);
    const currentCode = computeTotpAtStep(secret, step);
    const prevCode = computeTotpAtStep(secret, step - 1);

    const firstAccept = verifyTotpCode(secret, currentCode, { nowMs: fixedNowMs });
    assert.equal(firstAccept.valid, true);
    assert.equal(firstAccept.matchedStep, step);

    // Same step code must be rejected as replay once lastAcceptedStep >= step
    const replayCheck = verifyTotpCode(secret, currentCode, {
      nowMs: fixedNowMs,
      lastAcceptedStep: step
    });
    assert.equal(replayCheck.valid, false);

    // Previous 30s code accepted within drift window=1 when no later step was accepted
    const driftAccept = verifyTotpCode(secret, prevCode, { nowMs: fixedNowMs, window: 1 });
    assert.equal(driftAccept.valid, true);
    assert.equal(driftAccept.matchedStep, step - 1);

    // Wrong code must fail cleanly
    assert.equal(verifyTotpCode(secret, '000000', { nowMs: fixedNowMs }).valid, false);

    // Backup codes are strictly single-use
    const { plaintextCodes, hashedCodes } = generateBackupCodes(TEST_USER_ID, 8);
    assert.equal(plaintextCodes.length, 8);
    assert.equal(hashedCodes.length, 8);

    const use1 = consumeBackupCode(plaintextCodes[0], hashedCodes, TEST_USER_ID);
    assert.equal(use1.valid, true);
    assert.equal(use1.remainingHashes.length, 7);

    // Reusing the same recovery code must fail
    const reuse = consumeBackupCode(plaintextCodes[0], use1.remainingHashes, TEST_USER_ID);
    assert.equal(reuse.valid, false);
    assert.equal(reuse.remainingHashes.length, 7);
  });

  it('blocks SSRF targets including loopback, metadata, obfuscated IPs, .internal, and HTTP auth endpoints', () => {
    const blockedUrls = [
      'http://127.0.0.1:4730/api/health',
      'http://169.254.169.254/latest/meta-data/',
      'http://0x7f000001/admin',
      'http://2130706433/',
      'http://postgres.internal:5432/',
      'https://user:secret@api.example.com/mcp'
    ];

    for (const badUrl of blockedUrls) {
      assert.throws(
        () => validateSafeTargetUrl(badUrl, { blockPrivate: true }),
        /forbidden|not permitted|Invalid/i,
        `Expected SSRF guard to reject ${badUrl}`
      );
    }

    assert.throws(
      () => validateSafeTargetUrl('http://api.example.com/mcp', { blockPrivate: true, requireHttps: true }),
      /HTTPS/i
    );

    const safe = validateSafeTargetUrl('https://api.example.com/mcp', {
      blockPrivate: true,
      requireHttps: true
    });
    assert.equal(safe.hostname, 'api.example.com');
  });

  it('rejects unauthenticated requests across protected project, change, and admin endpoints with 401', async () => {
    const routes = [
      '/api/projects',
      '/api/changes?projectId=2',
      '/api/overview?projectId=2',
      '/api/admin/metrics',
      '/api/admin/audit-logs'
    ];

    for (const path of routes) {
      const res = await fetch(`${baseUrl}${path}`);
      assert.equal(res.status, 401, `Expected 401 for unauthenticated ${path}`);
    }
  });

  it('returns 404 for both invalid ID formats (?projectId=2) and unowned tenant IDs (anti-enumeration)', async () => {
    const userFindStub = mock.method(User, 'findById', (id: string) =>
      makeQueryStub(
        id === TEST_USER_ID
          ? {
              _id: TEST_USER_ID,
              email: 'dev@company.com',
              plan: 'developer',
              role: 'user',
              status: 'active',
              tokenVersion: 0
            }
          : null
      )
    );
    const projectFindOneStub = mock.method(Project, 'findOne', () => makeQueryStub(null));
    const projectFindStub = mock.method(Project, 'find', () => makeQueryStub([]));

    try {
      const userToken = jwt.sign(
        { id: TEST_USER_ID, email: 'dev@company.com', plan: 'developer', role: 'user', tv: 0 },
        process.env.JWT_SECRET!,
        { expiresIn: '1h' }
      );
      const authHeaders = { Authorization: `Bearer ${userToken}` };

      // 1. Invalid ObjectId syntax (?projectId=2, :id=2) MUST return 404 instead of 400
      const changesInvalid = await fetch(`${baseUrl}/api/changes?projectId=2`, {
        headers: authHeaders
      });
      assert.equal(changesInvalid.status, 404);

      const overviewInvalid = await fetch(`${baseUrl}/api/overview?projectId=2`, {
        headers: authHeaders
      });
      assert.equal(overviewInvalid.status, 404);

      const projectInvalid = await fetch(`${baseUrl}/api/projects/2`, { headers: authHeaders });
      assert.equal(projectInvalid.status, 404);

      // 2. Valid 24-hex ObjectId owned by another user MUST also return 404 (not 403)
      const otherTenantProject = await fetch(`${baseUrl}/api/projects/${OTHER_PROJECT_ID}`, {
        headers: authHeaders
      });
      assert.equal(otherTenantProject.status, 404);

      const otherTenantChanges = await fetch(
        `${baseUrl}/api/changes?projectId=${OTHER_PROJECT_ID}`,
        { headers: authHeaders }
      );
      assert.equal(otherTenantChanges.status, 404);

      // 3. Regular user attempting Super-Admin audit log endpoint receives 403
      const nonAdminAudit = await fetch(`${baseUrl}/api/admin/audit-logs`, {
        headers: authHeaders
      });
      assert.equal(nonAdminAudit.status, 403);
    } finally {
      userFindStub.mock.restore();
      projectFindOneStub.mock.restore();
      projectFindStub.mock.restore();
    }
  });

  it('enforces double-submit X-CSRF-Token & Origin checks on HttpOnly cookie mutations', async () => {
    const userFindStub = mock.method(User, 'findById', () =>
      makeQueryStub({
        _id: TEST_USER_ID,
        email: 'dev@company.com',
        plan: 'developer',
        role: 'user',
        status: 'active',
        tokenVersion: 0
      })
    );
    const sysStub = mock.method(SystemConfig, 'findOne', () =>
      Promise.resolve({
        plans: DEFAULT_PLAN_TIERS,
        paymentsEnabled: false,
        paymentProvider: 'upi_qr',
        scanEnabled: true,
        scanTimeoutMs: 20000,
        maxConcurrentScans: 5,
        maintenanceMode: false
      })
    );
    const countStub = mock.method(Project, 'countDocuments', () => Promise.resolve(0));
    const createStub = mock.method(Project, 'create', async (doc: any) => ({
      _id: OTHER_PROJECT_ID,
      name: doc.name,
      userId: doc.userId,
      agents: doc.agents || [],
      toObject() {
        return this;
      }
    }));

    try {
      invalidateSystemConfigCache();

      // Step 1: Fetch double-submit CSRF cookie + token
      const csrfRes = await fetch(`${baseUrl}/api/auth/csrf`);
      assert.equal(csrfRes.status, 200);
      const csrfJson = (await csrfRes.json()) as { csrfToken: string };
      assert.match(csrfJson.csrfToken, /^[a-f0-9]{64}$/);

      const sessionJwt = jwt.sign(
        { id: TEST_USER_ID, email: 'dev@company.com', plan: 'developer', role: 'user', tv: 0 },
        process.env.JWT_SECRET!,
        { expiresIn: '1h' }
      );
      const cookieHeader = `${SESSION_COOKIE_NAME}=${sessionJwt}; ${CSRF_COOKIE_NAME}=${csrfJson.csrfToken}`;

      // Step 2: Cookie mutation WITHOUT X-CSRF-Token must fail with 403 CSRF_INVALID
      const missingCsrfRes = await fetch(`${baseUrl}/api/projects`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader,
          Origin: 'http://localhost:7509'
        },
        body: JSON.stringify({ name: 'Test Project' })
      });
      assert.equal(missingCsrfRes.status, 403);
      const missingBody = (await missingCsrfRes.json()) as { code?: string };
      assert.equal(missingBody.code, 'CSRF_INVALID');

      // Step 3: Cookie mutation with MISMATCHED X-CSRF-Token must fail with 403
      const wrongCsrfRes = await fetch(`${baseUrl}/api/projects`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader,
          Origin: 'http://localhost:7509',
          'X-CSRF-Token': 'f'.repeat(64)
        },
        body: JSON.stringify({ name: 'Test Project' })
      });
      assert.equal(wrongCsrfRes.status, 403);

      // Step 4: Cookie mutation from disallowed Origin must fail with 403
      const badOriginRes = await fetch(`${baseUrl}/api/projects`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader,
          Origin: 'https://evil-attacker.example',
          'X-CSRF-Token': csrfJson.csrfToken
        },
        body: JSON.stringify({ name: 'Test Project' })
      });
      assert.equal(badOriginRes.status, 403);

      // Step 5: Valid double-submit cookie + X-CSRF-Token + allowed Origin succeeds
      const okRes = await fetch(`${baseUrl}/api/projects`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader,
          Origin: 'http://localhost:7509',
          'X-CSRF-Token': csrfJson.csrfToken
        },
        body: JSON.stringify({ name: 'Verified Workspace' })
      });
      assert.equal(okRes.status, 201);
      const created = (await okRes.json()) as { name: string };
      assert.equal(created.name, 'Verified Workspace');
    } finally {
      invalidateSystemConfigCache();
      userFindStub.mock.restore();
      sysStub.mock.restore();
      countStub.mock.restore();
      createStub.mock.restore();
    }
  });

  it('verifies raw JSON HMAC signatures on Razorpay and Stripe webhook routes', async () => {
    const sysStub = mock.method(SystemConfig, 'findOne', () =>
      Promise.resolve({
        plans: DEFAULT_PLAN_TIERS,
        paymentsEnabled: true,
        paymentProvider: 'razorpay',
        scanEnabled: true,
        scanTimeoutMs: 20000,
        maxConcurrentScans: 5,
        maintenanceMode: false
      })
    );
    const txFindStub = mock.method(PaymentTransaction, 'findOne', () => Promise.resolve(null));

    try {
      invalidateSystemConfigCache();

      const rzpBody = JSON.stringify({
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_test_1', order_id: 'order_test_1' } } }
      });

      // Razorpay missing signature -> 401
      const rzpMissing = await fetch(`${baseUrl}/api/billing/webhook/razorpay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: rzpBody
      });
      assert.equal(rzpMissing.status, 401);

      // Razorpay forged signature -> 401
      const rzpForged = await fetch(`${baseUrl}/api/billing/webhook/razorpay`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Razorpay-Signature': 'deadbeef'.repeat(8)
        },
        body: rzpBody
      });
      assert.equal(rzpForged.status, 401);

      // Razorpay authentic raw-body HMAC -> 200
      const validRzpSig = crypto
        .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!)
        .update(rzpBody, 'utf8')
        .digest('hex');

      const rzpValid = await fetch(`${baseUrl}/api/billing/webhook/razorpay`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Razorpay-Signature': validRzpSig
        },
        body: rzpBody
      });
      assert.equal(rzpValid.status, 200);

      // Stripe webhook checks
      const stripeBody = JSON.stringify({
        type: 'checkout.session.completed',
        data: { object: { id: 'cs_test_1', payment_status: 'paid' } }
      });

      const stripeMissing = await fetch(`${baseUrl}/api/billing/webhook/stripe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: stripeBody
      });
      assert.equal(stripeMissing.status, 401);

      // Expired Stripe timestamp must fail even with otherwise computed HMAC
      const expiredTs = '1000000';
      const expiredSig = crypto
        .createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET!)
        .update(`${expiredTs}.${stripeBody}`, 'utf8')
        .digest('hex');

      const stripeExpired = await fetch(`${baseUrl}/api/billing/webhook/stripe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Stripe-Signature': `t=${expiredTs},v1=${expiredSig}`
        },
        body: stripeBody
      });
      assert.equal(stripeExpired.status, 401);

      // Valid current Stripe timestamp + HMAC -> 200
      const nowSec = String(Math.floor(Date.now() / 1000));
      const validStripeSig = crypto
        .createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET!)
        .update(`${nowSec}.${stripeBody}`, 'utf8')
        .digest('hex');

      const stripeValid = await fetch(`${baseUrl}/api/billing/webhook/stripe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Stripe-Signature': `t=${nowSec},v1=${validStripeSig}`
        },
        body: stripeBody
      });
      assert.equal(stripeValid.status, 200);
    } finally {
      invalidateSystemConfigCache();
      sysStub.mock.restore();
      txFindStub.mock.restore();
    }
  });
});
