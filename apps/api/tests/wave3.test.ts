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

const jwt = (await import('jsonwebtoken')).default;
const { config } = await import('../src/config.js');
const { app } = await import('../src/index.js');
const { User } = await import('../src/models/User.js');
const { Project } = await import('../src/models/Project.js');
const { ProjectInvite } = await import('../src/models/ProjectInvite.js');
const { Dependency } = await import('../src/models/Dependency.js');
const { McpOAuthState } = await import('../src/models/McpOAuthState.js');
const { Snapshot } = await import('../src/models/Snapshot.js');
const { ChangeEvent } = await import('../src/models/ChangeEvent.js');
const { SystemConfig, DEFAULT_PLAN_TIERS, invalidateSystemConfigCache } = await import(
  '../src/models/SystemConfig.js'
);
const {
  createGithubAppJwt,
  signGithubAppSetupToken,
  verifyGithubWebhookSignature
} = await import('../src/services/github.js');
const { resolveDependencyAuthToken } = await import('../src/services/mcpOAuth.js');
const { sanitizeDependencyForResponse } = await import('../src/lib/security.js');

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

describe('Unbrekt Wave 3 Enterprise Collaboration, GitHub App & MCP OAuth 2.1 Suite', () => {
  let server: http.Server;
  let baseUrl = '';
  const nativeFetch = globalThis.fetch;

  const OWNER_ID = '507f1f77bcf86cd799439301';
  const VIEWER_ID = '507f1f77bcf86cd799439302';
  const OUTSIDER_ID = '507f1f77bcf86cd799439303';
  const PROJECT_ID = '507f1f77bcf86cd799439311';
  const DEP_ID = '507f1f77bcf86cd799439322';
  const CHANGE_ID = '507f1f77bcf86cd799439333';

  before(async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    mock.restoreAll();
    invalidateSystemConfigCache();
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  });

  it('enforces workspace RBAC roles (viewer vs owner), anti-enumeration 404s, and plan seat-quota invites', async () => {
    const inviteStore: any[] = [];
    const ownerUser: any = {
      _id: OWNER_ID,
      email: 'owner@acme.dev',
      name: 'Owner',
      plan: 'free',
      role: 'user',
      status: 'active',
      tokenVersion: 0
    };
    const viewerUser: any = {
      _id: VIEWER_ID,
      email: 'viewer@acme.dev',
      name: 'Viewer',
      plan: 'free',
      role: 'user',
      status: 'active',
      tokenVersion: 0
    };
    const outsiderUser: any = {
      _id: OUTSIDER_ID,
      email: 'outsider@evil.dev',
      name: 'Outsider',
      plan: 'pro',
      role: 'user',
      status: 'active',
      tokenVersion: 0
    };

    const projectDoc: any = {
      _id: PROJECT_ID,
      userId: OWNER_ID,
      name: 'Team Sentinel Workspace',
      agents: [],
      members: [{ userId: VIEWER_ID, email: 'viewer@acme.dev', role: 'viewer', addedAt: new Date() }],
      save: async () => projectDoc,
      toObject: () => ({
        _id: PROJECT_ID,
        userId: OWNER_ID,
        name: projectDoc.name,
        agents: projectDoc.agents,
        members: projectDoc.members
      })
    };

    invalidateSystemConfigCache();
    const sysStub = mock.method(SystemConfig, 'findOne', () =>
      makeQueryStub({
        key: 'global',
        plans: DEFAULT_PLAN_TIERS,
        paymentsEnabled: false,
        paymentProvider: 'upi_qr',
        scanEnabled: true,
        maintenanceMode: false
      })
    );

    const userFindByIdStub = mock.method(User, 'findById', (id: any) => {
      const s = String(id);
      if (s === OWNER_ID) return makeQueryStub(ownerUser);
      if (s === VIEWER_ID) return makeQueryStub(viewerUser);
      if (s === OUTSIDER_ID) return makeQueryStub(outsiderUser);
      return makeQueryStub(null);
    });

    const projectFindOneStub = mock.method(Project, 'findOne', (query: any) => {
      // Simulate MongoDB `{ _id, $or: [{ userId }, { 'members.userId': userId }] }`
      const orClauses = Array.isArray(query?.$or) ? query.$or : [];
      const uid =
        orClauses.find((c: any) => c.userId)?.userId ||
        orClauses.find((c: any) => c['members.userId'])?.['members.userId'];
      if (query?._id && String(query._id) !== PROJECT_ID) {
        return makeQueryStub(null);
      }
      if (uid) {
        const hasAccess =
          String(projectDoc.userId) === String(uid) ||
          projectDoc.members.some((m: any) => String(m.userId) === String(uid));
        return makeQueryStub(hasAccess ? projectDoc : null);
      }
      return makeQueryStub(null);
    });
    const projectFindStub = mock.method(Project, 'find', (query: any) => {
      const orClauses = Array.isArray(query?.$or) ? query.$or : [];
      const uid =
        orClauses.find((c: any) => c.userId)?.userId ||
        orClauses.find((c: any) => c['members.userId'])?.['members.userId'];
      if (uid) {
        const hasAccess =
          String(projectDoc.userId) === String(uid) ||
          projectDoc.members.some((m: any) => String(m.userId) === String(uid));
        return makeQueryStub(hasAccess ? [projectDoc] : []);
      }
      return makeQueryStub([]);
    });
    const projectFindByIdStub = mock.method(Project, 'findById', (id: any) =>
      makeQueryStub(String(id) === PROJECT_ID ? projectDoc : null)
    );
    const changeFindOneStub = mock.method(ChangeEvent, 'findOne', (query: any) => {
      const allowedProjects: string[] = Array.isArray(query?.projectId?.$in)
        ? query.projectId.$in.map((id: any) => String(id))
        : [];
      const match =
        String(query?._id) === CHANGE_ID && allowedProjects.includes(PROJECT_ID)
          ? {
              _id: CHANGE_ID,
              projectId: PROJECT_ID,
              status: 'open',
              save: async function () {
                return this;
              }
            }
          : null;
      return makeQueryStub(match);
    });
    const depFindStub = mock.method(Dependency, 'find', () => makeQueryStub([]));
    const inviteCountStub = mock.method(ProjectInvite, 'countDocuments', () =>
      Promise.resolve(inviteStore.filter((i) => i.status === 'pending').length)
    );
    const inviteUpdateManyStub = mock.method(ProjectInvite, 'updateMany', () =>
      Promise.resolve({ matchedCount: 0 })
    );
    const inviteCreateStub = mock.method(ProjectInvite, 'create', (doc: any) => {
      const saved = {
        _id: `507f1f77bcf86cd79943934${inviteStore.length}`,
        ...doc,
        save: async () => saved,
        toObject: () => ({ ...saved })
      };
      inviteStore.push(saved);
      return Promise.resolve(saved);
    });
    const inviteFindOneStub = mock.method(ProjectInvite, 'findOne', (q: any) => {
      const match = inviteStore.find(
        (i) => i.tokenHash === q?.tokenHash && i.status === 'pending'
      );
      return makeQueryStub(match || null);
    });

    try {
      const ownerToken = jwt.sign(
        { id: OWNER_ID, email: ownerUser.email, plan: 'team', role: 'user', tv: 0 },
        process.env.JWT_SECRET!,
        { expiresIn: '1h' }
      );
      const viewerToken = jwt.sign(
        { id: VIEWER_ID, email: viewerUser.email, plan: 'free', role: 'user', tv: 0 },
        process.env.JWT_SECRET!,
        { expiresIn: '1h' }
      );
      const outsiderToken = jwt.sign(
        { id: OUTSIDER_ID, email: outsiderUser.email, plan: 'pro', role: 'user', tv: 0 },
        process.env.JWT_SECRET!,
        { expiresIn: '1h' }
      );

      // 1. Outsider gets strict 404 anti-enumeration
      const outsiderGet = await nativeFetch(`${baseUrl}/api/projects/${PROJECT_ID}`, {
        headers: { Authorization: `Bearer ${outsiderToken}` }
      });
      assert.equal(outsiderGet.status, 404);

      // 2. Viewer gets 200 on read endpoints, with `callerRole: 'viewer'`
      const viewerGet = await nativeFetch(`${baseUrl}/api/projects/${PROJECT_ID}`, {
        headers: { Authorization: `Bearer ${viewerToken}` }
      });
      assert.equal(viewerGet.status, 200);
      const viewerProj = (await viewerGet.json()) as { callerRole: string };
      assert.equal(viewerProj.callerRole, 'viewer');

      // 3. Viewer gets 403 on write routes (adding dependency, acknowledging change, pushing CLI snapshot, integrations)
      const [viewerAddDep, viewerAckChange, viewerCliPush, viewerPatchInt] = await Promise.all([
        nativeFetch(`${baseUrl}/api/projects/${PROJECT_ID}/dependencies`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${viewerToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'hacked', url: 'https://mcp.example.com' })
        }),
        nativeFetch(`${baseUrl}/api/changes/${CHANGE_ID}`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${viewerToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'acknowledged' })
        }),
        nativeFetch(`${baseUrl}/api/cli/push`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${viewerToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            project: PROJECT_ID,
            dep: 'cli-dep',
            tools: [{ name: 't1', description: 'd', inputSchema: { type: 'object', properties: {} } }]
          })
        }),
        nativeFetch(`${baseUrl}/api/projects/${PROJECT_ID}/integrations`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${viewerToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ githubRepo: 'acme/evil' })
        })
      ]);
      assert.equal(viewerAddDep.status, 403);
      assert.equal(viewerAckChange.status, 403);
      assert.equal(viewerCliPush.status, 403);
      assert.equal(viewerPatchInt.status, 403);

      // 4. Free tier owner cannot invite past maxMembers=1 seat limit
      const freeLimitInvite = await nativeFetch(`${baseUrl}/api/projects/${PROJECT_ID}/members/invite`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'outsider@evil.dev', role: 'editor' })
      });
      assert.equal(freeLimitInvite.status, 403);

      // 5. Team tier owner can invite collaborator, mismatching email gets 403, matching email accepts -> becomes member
      ownerUser.plan = 'team';
      const inviteRes = await nativeFetch(`${baseUrl}/api/projects/${PROJECT_ID}/members/invite`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'outsider@evil.dev', role: 'editor' })
      });
      assert.equal(inviteRes.status, 201);
      const inviteJson = (await inviteRes.json()) as { inviteUrl: string };
      const rawInviteToken = new URL(inviteJson.inviteUrl).searchParams.get('invite');
      assert.ok(rawInviteToken && rawInviteToken.length >= 32);

      // Wrong user trying to redeem invite gets 403
      const wrongRedeem = await nativeFetch(`${baseUrl}/api/projects/invites/accept`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${viewerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: rawInviteToken })
      });
      assert.equal(wrongRedeem.status, 403);

      // Matching user redeems -> promoted into project.members as 'editor'
      const validRedeem = await nativeFetch(`${baseUrl}/api/projects/invites/accept`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${outsiderToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: rawInviteToken })
      });
      assert.equal(validRedeem.status, 200);
      assert.ok(projectDoc.members.some((m: any) => m.email === 'outsider@evil.dev' && m.role === 'editor'));
    } finally {
      sysStub.mock.restore();
      userFindByIdStub.mock.restore();
      projectFindOneStub.mock.restore();
      projectFindStub.mock.restore();
      projectFindByIdStub.mock.restore();
      changeFindOneStub.mock.restore();
      depFindStub.mock.restore();
      inviteCountStub.mock.restore();
      inviteUpdateManyStub.mock.restore();
      inviteCreateStub.mock.restore();
      inviteFindOneStub.mock.restore();
    }
  });

  it('signs valid RS256 GitHub App JWTs, connects installation IDs, and verifies/handles signed installation deletion webhooks', async () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const webhookSecret = 'ghapp_test_webhook_secret_xyz';

    const prevAppId = config.GITHUB_APP_ID;
    const prevPrivKey = config.GITHUB_APP_PRIVATE_KEY;
    const prevWebhookSecret = config.GITHUB_APP_WEBHOOK_SECRET;
    (config as any).GITHUB_APP_ID = '998877';
    (config as any).GITHUB_APP_PRIVATE_KEY = privatePem;
    (config as any).GITHUB_APP_WEBHOOK_SECRET = webhookSecret;

    // 1. Verify RS256 JWT cryptographic signature
    const appJwt = createGithubAppJwt();
    const parts = appJwt.split('.');
    assert.equal(parts.length, 3);
    const verified = crypto.verify(
      'RSA-SHA256',
      Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8'),
      publicPem,
      Buffer.from(parts[2], 'base64url')
    );
    assert.equal(verified, true);
    const decodedPayload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    assert.equal(decodedPayload.iss, '998877');

    // 2. Verify GitHub HMAC-SHA256 webhook helper
    const sampleBody = Buffer.from('{"zen":"Design for failure"}', 'utf8');
    const validSig = `sha256=${crypto.createHmac('sha256', webhookSecret).update(sampleBody).digest('hex')}`;
    assert.equal(verifyGithubWebhookSignature(sampleBody, validSig), true);
    assert.equal(verifyGithubWebhookSignature(sampleBody, `sha256=${'0'.repeat(64)}`), false);

    // 3. Connect installation endpoint + signed webhook cleanup
    const mockProject: any = {
      _id: PROJECT_ID,
      userId: OWNER_ID,
      name: 'GitHub App Repo',
      githubAuthMode: 'pat',
      githubInstallationId: undefined as number | undefined,
      save: async () => mockProject,
      toObject: () => ({ ...mockProject })
    };

    const userStub = mock.method(User, 'findById', () =>
      makeQueryStub({ _id: OWNER_ID, email: 'owner@acme.dev', plan: 'pro', role: 'user', status: 'active', tokenVersion: 0 })
    );
    const projFindOneStub = mock.method(Project, 'findOne', () => makeQueryStub(mockProject));
    const updateManyCalls: any[] = [];
    const projUpdateManyStub = mock.method(Project, 'updateMany', (filter: any, update: any) => {
      updateManyCalls.push({ filter, update });
      mockProject.githubInstallationId = undefined;
      mockProject.githubAuthMode = 'pat';
      return Promise.resolve({ matchedCount: 1, modifiedCount: 1 });
    });

    const fetchStub = mock.method(globalThis, 'fetch', async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (url.startsWith(baseUrl)) {
        return nativeFetch(input, init);
      }
      if (url.includes('/app/installations/123456/access_tokens')) {
        return new Response(
          JSON.stringify({
            token: 'ghs_test_installation_token_001',
            expires_at: new Date(Date.now() + 3600_000).toISOString()
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });

    try {
      const ownerToken = jwt.sign(
        { id: OWNER_ID, email: 'owner@acme.dev', plan: 'pro', role: 'user', tv: 0 },
        process.env.JWT_SECRET!,
        { expiresIn: '1h' }
      );

      // Unverified blind installationId without setupToken/OAuth/PAT proof -> 403
      const blindConnectRes = await nativeFetch(`${baseUrl}/api/projects/${PROJECT_ID}/github-app/connect`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ installationId: 123456, authMode: 'app' })
      });
      assert.equal(blindConnectRes.status, 403);

      // Signed setupToken proving installation ownership -> 200
      const setupToken = signGithubAppSetupToken({
        projectId: PROJECT_ID,
        userId: OWNER_ID,
        installationId: 123456
      });
      const connectRes = await nativeFetch(`${baseUrl}/api/projects/${PROJECT_ID}/github-app/connect`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ installationId: 123456, authMode: 'app', setupToken })
      });
      assert.equal(connectRes.status, 200);
      assert.equal(mockProject.githubAuthMode, 'app');
      assert.equal(mockProject.githubInstallationId, 123456);

      // Invalid webhook signature -> 401
      const uninstallBody = JSON.stringify({
        action: 'deleted',
        installation: { id: 123456 }
      });
      const badHookRes = await nativeFetch(`${baseUrl}/api/projects/github-webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-github-event': 'installation',
          'x-hub-signature-256': `sha256=${'f'.repeat(64)}`
        },
        body: uninstallBody
      });
      assert.equal(badHookRes.status, 401);

      // Valid signed deletion webhook -> 200 + clears installationId cleanly
      const goodHookSig = `sha256=${crypto
        .createHmac('sha256', webhookSecret)
        .update(uninstallBody, 'utf8')
        .digest('hex')}`;
      const goodHookRes = await nativeFetch(`${baseUrl}/api/projects/github-webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-github-event': 'installation',
          'x-hub-signature-256': goodHookSig
        },
        body: uninstallBody
      });
      assert.equal(goodHookRes.status, 200);
      assert.equal(updateManyCalls.length, 1);
      assert.equal(updateManyCalls[0].filter.githubInstallationId, 123456);
      assert.equal(mockProject.githubAuthMode, 'pat');
    } finally {
      (config as any).GITHUB_APP_ID = prevAppId;
      (config as any).GITHUB_APP_PRIVATE_KEY = prevPrivKey;
      (config as any).GITHUB_APP_WEBHOOK_SECRET = prevWebhookSecret;
      fetchStub.mock.restore();
      userStub.mock.restore();
      projFindOneStub.mock.restore();
      projUpdateManyStub.mock.restore();
    }
  });

  it('completes full upstream MCP OAuth 2.1 + PKCE discovery, callback exchange, secret masking, and transparent token refresh', async () => {
    let oauthBaseUrl = '';
    const tokenRequests: Array<{ grant_type: string; code_verifier?: string; refresh_token?: string }> = [];

    const mockOAuthServer = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const raw = Buffer.concat(chunks).toString('utf8');

      if (req.url === '/.well-known/oauth-protected-resource') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            resource: `${oauthBaseUrl}/mcp`,
            authorization_servers: [oauthBaseUrl],
            scopes_supported: ['mcp:tools:read']
          })
        );
        return;
      }

      if (req.url === '/.well-known/oauth-authorization-server') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            issuer: oauthBaseUrl,
            authorization_endpoint: `${oauthBaseUrl}/authorize`,
            token_endpoint: `${oauthBaseUrl}/token`,
            code_challenge_methods_supported: ['S256']
          })
        );
        return;
      }

      if (req.url === '/token' && req.method === 'POST') {
        const form = new URLSearchParams(raw);
        const grantType = form.get('grant_type') || '';
        tokenRequests.push({
          grant_type: grantType,
          code_verifier: form.get('code_verifier') || undefined,
          refresh_token: form.get('refresh_token') || undefined
        });

        if (grantType === 'authorization_code') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              access_token: 'mcp_oauth_access_initial_secret',
              refresh_token: 'mcp_oauth_refresh_secret_1',
              expires_in: 3600,
              token_type: 'Bearer'
            })
          );
          return;
        }

        if (grantType === 'refresh_token') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              access_token: 'mcp_oauth_access_refreshed_secret_2',
              refresh_token: 'mcp_oauth_refresh_secret_2',
              expires_in: 3600,
              token_type: 'Bearer'
            })
          );
          return;
        }
      }

      if (req.url === '/mcp' && req.method === 'POST') {
        const auth = req.headers.authorization || '';
        if (auth !== 'Bearer mcp_oauth_access_initial_secret') {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Unauthorized' }));
          return;
        }
        const rpc = JSON.parse(raw || '{}');
        if (rpc.method === 'initialize') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: rpc.id,
              result: { protocolVersion: '2025-03-26', capabilities: {} }
            })
          );
          return;
        }
        if (rpc.method === 'tools/list') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: rpc.id,
              result: {
                tools: [
                  {
                    name: 'get_customer_balance',
                    description: 'Read customer ledger balance',
                    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
                  }
                ]
              }
            })
          );
          return;
        }
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) =>
      mockOAuthServer.listen(0, '127.0.0.1', () => resolve())
    );
    const mockAddr = mockOAuthServer.address() as { port: number };
    oauthBaseUrl = `http://127.0.0.1:${mockAddr.port}`;

    const oauthStateStore: any[] = [];
    const mockProject: any = {
      _id: PROJECT_ID,
      userId: OWNER_ID,
      name: 'OAuth MCP Workspace',
      agents: [],
      save: async () => mockProject
    };
    const mockDep: any = {
      _id: DEP_ID,
      projectId: PROJECT_ID,
      name: 'oauth-billing-mcp',
      url: `${oauthBaseUrl}/mcp`,
      type: 'mcp',
      transport: 'http',
      authType: 'none',
      oauthStatus: 'disconnected',
      save: async () => mockDep,
      toObject: () => ({ ...mockDep })
    };

    invalidateSystemConfigCache();
    const sysStub = mock.method(SystemConfig, 'findOne', () =>
      makeQueryStub({
        key: 'global',
        plans: DEFAULT_PLAN_TIERS,
        paymentsEnabled: false,
        paymentProvider: 'upi_qr',
        scanEnabled: true,
        scanTimeoutMs: 5000,
        maintenanceMode: false
      })
    );
    const userStub = mock.method(User, 'findById', () =>
      makeQueryStub({ _id: OWNER_ID, email: 'owner@acme.dev', plan: 'pro', role: 'user', status: 'active', tokenVersion: 0 })
    );
    const projFindOneStub = mock.method(Project, 'findOne', () => makeQueryStub(mockProject));
    const projFindByIdStub = mock.method(Project, 'findById', () => makeQueryStub(mockProject));
    const depFindOneStub = mock.method(Dependency, 'findOne', () => makeQueryStub(mockDep));
    const depFindByIdStub = mock.method(Dependency, 'findById', () => makeQueryStub(mockDep));
    const stateCreateStub = mock.method(McpOAuthState, 'create', (doc: any) => {
      oauthStateStore.push(doc);
      return Promise.resolve(doc);
    });
    const stateFindAndDeleteStub = mock.method(McpOAuthState, 'findOneAndDelete', (q: any) => {
      const idx = oauthStateStore.findIndex((s) => s.stateHash === q?.stateHash);
      if (idx === -1) return Promise.resolve(null);
      const [found] = oauthStateStore.splice(idx, 1);
      return Promise.resolve(found);
    });
    const snapFindOneStub = mock.method(Snapshot, 'findOne', () => makeQueryStub(null));
    const snapCreateStub = mock.method(Snapshot, 'create', (doc: any) =>
      Promise.resolve({ _id: '507f1f77bcf86cd799439399', ...doc })
    );
    const changeCreateStub = mock.method(ChangeEvent, 'create', (doc: any) =>
      Promise.resolve({ _id: CHANGE_ID, ...doc })
    );

    try {
      const ownerToken = jwt.sign(
        { id: OWNER_ID, email: 'owner@acme.dev', plan: 'pro', role: 'user', tv: 0 },
        process.env.JWT_SECRET!,
        { expiresIn: '1h' }
      );

      // 1. Initiate OAuth 2.1 + PKCE authorization flow
      const startRes = await nativeFetch(
        `${baseUrl}/api/projects/${PROJECT_ID}/dependencies/${DEP_ID}/oauth/start`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ clientId: 'unbrekt-pkce-client' })
        }
      );
      assert.equal(startRes.status, 200);
      const startJson = (await startRes.json()) as {
        authorizationUrl: string;
        clientId: string;
      };
      const authUrl = new URL(startJson.authorizationUrl);
      assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
      assert.equal(authUrl.searchParams.get('client_id'), 'unbrekt-pkce-client');
      const challenge = authUrl.searchParams.get('code_challenge')!;
      const rawState = authUrl.searchParams.get('state')!;
      assert.ok(challenge && rawState);

      // 2. Simulate callback redirect from upstream Authorization Server (manual redirect inspection)
      const callbackRes = await nativeFetch(
        `${baseUrl}/api/mcp-oauth/callback?code=auth_code_999&state=${encodeURIComponent(rawState)}`,
        { redirect: 'manual' }
      );
      assert.equal(callbackRes.status, 302);
      const location = callbackRes.headers.get('location') || '';
      assert.match(location, /oauth=connected/);

      // Verify PKCE code_verifier hashed cleanly back to the authorization challenge
      assert.equal(tokenRequests[0].grant_type, 'authorization_code');
      const recomputedChallenge = crypto
        .createHash('sha256')
        .update(tokenRequests[0].code_verifier || '', 'ascii')
        .digest('base64url');
      assert.equal(recomputedChallenge, challenge);

      // Verify stored encrypted tokens & clean API response sanitization
      assert.equal(mockDep.oauthStatus, 'connected');
      assert.ok(mockDep.encryptedOAuthAccessToken);
      assert.ok(mockDep.encryptedOAuthRefreshToken);

      const sanitized = sanitizeDependencyForResponse(mockDep);
      assert.equal(sanitized.encryptedOAuthAccessToken, undefined);
      assert.equal(sanitized.encryptedOAuthRefreshToken, undefined);
      assert.equal(sanitized.hasOAuthAccessToken, true);
      assert.equal(sanitized.hasOAuthRefreshToken, true);

      // 3. Force near-expiry and verify transparent refresh_token grant executes automatically
      mockDep.oauthTokenExpiresAt = new Date(Date.now() + 10_000);
      const resolvedToken = await resolveDependencyAuthToken(mockDep);
      assert.equal(resolvedToken, 'mcp_oauth_access_refreshed_secret_2');
      assert.equal(tokenRequests[1].grant_type, 'refresh_token');
      assert.equal(tokenRequests[1].refresh_token, 'mcp_oauth_refresh_secret_1');
    } finally {
      sysStub.mock.restore();
      userStub.mock.restore();
      projFindOneStub.mock.restore();
      projFindByIdStub.mock.restore();
      depFindOneStub.mock.restore();
      depFindByIdStub.mock.restore();
      stateCreateStub.mock.restore();
      stateFindAndDeleteStub.mock.restore();
      snapFindOneStub.mock.restore();
      snapCreateStub.mock.restore();
      changeCreateStub.mock.restore();
      await new Promise<void>((resolve, reject) =>
        mockOAuthServer.close((e) => (e ? reject(e) : resolve()))
      );
    }
  });
});
