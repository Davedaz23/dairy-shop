# Deployment (free tiers)

Limits checked December 2026. Re-check before deploying; they change.

| Service | Free limits that matter |
|---|---|
| [Render web service](https://render.com/docs/free) | 750 instance hours a month; sleeps after 15 idle minutes, about 1 minute to wake; temporary disk; may restart any time; bandwidth and build minutes are capped; SMTP ports blocked |
| [Neon](https://neon.com/faqs/free-plan-limits-and-quotas) | 1 GB storage and 100 compute-hours per project; scales to zero after 5 minutes; no card. Check network transfer and restore window in your console. Do not treat restore history as a backup. |
| [Cloudflare Pages](https://developers.cloudflare.com/pages/platform/limits/) | 500 builds a month; 20,000 files; static requests unlimited. The `/api` proxy uses the Workers free quota (100,000 requests a day). |

Do not use Render's free PostgreSQL: it expires after 30 days. None of the steps below should need a card; stop if a screen asks for one.

## 1. GitHub
Create a repository and push this folder. Check that no `.env` file is included.

## 2. Telegram bot
In Telegram, message @BotFather, send `/newbot`, and keep the token secret.

## 3. Neon
Create a project in a region near your Render region (for Ethiopia, Frankfurt is a sensible choice). Copy two connection strings: **pooled** (host contains `-pooler`) and **direct**. Both should end in `?sslmode=require`.

## 4. Render
New → Web Service → your repository.
- Root directory: `backend`
- Build: `npm ci --include=dev && npm run build && npm run db:deploy && npm run db:seed`
- Start: `npm start`
- Plan: Free. Health check path: `/api/v1/health`

Environment: `NODE_ENV=production`, `DATABASE_URL` (pooled), `DIRECT_URL` (direct), `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD`, `JWT_ACCESS_SECRET`, `PROXY_SECRET`, `FRONTEND_URL`, `ALLOWED_ORIGINS` (both your Pages address, no trailing slash). Do not set `PORT`.
Generate each secret with `openssl rand -hex 32`. `SEED_ADMIN_USERNAME` defaults to `admin`; `SEED_ADMIN_PASSWORD` must be 12–72 characters. If the password is missing, the deploy still succeeds but no owner account is created.

## 5. Cloudflare Pages
Workers & Pages → Create → Pages → connect the repository.
- Root directory: `frontend`
- Build command: `npm run build`
- Output directory: `out`
- Variables: `API_ORIGIN=https://<service>.onrender.com`, `PROXY_SECRET` (same as Render)

Static export writes a page for each route, so no SPA fallback rule is needed. If the Pages address differs from what you put in Render, update Render and redeploy.

## 6. Create data and connect the bot
The Render build runs `db:seed`, so setting `SEED_ADMIN_USERNAME` and `SEED_ADMIN_PASSWORD` in Render before the first deploy creates the owner. The seed is safe to re-run and does not reset an existing owner's password.

To seed from your computer instead, put the Neon strings, bot token, webhook secret, `FRONTEND_URL`, `API_PUBLIC_URL`, and the two `SEED_ADMIN_*` values in `backend/.env`. Then:

    npm install
    npm run db:seed
    npm run bot:setup

Remove `SEED_ADMIN_PASSWORD` from Render after the first successful deploy if you no longer want it stored there. Removing it only skips the owner upsert; roles, units, and payment methods still seed.

## 7. Check
`https://<project>.pages.dev/api/v1/health` returns ok; `/admin/` signs in; `/start` in the bot opens the shop and greets you by name.

## Backups
At least weekly, with PostgreSQL client tools matching your Neon version:

    pg_dump "<direct connection string>" -Fc -f dairy-$(date +%F).dump

Restore into an empty database with `pg_restore -d "<connection string>" dairy-<date>.dump`. Keep copies off your computer; they contain customer data.
