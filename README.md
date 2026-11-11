# Unbrekt (v2.1.0)

**Unbrekt** is an MCP Contract Drift & Tool-Poisoning Sentinel for AI engineering teams. It snapshots tool contracts exposed by remote MCP servers, local CLI `stdio` processes, OpenAI Function/Structured Output schemas, and OpenAPI/REST manifests, detects recursive breaking mutations and suspected tool-poisoning attacks, discovers Agent-to-Tool blast radius from repositories, validates opt-in read-only canary probes, and dispatches alerts with atomic multi-file GitHub remediation PRs.

> **Current Stage (V2.1 — Automation & CI/CD Growth):** Full remote HTTP/SSE + local CLI `stdio` (`shell: false`) inspection, scoped `ubk_` CLI `--push` cloud sync, opt-in GitHub repository agent auto-discovery, atomic multi-file Git Data API PRs (`.mcp.json`, `.d.ts`, `security-quarantine.json`, `@unbrekt-sync`, `.patch`), opt-in security-gated read-only `tools/call` canary probes, and automated Stripe/Razorpay recurring subscription webhooks + self-serve cancellation are implemented and verified.

---

## What problem does it solve?

AI agents rely heavily on remote or local MCP tool definitions (`tools/list`), OpenAI structured schemas, and API specs. Even small upstream changes—like promoting a nested required parameter, removing an enum value, toggling `strict: true`, breaking a live `outputSchema` contract, or mutating a tool description with hidden prompt-injection instructions (**tool poisoning / rug pull**)—can silently break production agents or compromise tool execution.

Unbrekt addresses this workflow in six deterministic steps:

1. **Connect or Push** a remote HTTP/HTTPS MCP server (`mcp`), OpenAI inline JSON or URL (`openai`), OpenAPI spec (`api`), or inspect a local `stdio` MCP process via `@unbrekt/cli --stdio "..." --push --api-key ubk_...` (cloud servers never spawn local commands).
2. **Fetch & inspect** tool schemas over JSON-RPC, Streamable HTTP SSE (`text/event-stream`), automatic `initialize` + `Mcp-Session-Id` handshake, Legacy HTTP+SSE (`GET /sse`), or local CLI `stdio`, scanning Day-1 metadata for poisoning risks.
3. **Store** an immutable SHA-256 baseline snapshot in MongoDB (contract metadata/schemas and optional canary pass/latency status—never source code or chat prompts unless you explicitly run opt-in repo discovery).
4. **Compare** subsequent scheduled, CLI-pushed, or manual scans recursively (nested properties, arrays `items`, `enum`, unions `anyOf`/`oneOf`/nullability, `outputSchema`, `strict`, descriptions) and optionally probe read-only `tools/call` canaries when explicitly enabled.
5. **Pinpoint** affected agents manually configured in your workspace or imported via opt-in **Discover from GitHub**, emitting categorized events (`schema`, `security`, or `mixed`).
6. **Notify & remediate** via email (Resend / Gmail SMTP fallback), Slack Block Kit webhooks, and atomic multi-file GitHub PRs (`.unbrekt/contracts/<dep>.mcp.json`, `<dep>.d.ts`, `security-quarantine.json`, synced `@unbrekt-sync` blocks, and `.unbrekt/patches/*.patch`).

---

## Architecture Overview

```text
MCP (HTTP/SSE) | OpenAI | OpenAPI           Local CLI (--stdio / CI/CD)
        |                                            |
        v (SSRF DNS-pinned, 20s, 2MB cap)            v (shell: false, POST /api/cli/push)
        +--------------------+-----------------------+
                             v
                     @unbrekt/core v2.1.0
        +--------------------+--------------------+
        |                    |                    |
        v                    v                    v
Recursive Schema Diff  Deterministic Security   Opt-In Read-Only Canary
(nested, items, enums, (Unicode, <IMPORTANT>,   (static poison gate ->
 unions, outputSchema)  exfil, cross-tool)       tools/call -> outputSchema)
        |                    |                    |
        +--------------------+--------------------+
                             v
                MongoDB Snapshot & ChangeEvent
        +--------------------+--------------------+
        |                    |                    |
        v                    v                    v
Dashboard Console    Email / Slack Alerts   Atomic Multi-File GitHub PR
(Risk & Canary)      (alwaysAlertOnSecurity) (.mcp.json, .d.ts, quarantine)
```

---

## Repository Layout

