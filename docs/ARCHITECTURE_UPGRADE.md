# Unbrekt Production Engineering Architecture Upgrade

This document describes the production engineering hardening applied across `@unbrekt/core`, `@unbrekt/sdk`, `@unbrekt/cli`, and `@unbrekt/api` while preserving full API and client backward compatibility.

---

## 1. High-Level Production Topology

```text
Customers / CLI / Agents
  │
  ▼ (HTTPS + WAF / Turnstile + Nginx)
API Gateway & Auth (apps/api/dist/index.js)
  ├─ Security middleware: Helmet, CORS allowlist, Origin+CSRF double-submit, NoSQL sanitizer, HS256 JWT pinning
  ├─ Routes: /api/auth (/refresh), /api/projects (paginated, ?async=true, /baseline/*), /api/billing, /api/admin
  └─ Probes & Telemetry: GET /healthz, GET /readyz, GET /metrics (admin session or METRICS_SECRET)
  │
  ▼
MongoDB Cluster (Connection Pool + Explicit Indexes via `npm run db:indexes`)
  ├─ Core Domain: User, Project, Dependency, Snapshot, ChangeEvent, AlertLog
  ├─ Governance & Integrity: signed baselines (`approvedBaselineSnapshotId`, `baselineIntegrityHash`, `baselineHistory`)
  └─ Queue, Outbox & Replay Guards: `ScanJob`, `AlertOutbox`, `WorkerHeartbeat`, `WebhookEvent`
  ▲
  │ Atomic Lease Claim + Exponential Retry + DLQ + Backpressure
Independent Scanner Workers (apps/api/dist/worker.js — horizontally scalable)
  ├─ Polls `ScanJob` queue, enforces `MAX_TENANT_CONCURRENT_SCANS`, renews lease, enforces scan timeouts
  ├─ Executes `@unbrekt/core` SSRF/DNS-safe MCP discovery + contract analysis + drift diffing
  └─ Writes `Snapshot` + `ChangeEvent` + `AlertOutbox` atomically via `withMongoTransaction`
       └─ Drains `AlertOutbox` -> SMTP / Resend / Slack (sanitized mrkdwn) -> `AlertLog`
```

---

## 2. Durable Job Queue Decision: MongoDB-Backed Queue vs. Redis / BullMQ / RabbitMQ

### Choice
Unbrekt uses a persistent **MongoDB-backed queue (`ScanJob`, `AlertOutbox`, `WorkerHeartbeat`)** rather than introducing Redis + BullMQ or RabbitMQ right now.

### Engineering Rationale
1. **Zero new infrastructure dependency**: Every deployment already provisions MongoDB (self-hosted container or MongoDB Atlas). Avoiding a mandatory Redis cluster keeps single-VPS Docker Compose, air-gapped VPC, and low-ops SaaS deployments simple.
2. **Eliminates dual-write consistency bugs**: Enqueueing jobs and writing outbox alerts (`AlertOutbox`) alongside domain models happens inside the same MongoDB database and can participate in `withMongoTransaction` sessions on replica sets.
3. **Full queue semantics already satisfied**:
   - **Per-dependency duplicate prevention**: Partial unique index on active (`queued` / `running`) jobs prevents concurrent duplicate queued scans per `dependencyId`.
   - **Atomic lease claiming**: `claimNextScanJob` uses `findOneAndUpdate` sorted by priority and `nextRunAt` with lease expiration (`WORKER_LEASE_MS`).
   - **Multi-tenant fairness & backpressure**: `MAX_TENANT_CONCURRENT_SCANS`, `MAX_TENANT_QUEUED_JOBS`, and `MAX_GLOBAL_QUEUED_JOBS` prevent noisy neighbors and unbounded backlog growth.
   - **Crash recovery & DLQ**: `recoverStaleJobs` reclaims expired worker leases (`attempts < maxAttempts`) or transitions exhausted jobs to `dead_letter` (inspectable and replayable via `GET /api/admin/queue` and `POST /api/admin/queue/:jobId/retry`).
   - **Exponential backoff + jitter**: `computeRetryDelayMs` applies bounded jittered exponential backoff between retries.

### When to Migrate to Redis / BullMQ
Revisit Redis / BullMQ only if sustained scheduling load exceeds ~500–1,000 dependency scans per second continuously, sub-second job dispatch latency at >20k active schedules is required, or `ScanJob` polling CPU exceeds 15% of primary MongoDB headroom. Because queuing is abstracted inside `apps/api/src/services/queue.ts`, migrating `claimNextScanJob` / `enqueueScanJob` to BullMQ later requires zero route or UI changes.

---

## 3. Worker Process Separation & Scheduling

