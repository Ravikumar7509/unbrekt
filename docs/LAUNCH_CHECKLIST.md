# Unbrekt Launch Checklist (Priority 3 — Live Server Setup)

Code ke andar sab kuch ready hai. Jab aap apna project live domain (`unbrekt.com`) par launch karne jao, bas yeh simple steps follow karo — ek bhi cheez guess nahi karni padegi!

---

## Step 1: Apne Computer Par Preflight Check Chalao
Sabse pehle verify karo ki sab packages build hue hain aur tests green hain:

```bash
npm run build
npm test
npm run preflight
```

---

## Step 2: Server / Cloud & Domain DNS Connect Karo
1. Ek Ubuntu Linux VPS lo (Hetzner / DigitalOcean / AWS / Contabo, minimum 2 vCPU, 2-4 GB RAM) jisme Docker + Docker Compose install ho.
2. Apne domain DNS (Cloudflare mein recommended) mein ye A records banao:
   - `unbrekt.com` → Server IP
   - `www.unbrekt.com` → Server IP
   - `api.unbrekt.com` → Server IP

---

## Step 3: Strong Production Secrets Generate Karo
Server par `apps/api/.env` (ya root `.env` Docker Compose ke liye) banate waqt strong random keys generate karo:

```bash
# 1) JWT_SECRET (64+ characters)
openssl rand -base64 48

# 2) ENCRYPTION_KEY (exact 64 hex chars — zaroori hai!)
openssl rand -hex 32

# 3) MONGO_INITDB_ROOT_PASSWORD & ADMIN_UPGRADE_SECRET
openssl rand -hex 24
```

Zaroori `.env` variables check karo:
- `NODE_ENV=production`
- `APP_URL=https://unbrekt.com`
- `API_URL=https://api.unbrekt.com`
- `SUPERADMIN_EMAILS=aapka_email@domain.com`
- `MONGODB_URI=mongodb://unbrekt_admin:<PASSWORD>@mongodb:27017/unbrekt?authSource=admin` (ya apna MongoDB Atlas SRV link)

Dubara verify karne ke liye chalao:
```bash
node scripts/preflight-check.mjs --env .env
```

---

## Step 4: Docker Compose Start Karo + Nginx SSL Lagao
1. Code server par clone/pull karo, phir run karo:
   ```bash
   docker compose up -d --build
   ```
   > Note: MongoDB, API (`127.0.0.1:4730`), aur Web (`127.0.0.1:7509`) ab sirf localhost par bind hain — bahar se seedhe port access nahi ho sakte!
2. Nginx config copy karo aur HTTPS certificate lagao:
   ```bash
   sudo cp nginx/unbrekt.prod.conf /etc/nginx/sites-available/unbrekt.conf
   sudo ln -s /etc/nginx/sites-available/unbrekt.conf /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   sudo certbot --nginx -d unbrekt.com -d www.unbrekt.com -d api.unbrekt.com
   ```
3. Cloudflare dashboard mein **SSL/TLS → Full (Strict)** select karo + Turnstile widget (`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`) set karo.

---

## Step 5: Email, Login (OAuth), Payments & Telemetry Connect Karo
1. **Email (OTP & Alerts):** Resend (`RESEND_API_KEY`) ya Gmail App Password (`SMTP_USER`, `SMTP_PASS`) daalo. `/admin → Live Controls` se Test Email bhej kar check kar lo.
2. **Google & GitHub Login:**
   - Google Console Redirect URI: `https://api.unbrekt.com/api/auth/google/callback`
   - GitHub OAuth App Callback URL: `https://api.unbrekt.com/api/auth/github/callback`
3. **Optional GitHub App (1-Click PRs):**
   - GitHub App create karte waqt Setup URL: `https://unbrekt.com/app/projects`
   - Webhook URL: `https://api.unbrekt.com/api/projects/github-webhook`
   - `.env` mein `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_WEBHOOK_SECRET` add karo.
4. **Upstream MCP OAuth 2.1 + PKCE Callback:**
   - Jo remote MCP servers OAuth 2.1 login maangte hain, wahan redirect URI register karo: `https://api.unbrekt.com/api/mcp-oauth/callback`
5. **Payments (Stripe / Razorpay):**
   - Stripe Webhook URL: `https://api.unbrekt.com/api/billing/webhook/stripe`
   - Razorpay Webhook URL: `https://api.unbrekt.com/api/billing/webhook/razorpay`
   - `.env` mein keys + webhook secrets daal kar `PAYMENTS_ENABLED=true` karo.
5. **Sentry Error Alerts:** Apne Sentry project ka `SENTRY_DSN` `.env` mein daalo — saare 5xx backend errors turant Sentry par dikhenge.

---

## Step 6: Public NPM Packages Publish Karo (Free CLI + SDK Funnel)
Jab aap `npx @unbrekt/cli` aur `@unbrekt/sdk` ko npm par public karna chaho:

```bash
npm login
npm --workspace=packages/core publish --access public
npm --workspace=packages/sdk publish --access public
npm --workspace=packages/cli publish --access public
```

Uske baad duniya ka koi bhi developer seedhe terminal mein chala sakta hai:
```bash
npx @unbrekt/cli scan https://your-mcp-server.com/sse --fail-on-breaking
```