| Path | Purpose |
|---|---|
| `packages/core/` | Shared SSRF-pinned fetchers (`JSON`, `Streamable SSE`, `initialize` + `Mcp-Session-Id`, Legacy `GET /sse`), local `stdio` JSON-RPC client (`stdio.ts`), guarded read-only `tools/call` canary runner (`canary.ts`), recursive schema diff engine, and deterministic MCP tool-poisoning scanner (`v2.1.0`) |
| `packages/cli/` | `@unbrekt/cli` developer scanner & CI gate (`scan`, `snapshot`, `diff`, `--stdio`, `--push`, `--api-key`, `--project`, `--dep`, `--api-url`, `--fail-on-breaking`) |
| `apps/api/` | Express + TypeScript backend API, Mongoose models, auth/2FA/OAuth, scoped `ubk_` CLI API keys, scheduler, alerts, GitHub repo agent discovery, atomic multi-file PRs, Stripe/Razorpay checkout + recurring webhooks + self-serve cancellation, and Admin console API |
| `unbrekt-frontend/` | React 19 + Vite landing site, documentation (`/docs`), dashboard (`/app`), Settings API Keys & Subscription controls, and Admin UI (`/admin`) |
| `docs/SELF_HOSTING.md` | Self-hosting, reverse-proxy, webhook, and CI/CD deployment checklist |

---

## CLI Usage (`@unbrekt/cli` v2.1.0)

```text
unbrekt scan <url> [--stdio "<cmd>"] [--type mcp|openai|api] [--token <token>] [--out <file>] [--push] [--api-key <ubk_...>] [--project <nameOrId>] [--dep <name>] [--api-url <url>] [--fail-on-breaking]
unbrekt snapshot <url> [--stdio "<cmd>"] [--type mcp|openai|api] [--token <token>] [--out <file>]
unbrekt diff <baseline.json> <current.json> [--fail-on-breaking]
unbrekt version
unbrekt help
```

- `scan` resolves HTTP/SSE endpoints or launches local `--stdio` MCP processes safely (`shell: false`), computes the deterministic SHA-256 contract hash, runs MCP tool-poisoning checks, optionally pushes snapshots to `POST /api/cli/push` (`--push` with `--api-key` or `UNBREKT_API_KEY`), and writes a snapshot JSON file (`--out`). Passing `--fail-on-breaking` exits with code `1` on CRITICAL/HIGH breaking drift or security poisoning.
- `snapshot` exports normalized tool definitions to `--out` (default: `unbrekt-snapshot.json`).
- `diff` performs recursive schema comparison plus security diffing between two local snapshot files, exiting with code `1` under `--fail-on-breaking` on CRITICAL/HIGH schema breaks or tool poisoning.

---

## Security & Billing Scope (Accurate as of v2.1.0)

- **SSRF & `stdio` Separation:** Remote HTTP(S) scans resolve DNS first, reject private/loopback/metadata IP ranges in production, disable HTTP 3xx redirects, and reject cross-origin legacy SSE redirects. The SaaS backend never spawns `stdio` commands locally—`stdio://` entries are scanned strictly by `@unbrekt/cli` on developer machines or CI runners and synced via `--push`.
- **Scoped API Keys & Encrypted Secrets:** Upstream endpoint Bearer tokens, Slack webhook URLs, optional per-project GitHub PATs, and Admin runtime keys are encrypted at rest with AES-256-GCM (`ENCRYPTION_KEY`). CLI API keys (`ubk_...`) store SHA-256 hashes only and are restricted via `requireInteractiveSession` solely to `POST /api/cli/push`. GitHub Sign-In OAuth stays strictly `read:user, user:email`.
- **Opt-In Read-Only Canary Gate:** Disabled by default (`canaryEnabled: false`), restricted to remote HTTP/SSE MCP dependencies, refuses `destructiveHint: true` tools, validates `outputSchema`, and runs static `analyzeToolSecurity` BEFORE sending any outbound `tools/call` request.
- **Billing & Webhook Lifecycle:** Supports both **One-Time Period Passes** (UPI QR UTR review, Stripe, Razorpay) and **Opt-In Auto-Renewing Subscriptions** (Stripe & Razorpay) verified via HMAC-signed server-to-server webhooks (`/api/billing/webhook/stripe`, `/api/billing/webhook/razorpay`) plus self-serve `POST /api/billing/cancel-subscription`.
- **Opt-In GitHub Discovery & Multi-File PRs:** When configured with a repo slug and optional Project GitHub PAT (or `GITHUB_TOKEN`), Unbrekt can scan repo `mcp.json` / agent files on demand (`POST /api/projects/:id/discover-agents`) and open atomic Git Data API PRs writing `.unbrekt/contracts/<dep>.mcp.json`, `<dep>.d.ts`, `.unbrekt/security-quarantine.json`, synced `@unbrekt-sync` source regions, and `.unbrekt/patches/*.patch`.

---

## Development & Verification

```bash
# Install dependencies from repository root
npm install

# Build all workspaces (core, api, frontend)
npm run build

# Run automated test suites
npm --workspace=packages/core test
npm --workspace=packages/cli test
npm --workspace=apps/api test
npm --prefix unbrekt-frontend run lint

# Start local development servers
npm run dev:api       # Express API on http://localhost:4730
npm run dev:frontend  # Vite Web App on http://localhost:7509
```

Ensure `apps/api/.env` defines `MONGODB_URI`, `JWT_SECRET` (32+ chars), and `ENCRYPTION_KEY` (64 hex chars). Configure Resend API or Gmail SMTP credentials (via env or Super-Admin Runtime Config) for email delivery.
