# Unbrekt

**Unbrekt** is a developer tool for detecting changes in MCP server and AI tool schemas. It stores a baseline of a dependency's tool definitions, checks later versions for drift, records the changes, and can notify a team so they can investigate before an integration breaks.

> **Current project status:** This repository contains an early-stage MVP/prototype. Its dashboard and core scan workflow are present, but some integrations and production features described in older architecture notes are partial, simulated, or not yet verified end to end. Do not treat it as a production-ready monitoring or billing service without further implementation and testing.

## What problem does it address?

AI agents often rely on tools exposed by MCP servers, OpenAI-style tool definitions, or APIs. If an upstream tool is renamed, removed, or changes its parameter schema, an agent that depends on it may stop working.

Unbrekt aims to make such changes visible by:

1. Registering a tool endpoint under a project.
2. Fetching its available tools and storing an initial snapshot.
3. Comparing later scans with the previous snapshot.
4. Recording detected changes and assigning a risk level.
5. Matching changed tool names against manually configured agent mappings.
6. Showing the event in the dashboard and sending configured notifications.

Unbrekt detects and reports schema changes; it does **not** monitor live agent executions or automatically repair an agent's code.

## How it works

```text
MCP / tool-schema endpoint
          |
          v
  API scan service --------> SHA-256 snapshot in MongoDB
          |                             |
          | later scan                  |
          v                             v
  shared schema diff engine <---- previous snapshot
          |
          +--> change event and risk level
          +--> affected agents (based on configured tool mappings)
          +--> dashboard, email and/or Slack notification
```

The first successful scan creates a baseline. Later scans compare the new tool list to that baseline. The backend scheduler checks dependencies every five minutes and uses each plan's configured interval to decide whether an individual dependency is due for a scan.

The shared diff engine currently checks tool additions/removals, descriptions, parameter additions/removals, required status, and top-level parameter type changes. Its risk score is based on these implemented comparisons, not a complete semantic analysis of every possible JSON Schema change.

## Main capabilities in the codebase

- **Projects and dependencies:** Create projects, register endpoints, manage dependencies, and trigger manual scans.
- **Snapshots and drift history:** Save tool definitions and hashes, create change records, and review or update their status.
- **Agent mappings:** Associate agent names with tool names to estimate which configured agents may be affected.
- **Interactive blast radius topology:** Visual node graph connecting Upstream Protocols ➔ Tool Schemas ➔ Mapped AI Agents ➔ Target Workflows with dynamic SVG Bézier curves, pan/drag canvas navigation, zoom controls (20%–140%), and embedded zero-shift telemetry.
- **Dashboard:** View project, dependency, change, alert, and impact information.
- **Notifications:** Configure email and Slack alert preferences. Email delivery uses Resend when configured; without it, some flows log messages locally.
- **CLI:** Scan supported endpoints, export a JSON snapshot, and compare two local snapshots.
- **Authentication and plans:** JWT-based sign-in, password handling, and plan-based project/dependency limits are implemented in the API.

## Repository layout

| Path | Purpose |
|---|---|
| `apps/api/` | Express and TypeScript API, MongoDB models, authentication, scheduled scans, and notifications |
| `packages/core/` | Shared tool-fetching, hashing, normalization, and schema-diff logic |
| `packages/cli/` | `unbrekt` command-line scanner and snapshot comparison tool |
| `unbrekt-frontend/` | React/Vite landing page, authentication screens, and dashboard |
| `docs/SELF_HOSTING.md` | Self-hosting notes; verify against the current deployment files before using |
| `PROJECT_ARCHITECTURE.md` | Detailed architecture/status notes; some claims are aspirational and should be checked against code |

## Technology

- TypeScript / Node.js
- Express API and Mongoose
- MongoDB
- React, Vite, and Tailwind CSS
- `@unbrekt/core` shared package and a Node.js CLI

## CLI usage

The CLI supports the following commands:

```text
unbrekt scan <url> [--type mcp|openai|api] [--token <token>] [--out <file>]
unbrekt diff <baseline.json> <current.json> [--fail-on-breaking]
unbrekt help
unbrekt version
```

`scan` fetches and displays a tool schema and can write it to a JSON file. `diff` compares two local JSON snapshots. The current CLI does not implement the `--project` option shown in some architecture-document CI examples.

## Important implementation notes

- **MCP transport:** The current shared client sends an HTTP JSON-RPC `tools/list` request. The CLI's STDIO example is not evidence of an implemented STDIO transport.
- **API/OpenAI formats:** These are normalized/fetched by the core package, but support should be validated against each real provider's schema format before relying on it.
- **Impact mapping:** Affected agents are identified from user-configured agent-to-tool mappings; the application does not discover those relationships from agent source code.
- **GitHub PR generation:** A PR route exists, but the service can return a simulated PR. Confirm that a real GitHub token, repository permissions, and a complete change/patch workflow are configured before treating it as automated remediation.
- **Billing:** Plan limits and a plan-update endpoint exist, but a payment processor and verified payment lifecycle are not implemented in the inspected code.
- **Self-hosting:** Review and reconcile deployment configuration before using Compose; ensure the `ENCRYPTION_KEY` environment variable is defined in the deployment environment.
- **Production readiness:** Validate security, tenant isolation, error handling, endpoint compatibility, persistence, alert delivery, tests, and deployment settings before exposing this to production workloads.

## Market and positioning

The product addresses a growing problem as teams connect AI agents to more external tools: upstream contract changes can break integrations. Unbrekt's clearest initial positioning is:

> **Detect breaking changes in MCP and AI tool schemas before they disrupt agent integrations.**

Potential users include AI application teams, developers maintaining MCP servers, and organizations with many tool integrations. The space is emerging and competitive: teams may also use API monitoring, contract testing, schema registries, CI checks, or broader AI observability platforms. To stand out, Unbrekt needs dependable scans, useful compatibility analysis, low false-positive rates, and a well-integrated CI workflow.

This is a product opportunity, not a guarantee of market demand or commercial success.

## Suggested next steps

1. Add automated tests for schema diff behavior and supported endpoint formats.
2. Define and test supported MCP transports and representative real-server integrations.
3. Make CLI baseline comparison usable in CI and publish a maintained GitHub Action or equivalent workflow.
4. Complete and verify real GitHub PR remediation, including a meaningful patch and permission/error handling.
5. Add production billing only with a real payment provider and webhook-backed subscription state.
6. Reconcile Dockerfiles and environment variable names, then test a clean self-hosted deployment.
7. Add operational safeguards such as structured logs, monitoring, backups, retention controls, and documented secret rotation.

## Development

The root npm workspace contains `apps/*` and `packages/*`; the frontend is a separate directory.

```bash
# From the repository root
npm install
npm run build:core
npm run build:api
npm run dev:api         # Starts backend API (port 4730)
npm run dev:frontend    # Starts frontend console (port 7509)
```

The API validates its configuration at startup. Set the required `MONGODB_URI`, `JWT_SECRET` (at least 32 characters), and `ENCRYPTION_KEY` (64 hexadecimal characters) in the API process environment or its dotenv configuration. Set `RESEND_API_KEY` to enable Resend email delivery. Use non-production credentials for local development.

The root scripts provide API/core build and dev commands. Check each package's `package.json` for the currently available scripts.
