# Unbrekt Production Readiness Report

**Audit & Verification Date:** 2026-11-13
**Runtime Verified:** Node.js `v24.21.0` (Windows host; CI targets Node `20`)

---

## 1. Automated Verification Results (Observed)

| Check | Command | Outcome | Notes |
| --- | --- | --- | --- |
| Monorepo Build | `npm run build` | PASS (exit 0) | `@unbrekt/core`, `@unbrekt/sdk`, `@unbrekt/api`, `unbrekt-frontend` (`vite build` in `1.44s`) |
| TypeScript Checks | `npx --workspace=... tsc --noEmit` | PASS (exit 0) | Verified `packages/core`, `packages/sdk`, `apps/api`, `unbrekt-frontend` |
| Frontend Lint | `npm run lint` | PASS (exit 0) | `oxlint`: 0 warnings, 0 errors across 92 files (`170ms`) |
| `@unbrekt/core` Tests | `npm --workspace=packages/core test` | PASS (7/7) | Canonical schema hashing, `$defs`/`patternProperties`/`prefixItems`/`dependentSchemas`/`propertyNames`/`not`, `unsupported_schema_construct`, `permission_changed`, IPv4-mapped IPv6 SSRF, production HTTP block, spoofed canary hints |
| `@unbrekt/sdk` Tests | `npm --workspace=packages/sdk test` | PASS (4/4) | Poisoning guardrail, drift block, monitor mode telemetry, signed `BaselineStore` restart persistence & `requireApprovedBaseline` |
| `@unbrekt/cli` Tests | `npm --workspace=packages/cli test` | PASS (4/4) | CLI `--help`, `--fail-on-breaking`, `--stdio` + `--push`, JSON/SARIF/Markdown outputs |
| `@unbrekt/api` Tests | `npm --workspace=apps/api test` | PASS (41/41, 8 suites) | Billing security & refunds, production upgrade (tx rollback, rule version re-eval, baseline approve/rollback/tamper, `ScanJob` queue/retry/DLQ, `WebhookEvent` replay dedup, `/healthz`, `/readyz`, `/metrics`, `X-Request-Id`, `alg:none` rejection, `/api/auth/refresh`), security, phase 1/2, waves 1-3 (`duration_ms 7196.83`) |
| Production Dependency Audit | `npm audit --omit=dev --audit-level=high` | PASS (0 vulnerabilities) | Verified production dependencies |
| Preflight Check | `npm run preflight` | PASS (0 failures) | `15 passed, 4 warning(s), 0 failure(s)` (warnings reflect local `.env` having embedded worker enabled and optional `METRICS_SECRET` / `BASELINE_SIGNING_KEY` / `SENTRY_DSN` unset) |

**Total Automated Tests Passed:** **56 / 56** (`7 core + 4 sdk + 4 cli + 41 api`).

---

## 2. Load Benchmark Results (`npm run test:load`)

Executed via `tsx apps/api/tests/load-benchmark.ts` against live local HTTP MCP endpoints (`2ms` baseline delay, `6ms` drifted delay, `2%` simulated HTTP `503` failures, `10%` schema drift triggering full diffing):

| Scenario | Projects | Dependencies | Concurrency | Elapsed | Throughput | Succeeded / Failed / Drifted | Scan Latency (avg / p50 / p95 / max) | Queue Drain Wait (avg / max) | CPU (user / sys) | RSS (delta / total) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `100_projects_1000_deps` | 100 | 1,000 | 25 | 331.8 ms | 3,013.6 deps/s | 980 / 20 (2%) / 100 | 8.19 / 7.09 / 13.94 / 40.78 ms | 191.39 / 327.04 ms | 344 / 63 ms | +14.02 MB / 116.34 MB |
| `100_projects_5000_deps` | 100 | 5,000 | 40 | 1,071.0 ms | 4,668.7 deps/s | 4,900 / 100 (2%) / 500 | 8.54 / 7.92 / 12.74 / 20.58 ms | 539.57 / 1,064.77 ms | 1,062 / 344 ms | +27.13 MB / 143.48 MB |
| `100_projects_10000_deps` | 100 | 10,000 | 50 | 1,973.5 ms | 5,067.0 deps/s | 9,800 / 200 (2%) / 1,000 | 9.83 / 8.98 / 14.77 / 33.63 ms | 1,030.75 / 1,964.49 ms | 1,891 / 312 ms | +5.45 MB / 149.02 MB |

### Environment & Verification Limitations (Explicit Disclosure)
1. **No local `mongod` or `docker` binary on the Windows host**:
   - The 41 `@unbrekt/api` unit/integration tests verify database models, transactions (`withMongoTransaction`), durable `ScanJob` leasing, `WebhookEvent` deduplication, and Express routes using `node:test` stubs rather than a live MongoDB server.
   - `test:load` explicitly excludes MongoDB persistence latency (`benchmarkMode: in-process worker pool + live local HTTP MCP mock endpoints`). End-to-end DB throughput, replica-set ACID sessions, and Docker Compose builds (`Dockerfile.api`, `docker-compose.yml`) must be verified in a Linux/Docker staging environment before GA cutover.

---

## 3. Production Deployment & Operations Checklist

### Required Pre-Cutover Steps
1. **Configure Production Environment (`apps/api/.env` or Container Env)**:
   - Set `NODE_ENV=production`, strong `JWT_SECRET` (>= 32 chars), 64-hex `ENCRYPTION_KEY`, dedicated `BASELINE_SIGNING_KEY` (>= 32 chars), and `METRICS_SECRET` (>= 16 chars).
   - Set `ENABLE_EMBEDDED_WORKER=false` on API instances when deploying the dedicated `worker` service (`docker-compose.yml` defaults API embedded worker to `false`).
   - Set `MONGO_AUTO_INDEX=false` on production API & worker processes after initializing indexes.
2. **Initialize MongoDB Replica Set & Indexes**:
   - Use MongoDB Atlas or a replica-set MongoDB deployment so `withMongoTransaction` executes native ACID multi-document transactions on `Snapshot` + `ChangeEvent` + `AlertOutbox` + `Dependency` commits.
   - Run `npm run db:indexes` (`apps/api/dist/scripts/ensureIndexes.js`) during deployment before opening traffic.
3. **Run Strict Preflight & Deploy**:
   - Execute `NODE_ENV=production node scripts/preflight-check.mjs --env apps/api/.env --strict`.
   - Start services (`docker compose up -d --build`) and scale scanner workers independently (`docker compose up -d --scale worker=3`).
   - Verify `/healthz` returns `200`, `/readyz` reports `connected` + active worker heartbeats, and Nginx blocks external `/metrics` (`nginx/unbrekt.prod.conf`).
4. **Automate Backups & Verify Recovery**:
   - Schedule `scripts/backup-mongo.sh` via cron/systemd timer (stores compressed gzipped archives + `.sha256` checksums with configurable `BACKUP_RETENTION_DAYS`).
   - Periodically drill recovery into staging using `scripts/restore-mongo.sh` followed by `npm run db:indexes`.
