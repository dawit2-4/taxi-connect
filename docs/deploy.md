# Deploying Taxi Connect

Production runbook for the backend (Go + PostgreSQL/PostGIS) and the
mobile release build. Two backend options: **Render** (fastest) or a
**VPS with docker-compose** (full control). Either way the order is:

1. Database up → 2. Backend first boot (runs migrations) →
3. Seed terminals/edges → 4. Seed route geometry → 5. Create admin →
6. Point the mobile build at the API.

Environment variables are documented in [`.env.example`](../.env.example).
In production the backend **refuses to boot** without a real
`JWT_SECRET` (`openssl rand -hex 32`) — that is intentional.

## Option A: Render

1. **Database**: create a Render PostgreSQL instance. PostGIS is
   available on Render Postgres; the first backend boot enables the
   extensions via migration 001. Note: free-tier Render databases
   **expire** (currently 30 days) — use a paid instance for anything
   you want to keep, and take backups (below) regardless.
2. **Web service**: New → Web Service → connect this repo →
   Runtime **Docker**, Dockerfile path `backend/Dockerfile`,
   Docker build context `backend`. Health check path: `/health`.
3. **Environment variables** on the web service (from the database's
   connection info):
   - `APP_ENV=production`
   - `JWT_SECRET=<openssl rand -hex 32>`
   - `DB_HOST`, `DB_PORT` (5432), `DB_USER`, `DB_PASSWORD`, `DB_NAME`
     from the Render database page (use the *internal* hostname).
   - `DB_SSLMODE=require`
   - Do not set `PORT` — Render injects it and the backend reads it.
4. Deploy. First boot runs all migrations (tracked in
   `schema_migrations`, safe on every restart). Confirm:
   `curl https://<your-service>.onrender.com/health`
5. Seed (from your machine, using the database's *external*
   connection string from the Render dashboard):
   ```bash
   psql "<external-connection-string>" -f backend/scripts/seed_addis_dev.sql
   psql "<external-connection-string>" -f backend/scripts/seed_route_geometry.sql
   ```
   Both seeds are idempotent. Expect 34 `UPDATE 1` lines from the
   geometry seed. (On Windows PowerShell, `psql` needs to be on PATH;
   otherwise run the same files from any machine that has it.)

## Option B: VPS with docker-compose

On a small Linux VPS with Docker + Compose installed:

```bash
git clone https://github.com/dawit2-4/taxi-connect.git
cd taxi-connect
cp .env.example .env
# Edit .env: set JWT_SECRET (openssl rand -hex 32) and a real DB_PASSWORD.
docker compose up -d --build
curl http://localhost:8080/health
```

Seed the data (order matters — migrations already ran on first boot):

```bash
docker compose exec -T db psql -U postgres -d taxi_connect \
  < backend/scripts/seed_addis_dev.sql
docker compose exec -T db psql -U postgres -d taxi_connect \
  < backend/scripts/seed_route_geometry.sql
```

**HTTPS/WSS**: put a reverse proxy in front; the app and the queue
WebSocket need TLS in production. With Caddy this is one line in the
`Caddyfile` (automatic certificates, WebSocket upgrade included):

```
<your-api-domain> {
    reverse_proxy localhost:8080
}
```

**Firewall**: allow only 22 (SSH), 80, 443 inbound. The compose file
publishes the backend on 8080 and does not publish the database port;
once Caddy is in front, block direct 8080 access from the internet.

## Create the first admin

Registration always creates a regular user. Promote yourself manually:

1. Register in the app (or `POST /auth/register`) with your email.
2. Run against the production database:
   ```sql
   UPDATE users SET role = 'admin' WHERE email = '<your-email>';
   ```
3. Log in again; `GET /auth/me` should return `"role": "admin"`.
   Admin rights are checked against the database on every request, so
   promotion/demotion takes effect immediately.

## Mobile release build

The API URL is baked in at build time via `EXPO_PUBLIC_API_BASE_URL`
(default `http://localhost:8080` for USB dev). For a release build set
it to the production HTTPS URL, e.g.
`EXPO_PUBLIC_API_BASE_URL=https://<your-api-domain>`.

With EAS (from `mobile/`). First time only, create `eas.json`:

```bash
npm install -g eas-cli
eas login
eas build:configure
```

Keep the generated file; make sure it has a `preview` profile with
`"distribution": "internal"` and `"android": {"buildType": "apk"}`
for direct-install beta APKs, and a `production` profile for store
builds. Then:

```bash
# Beta APK you can send to testers directly:
EXPO_PUBLIC_API_BASE_URL=https://<your-api-domain> \
  eas build -p android --profile preview

# Store build (AAB):
EXPO_PUBLIC_API_BASE_URL=https://<your-api-domain> \
  eas build -p android --profile production
```

(On Windows PowerShell set the variable first:
`$env:EXPO_PUBLIC_API_BASE_URL="https://<your-api-domain>"`.)

Notes:
- The Android package is `com.dawitbirhanu.taxiconnect`. Changing the
  package id means a **fresh install** — it will not upgrade the old
  `com.anonymous.mobile` dev build in place, and stored logins do not
  carry over.
- Location permission is requested for nearby terminals; a Play Store
  listing needs a privacy policy covering location + account email.

## Backups

```bash
# VPS/compose:
docker compose exec -T db pg_dump -U postgres taxi_connect \
  > backup-$(date +%F).sql
# Managed DB: use the provider's backup feature, or pg_dump with the
# external connection string as in the seeding step.
```

Schedule it (cron/systemd timer) and copy backups off the server.
Restore: `psql ... < backup-YYYY-MM-DD.sql` into an empty database,
then boot the backend (migrations are tracked, so it will not
re-apply what the dump already contains).

## Rollback

- **Render**: redeploy the previous deploy from the dashboard
  (Deploys → previous → Redeploy), or roll back the git commit.
- **VPS**: `git checkout <previous-commit> && docker compose up -d --build`.
- Migrations are forward-only; the schema changes so far are additive
  (new tables/columns), so an older binary runs fine against a newer
  schema. Take a backup before deploying schema changes anyway.
