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

  it('preserves JSON Schema keywords ($schema, $ref, $defs) and dotted properties on CLI push while stripping NoSQL operators, and stops GITHUB_TOKEN fallback & 2FA leaks', async () => {
    const { resolveProjectGithubToken } = await import('../src/services/github.js');
    const { extractSiteKey } = await import('../src/lib/authCookies.js');
    const { extractClientIp } = await import('../src/services/turnstile.js');
    const { acquireQuotaLock } = await import('../src/lib/quotaLock.js');

    // 1. No host GITHUB_TOKEN leakage
    const prevGhToken = process.env.GITHUB_TOKEN;
    process.env.GITHUB_TOKEN = 'ghp_host_secret_should_never_leak';
    try {
      const resolved = await resolveProjectGithubToken({ githubAuthMode: 'pat' });
      assert.equal(resolved, undefined);
    } finally {
      if (prevGhToken === undefined) delete process.env.GITHUB_TOKEN;
      else process.env.GITHUB_TOKEN = prevGhToken;
    }

    // 2. Multi-label TLDs & shared hosting suffixes distinguished for cookie site boundaries
    assert.equal(extractSiteKey('https://app-one.onrender.com'), 'app-one.onrender.com');
    assert.notEqual(
      extractSiteKey('https://app-one.onrender.com'),
      extractSiteKey('https://app-two.onrender.com')
    );
    assert.notEqual(extractSiteKey('https://a.co.uk'), extractSiteKey('https://b.co.uk'));
    assert.equal(extractSiteKey('https://unbrekt.com'), extractSiteKey('https://api.unbrekt.com'));

    // 3. Validated IP extraction ignores unvalidated spoofed CF-Connecting-IP when opt-in disabled
    const spoofedReq = {
      ip: '203.0.113.42',
      headers: { 'cf-connecting-ip': '198.51.100.99' }
    } as any;
    assert.equal(extractClientIp(spoofedReq), '203.0.113.42');

    // 4. Shared quota lock blocks concurrent mutations on the same owner across routes
    const lock1 = await acquireQuotaLock(TEST_USER_ID);
    assert.equal(lock1.acquired, true);
    const lock2 = await acquireQuotaLock(TEST_USER_ID);
    assert.equal(lock2.acquired, false);
    await lock1.release();
    const lock3 = await acquireQuotaLock(TEST_USER_ID);
    assert.equal(lock3.acquired, true);
    await lock3.release();

    // 5. CLI push preserves $schema, $defs, $ref, and dotted schema keys while stripping $where / $ne
    const { Dependency } = await import('../src/models/Dependency.js');
    const { Snapshot } = await import('../src/models/Snapshot.js');
    const { ChangeEvent } = await import('../src/models/ChangeEvent.js');
    const { AlertSetting } = await import('../src/models/AlertSetting.js');

    let capturedTools: any[] = [];
    const userStub = mock.method(User, 'findById', () =>
      makeQueryStub({
        _id: TEST_USER_ID,
        email: 'dev@company.com',
        plan: 'developer',
        role: 'user',
        status: 'active',
        tokenVersion: 0
      })
    );
    const projFindOneStub = mock.method(Project, 'findOne', () =>
      makeQueryStub({
        _id: OTHER_PROJECT_ID,
        name: 'Schema Repo',
        userId: TEST_USER_ID,
        agents: []
      })
    );
    const depFindOneStub = mock.method(Dependency, 'findOne', () =>
      makeQueryStub({
        _id: '507f1f77bcf86cd799439088',
        projectId: OTHER_PROJECT_ID,
        name: 'my_mcp',
        url: 'http://localhost:3000',
        status: 'healthy',
        save: async () => {}
      })
    );
    const snapFindOneStub = mock.method(Snapshot, 'findOne', () => makeQueryStub(null));
    const snapCreateStub = mock.method(Snapshot, 'create', async (doc: any) => {
      capturedTools = doc.tools || [];
      return { _id: '507f1f77bcf86cd799439089', ...doc };
    });
    const alertFindStub = mock.method(AlertSetting, 'findOne', () => makeQueryStub(null));
    const chFindStub = mock.method(ChangeEvent, 'create', async (d: any) => d);

    try {
      const cliToken = jwt.sign(
        { id: TEST_USER_ID, email: 'dev@company.com', plan: 'developer', role: 'user', tv: 0 },
        process.env.JWT_SECRET!,
        { expiresIn: '1h' }
      );
      const pushRes = await fetch(`${baseUrl}/api/cli/push`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cliToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: OTHER_PROJECT_ID,
          dep: 'my_mcp',
          tools: [
            {
              name: 'create_user',
              description: 'Creates a user record',
              inputSchema: {
                $schema: 'https://json-schema.org/draft/2020-12/schema',
                $defs: { Address: { type: 'object' } },
                type: 'object',
                $where: 'evil_nosql_injection()',
                properties: {
                  'user.email': { type: 'string' },
                  addr: { $ref: '#/$defs/Address' },
                  badOp: { $ne: null }
                }
              }
            }
          ]
        })
      });
      assert.equal(pushRes.status, 200);
      assert.equal(capturedTools.length, 1);
      const schema = capturedTools[0].inputSchema;
      assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
      assert.deepEqual(schema.$defs, { Address: { type: 'object' } });
      assert.equal(schema.properties['user.email'].type, 'string');
      assert.equal(schema.properties.addr.$ref, '#/$defs/Address');
      assert.equal(schema.$where, undefined);
      assert.equal(schema.properties.badOp.$ne, undefined);
    } finally {
      userStub.mock.restore();
      projFindOneStub.mock.restore();
      depFindOneStub.mock.restore();
      snapFindOneStub.mock.restore();
      snapCreateStub.mock.restore();
      alertFindStub.mock.restore();
      chFindStub.mock.restore();
    }
  });

  it('redacts 2FA secrets on admin user endpoints, cleans invites/OAuth state on DELETE /me, and blocks cross-tenant GitHub App hijacks', async () => {
    const { ProjectInvite } = await import('../src/models/ProjectInvite.js');
    const { McpOAuthState } = await import('../src/models/McpOAuthState.js');
    const { Dependency } = await import('../src/models/Dependency.js');
    const { Snapshot } = await import('../src/models/Snapshot.js');
    const { ChangeEvent } = await import('../src/models/ChangeEvent.js');
    const { AlertSetting } = await import('../src/models/AlertSetting.js');
    const { AlertLog } = await import('../src/models/AlertLog.js');
    const { OAuthCode } = await import('../src/models/OAuthCode.js');
    const { ApiKey } = await import('../src/models/ApiKey.js');
    const { config } = await import('../src/config.js');
    const { signGithubAppSetupToken } = await import('../src/services/github.js');

    const selectCalls: string[] = [];
    const deletedCollections: string[] = [];
    const pulledMembers: any[] = [];

    const userFindStub = mock.method(User, 'find', () => {
      const q: any = {
        select: (proj: string) => {
          selectCalls.push(proj);
          return q;
        },
        sort: () => q,
        skip: () => q,
        limit: () => q,
        lean: async () => [
          {
            _id: TEST_USER_ID,
            email: 'admin@unbrekt.com',
            plan: 'pro',
            role: 'admin',
            status: 'active'
          }
        ]
      };
      return q;
    });
    const userCountStub = mock.method(User, 'countDocuments', async () => 1);
    const userFindByIdStub = mock.method(User, 'findById', (id: string) =>
      makeQueryStub({
        _id: id,
        email: 'admin@unbrekt.com',
        plan: 'pro',
        role: 'admin',
        status: 'active',
        tokenVersion: 0
      })
    );
    const depAggStub = mock.method(Dependency, 'aggregate', async () => []);
    const projFindStub = mock.method(Project, 'find', () =>
      makeQueryStub([{ _id: OTHER_PROJECT_ID, userId: TEST_USER_ID }])
    );
    const depFindStub = mock.method(Dependency, 'find', () => makeQueryStub([]));

    const snapDel = mock.method(Snapshot, 'deleteMany', async () => ({ deletedCount: 0 }));
    const chDel = mock.method(ChangeEvent, 'deleteMany', async () => ({ deletedCount: 0 }));
    const depDel = mock.method(Dependency, 'deleteMany', async () => ({ deletedCount: 0 }));
    const invDel = mock.method(ProjectInvite, 'deleteMany', async () => {
      deletedCollections.push('ProjectInvite');
      return { deletedCount: 1 };
    });
    const oauthStateDel = mock.method(McpOAuthState, 'deleteMany', async () => {
      deletedCollections.push('McpOAuthState');
      return { deletedCount: 1 };
    });
    const projPull = mock.method(Project, 'updateMany', async (_f: any, u: any) => {
      pulledMembers.push(u);
      return { modifiedCount: 1 };
    });
    const projDel = mock.method(Project, 'deleteMany', async () => ({ deletedCount: 1 }));
    const asDel = mock.method(AlertSetting, 'deleteMany', async () => ({ deletedCount: 0 }));
    const alDel = mock.method(AlertLog, 'deleteMany', async () => ({ deletedCount: 0 }));
    const ptDel = mock.method(PaymentTransaction, 'deleteMany', async () => ({ deletedCount: 0 }));
    const ocDel = mock.method(OAuthCode, 'deleteMany', async () => ({ deletedCount: 0 }));
    const akDel = mock.method(ApiKey, 'deleteMany', async () => ({ deletedCount: 0 }));
    const uDel = mock.method(User, 'findByIdAndDelete', async () => null);

    // Cross-tenant GitHub App connect check stubbing
    const ANOTHER_OWNER = '507f1f77bcf86cd799439022';
    const ATTACKER_PROJECT_ID = '507f1f77bcf86cd799439033';
    const prevAppId = config.GITHUB_APP_ID;
    const prevPrivKey = config.GITHUB_APP_PRIVATE_KEY;
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    (config as any).GITHUB_APP_ID = '991122';
    (config as any).GITHUB_APP_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    const projFindOneStub = mock.method(Project, 'findOne', (filter: any) => {
      if (filter?.githubInstallationId === 777888) {
        return makeQueryStub({ _id: OTHER_PROJECT_ID, userId: ANOTHER_OWNER });
      }
      return makeQueryStub({
        _id: ATTACKER_PROJECT_ID,
        userId: TEST_USER_ID,
        name: 'Attacker WS',
        githubRepo: '',
        save: async () => {}
      });
    });

    try {
      const adminToken = jwt.sign(
        { id: TEST_USER_ID, email: 'admin@unbrekt.com', plan: 'pro', role: 'admin', tv: 0 },
        process.env.JWT_SECRET!,
        { expiresIn: '1h' }
      );

      // 1. Admin /users projection explicitly strips 2FA secret & backup code fields
      const adminUsersRes = await fetch(`${baseUrl}/api/admin/users`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(adminUsersRes.status, 200);
      assert.equal(
        selectCalls.some(
          (s) =>
            s.includes('-encryptedTwoFactorSecret') &&
            s.includes('-encryptedPendingTwoFactorSecret') &&
            s.includes('-twoFactorBackupCodeHashes')
        ),
        true
      );

      // 2. DELETE /api/auth/me purges invites, McpOAuthState, and pulls team memberships
      const delMeRes = await fetch(`${baseUrl}/api/auth/me`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(delMeRes.status, 204);
      assert.equal(deletedCollections.includes('ProjectInvite'), true);
      assert.equal(deletedCollections.includes('McpOAuthState'), true);
      assert.equal(pulledMembers.length, 1);

      // 3. Cross-tenant GitHub App connect targeting installation owned by ANOTHER_OWNER returns 409
      const validSetupToken = signGithubAppSetupToken({
        projectId: ATTACKER_PROJECT_ID,
        userId: TEST_USER_ID,
        installationId: 777888
      });
      const hijackRes = await fetch(`${baseUrl}/api/projects/${ATTACKER_PROJECT_ID}/github-app/connect`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ installationId: 777888, authMode: 'app', setupToken: validSetupToken })
      });
      assert.equal(hijackRes.status, 409);
    } finally {
      (config as any).GITHUB_APP_ID = prevAppId;
      (config as any).GITHUB_APP_PRIVATE_KEY = prevPrivKey;
      userFindStub.mock.restore();
      userCountStub.mock.restore();
      userFindByIdStub.mock.restore();
      depAggStub.mock.restore();
      projFindStub.mock.restore();
      depFindStub.mock.restore();
      snapDel.mock.restore();
      chDel.mock.restore();
      depDel.mock.restore();
      invDel.mock.restore();
      oauthStateDel.mock.restore();
      projPull.mock.restore();
      projDel.mock.restore();
      asDel.mock.restore();
      alDel.mock.restore();
      ptDel.mock.restore();
      ocDel.mock.restore();
      akDel.mock.restore();
      uDel.mock.restore();
      projFindOneStub.mock.restore();
    }
  });

  it('hardens GitHub callback Content-Type, setup state replay, Admin HPP filters, null PATCH bodies, and mailto email syntax', async () => {
    const {
      consumeGithubAppSetupNonce,
      signGithubAppSetupState,
      verifyGithubAppSetupState
    } = await import('../src/services/github.js');

    const userFindByIdStub = mock.method(User, 'findById', (id: string) =>
      makeQueryStub({
        _id: id,
        email: 'admin@unbrekt.com',
        plan: 'pro',
        role: 'admin',
        status: 'active',
        tokenVersion: 0
      })
    );

    try {
      const adminToken = jwt.sign(
        { id: TEST_USER_ID, email: 'admin@unbrekt.com', plan: 'pro', role: 'admin', tv: 0 },
        process.env.JWT_SECRET!,
        { expiresIn: '1h' }
      );

      // 1. GitHub App callback returns text/plain on invalid parameters (never text/html)
      const ghCallbackErr = await fetch(`${baseUrl}/api/projects/github-app/callback?state=bad&installation_id=abc`);
      assert.equal(ghCallbackErr.status, 400);
      assert.match(ghCallbackErr.headers.get('content-type') || '', /^text\/plain/i);

      // 2. Single-use nonce replay prevention on GitHub App setup state
      const stateJwt = signGithubAppSetupState({
        projectId: OTHER_PROJECT_ID,
        userId: TEST_USER_ID
      });
      const decoded = verifyGithubAppSetupState(stateJwt);
      assert.ok(decoded && decoded.nonce.length >= 16);
      assert.equal(await consumeGithubAppSetupNonce(decoded.nonce, decoded.userId), true);
      assert.equal(await consumeGithubAppSetupNonce(decoded.nonce, decoded.userId), false);

      // 3. Admin query HPP / invalid enum filters return 400
      const hppUsersRes = await fetch(`${baseUrl}/api/admin/users?plan=free&plan=pro`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(hppUsersRes.status, 400);

      const badTxStatus = await fetch(`${baseUrl}/api/admin/transactions?status=invalid_state`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(badTxStatus.status, 400);

      const badDepStatus = await fetch(`${baseUrl}/api/admin/dependencies?status=invalid_scan`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(badDepStatus.status, 400);

      // 4. Null/empty PATCH bodies return 400 (never 500 TypeError)
      const nullTxPatch = await fetch(`${baseUrl}/api/admin/transactions/${OTHER_PROJECT_ID}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(nullTxPatch.status, 400);

      const nullInqPatch = await fetch(`${baseUrl}/api/admin/inquiries/${OTHER_PROJECT_ID}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(nullInqPatch.status, 400);

      const nullMePatch = await fetch(`${baseUrl}/api/auth/me`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(nullMePatch.status, 400);

      // 5. Contact form rejects mailto-parameter injection chars in email
      const badContactRes = await fetch(`${baseUrl}/api/auth/contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Test User',
          email: '"test?bcc=evil@example.com"@example.com',
          message: 'Hello this is a test contact message.'
        })
      });
      assert.equal(badContactRes.status, 400);
    } finally {
      userFindByIdStub.mock.restore();
    }
  });
});
