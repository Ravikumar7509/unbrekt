# Unbrekt Enterprise: Self-Hosting & Production Deployment Guide

Unbrekt can be deployed on-premise, via Docker Compose, or on any cloud VPS (Ubuntu/Debian) behind Nginx/Cloudflare.

## Production Domains & Ports

- **Frontend Domain:** `https://unbrekt.com` (runs internally on port `7509`)
- **Backend API Domain:** `https://api.unbrekt.com` (runs internally on port `4730`)

---

## 1. Quickstart with Docker Compose

1. Obtain your application source bundle or clone your internal enterprise mirror:
```bash
git clone <your-internal-git-remote-url> unbrekt
cd unbrekt
```

2. Set root `.env` variables for Docker Compose (`MONGODB_URI`, `JWT_SECRET`, `ENCRYPTION_KEY`, OAuth, SMTP) matching `apps/api/.env`.

3. Build and launch all services (`mongodb`, `api:4730`, `web:7509`):
```bash
docker compose up -d --build
```

4. Configure reverse proxy (`nginx/unbrekt.prod.conf`) and issue TLS certificates with Certbot:
```bash
sudo cp nginx/unbrekt.prod.conf /etc/nginx/sites-available/unbrekt.conf
sudo ln -s /etc/nginx/sites-available/unbrekt.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d unbrekt.com -d www.unbrekt.com -d api.unbrekt.com
```

---

## 2. Direct VPS / Node.js Deployment

1. Build all packages:
```bash
npm install
npm run build
```

2. Configure backend `apps/api/.env` and frontend `unbrekt-frontend/.env`:
   - `apps/api/.env`: `NODE_ENV=production`, `PORT=4730`, `APP_URL=https://unbrekt.com`, `API_URL=https://api.unbrekt.com`
   - `unbrekt-frontend/.env`: `PORT=7509`, `VITE_APP_URL=https://unbrekt.com`, `VITE_API_URL=https://api.unbrekt.com`

3. Start Backend API (`4730`) with PM2 or systemd:
```bash
NODE_ENV=production npm run start:api
```

4. Serve Frontend (`unbrekt-frontend/dist`) on port `7509` (via Nginx / `serve`) and point `nginx/unbrekt.prod.conf` to `127.0.0.1:7509` and `127.0.0.1:4730`.

---

## 3. External DNS & OAuth Checklist

- **DNS Records:**
  - `A` `@` (`unbrekt.com`) → Server IP
  - `A` / `CNAME` `www` (`www.unbrekt.com`) → `unbrekt.com`
  - `A` `api` (`api.unbrekt.com`) → Server IP
- **Google OAuth Console:**
  - Authorized JavaScript origins: `https://unbrekt.com`, `https://www.unbrekt.com`
  - Authorized redirect URIs: `https://api.unbrekt.com/api/auth/google/callback`
- **GitHub OAuth App (Sign-In Only):**
  - Homepage URL: `https://unbrekt.com`
  - Authorization callback URL: `https://api.unbrekt.com/api/auth/github/callback`
  - Keep login OAuth permissions strictly read-only (`read:user`, `user:email`). For optional repository agent auto-discovery and multi-file remediation PRs, workspace owners can supply a per-project fine-grained Personal Access Token (PAT) inside **Project Settings → Integrations** (AES-256-GCM encrypted in MongoDB) or configure a server-level fallback `GITHUB_TOKEN`.

---

## 4. Payment Gateways & Recurring Billing Webhooks (`v2.1.0`)

Unbrekt supports One-Time Period Passes and Opt-In Auto-Renewing Subscriptions via Stripe and Razorpay (configured via `apps/api/.env` or encrypted live inside **Admin Console → Live Controls**):

- **Stripe Webhook Endpoint:** `https://api.unbrekt.com/api/billing/webhook/stripe`
  - Verify `STRIPE_WEBHOOK_SECRET` (`whsec_...`) and enable events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.deleted`, `charge.refunded`.
- **Razorpay Webhook Endpoint:** `https://api.unbrekt.com/api/billing/webhook/razorpay`
  - Verify `RAZORPAY_WEBHOOK_SECRET` and enable events: `subscription.authenticated`, `subscription.activated`, `subscription.charged`, `subscription.halted`, `subscription.cancelled`, `payment.captured`, `order.paid`, `refund.processed`.
- **Reverse Proxy Requirement:** Ensure Nginx/Cloudflare forwards raw HTTP request bodies intact to `/api/billing/webhook/*` without body modification, as `express.raw()` verifies cryptographic HMAC signatures directly on raw bytes.

---

## 5. CI/CD Snapshot Push (`@unbrekt/cli`)

To monitor local `stdio` MCP servers or run schema gates from GitHub Actions/CI against a self-hosted API:

1. Generate a scoped API key (`ubk_...`) under **Dashboard → Settings → Scoped CLI & CI/CD API Keys**.
2. Export `UNBREKT_API_KEY` and `UNBREKT_API_URL=https://api.unbrekt.com` in your CI secret store.
3. Run:
   ```bash
   npx @unbrekt/cli scan --stdio "node ./dist/mcp-server.js" --push --project my-agents --dep core-mcp --fail-on-breaking
   ```
   Cloud schedulers skip `stdio://` dependencies automatically so commands only ever execute inside your local workstation or CI runner.