- **Dedicated Worker Entrypoint**: `apps/api/dist/worker.js` (`npm run start:worker`) runs standalone worker polling, stale lease recovery, scheduled cron enqueueing (cursor-batched via `enqueueDueScheduledScans`), `AlertOutbox` delivery, operational retention pruning (`pruneExpiredOperationalData`), and stale pending payment reconciliation (`reconcilePendingTransactions`).
- **API Process Isolation**: In multi-container production (`docker-compose.yml`), `ENABLE_EMBEDDED_WORKER=false` disables worker loops inside the API container while allowing horizontal scaling via `docker compose up -d --scale worker=N`.
- **Graceful Shutdown**: Both API and worker handle `SIGTERM`/`SIGINT`, draining active HTTP connections / claimed scan tasks before disconnecting MongoDB cleanly.

---

## 4. Database Consistency, Transactions & Indexing

- **Atomic Snapshot / Event Writes (`withMongoTransaction`)**:
  `ingestToolsSnapshot` executes `Snapshot` creation, `ChangeEvent` insertion, `AlertOutbox` persistence, and `Dependency` state updates inside a MongoDB multi-document session when running against a replica set / Atlas. On standalone MongoDB instances that reject transactions, `withMongoTransaction` falls back cleanly and performs explicit compensating cleanup (`Snapshot.deleteOne`) so orphan snapshots are not left without corresponding change events.
- **Targeted Indexes (`apps/api/src/scripts/ensureIndexes.ts`)**:
  Production builds set `MONGO_AUTO_INDEX=false` to avoid unexpected startup index builds; release pipelines run `npm run db:indexes` explicitly. Partial unique indexes, TTL retention cleanup (`Snapshot`, `AlertLog`, `WebhookEvent`, `ScanJob`), and tenant/project composite indexes align with API and worker query predicates.

---

## 5. Security Hardening Summary

- **Auth & Session Safety**: All `jwt.sign` / `jwt.verify` calls pin `algorithms: ['HS256']` (rejecting `alg:none` and asymmetric confusion); `POST /api/auth/refresh` rotates interactive cookies against fresh DB user status; per-email cooldown limits OTP/reset bursts; `AdminAuditLog` records administrative plan upgrades.
- **SSRF & Transport Hardening (`@unbrekt/core`)**:
  - Blocks private, loopback, link-local, metadata, and IPv4-mapped IPv6 (`::ffff:127.0.0.1`) targets, plus redirect target revalidation.
  - Enforces HTTPS for non-local production MCP endpoints unless explicitly overridden (`ALLOW_INSECURE_HTTP_DEPS=true`).
  - All external GitHub / OAuth / notification `fetch()` calls and SMTP transports apply explicit timeouts.
- **Untrusted MCP Canary Protection**:
  `readOnlyHint` and `destructiveHint` metadata are treated as untrusted supplier claims; automated canary probes refuse mutating/destructive names and poisoned tools before contacting endpoints.
- **Notification & Proxy Hardening**:
  Slack webhook text passes through `sanitizeSlackText`; `/metrics` is restricted to loopback in Nginx (`nginx/unbrekt.prod.conf`) and protected by `METRICS_SECRET` or superadmin session in Express; `/api/admin/system-config` strictly validates payloads via Zod (`updateSystemConfigSchema`).

---

## 6. Contract Engine, Rule Versioning & Baseline Trust Model

- **Canonical Normalization & Extended JSON Schema Coverage (`packages/core/src/diff.ts`)**:
  Deterministic schema hashing covers `properties`, `items`, `$defs`, `definitions`, `patternProperties`, `propertyNames`, `prefixItems`, `dependentSchemas`, `allOf`, `anyOf`, `oneOf`, `not`, plus orphan `required` constraints inside conditional subschemas and `permission_changed` annotation escalations. Unsupported JSON Schema constructs emit `unsupported_schema_construct` findings instead of being silently ignored.
- **Rule Version Re-Evaluation**:
  `SECURITY_RULE_VERSION` (`2.2.0`) is stored with snapshots; even when tool hashes match unchanged contracts, rule upgrades trigger security re-analysis on subsequent scans.
- **Explicit Baseline Governance**:
  - Cloud API (`apps/api`): First-seen snapshots start as `unreviewed` / `pending_approval` rather than blindly trusted forever; operators inspect integrity, explicitly approve (`POST .../baseline/approve`), or roll back (`POST .../baseline/rollback`) verified HMAC-SHA256 signed snapshots (`signBaselineRecord` / `verifyBaselineRecordSignature`).
  - Runtime SDK (`@unbrekt/sdk`): Supports durable filesystem or custom `BaselineStore` persistence across restarts, HMAC signature verification (`baselineSigningSecret`), and strict `requireApprovedBaseline` enforcement (`approveBaseline`, `getBaselineStatus`, `UnbrektBaselineError`).

---

## 7. Billing Webhook Idempotency & Reconciliation

- `claimWebhookEvent` persists a unique `(provider, eventId)` lock in `WebhookEvent` before Razorpay / Stripe handlers mutate state, returning `{ received: true, duplicate: true }` with HTTP `200` on replays (and releasing the claim via `releaseWebhookEventClaim` on transient internal errors so genuine gateway retries still succeed).
- `reconcilePendingTransactions` (callable on a schedule and via `POST /api/admin/billing/reconcile`) cross-checks stale pending orders directly against Razorpay / Stripe provider APIs without trusting frontend callbacks.
