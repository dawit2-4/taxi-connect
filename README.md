# Taxi Connect

Minibus-taxi trip planner for Addis Ababa: find nearby terminals, plan
routes across the terminal network with alternatives, see crowd-sourced
queue wait estimates with confidence levels, report queues, and get
live updates over WebSocket when other riders report.

## Stack

- **Backend** (`backend/`): Go, PostgreSQL + PostGIS, REST + WebSocket,
  JWT auth (admin-only terminal management). Yen's k-shortest-path
  routing with queue-aware re-ranking; queue aggregation uses a
  20-minute lookback with exponential decay, per-user deduplication,
  and confidence scoring — only `supported` authenticated reports
  influence ranking.
- **Mobile** (`mobile/`): React Native + Expo (TypeScript), MapLibre
  for maps, expo-secure-store for the auth token. Single-screen app;
  sheets/modals instead of a navigation library.

## Repo layout

```
backend/
  cmd/server/        entry point; runs migrations at boot
  internal/          auth, config, queue, terminals, user
  migrations/        numbered SQL migrations (tracked, idempotent)
  scripts/           seed data + route-geometry generator
  Dockerfile         production image (binary + migrations)
mobile/
  components/        sheets, cards, map
  hooks/             auth, route planning, queue estimate/socket
  services/          API clients (terminals, auth, queue)
  utils/             geo + route visualization
docs/
  development-setup.md   local dev (Windows/Android USB workflow)
  deploy.md              production runbook (Render / VPS)
docker-compose.yml   backend + PostGIS stack
.env.example         every environment variable, documented
```

## Local development

See [docs/development-setup.md](docs/development-setup.md). Short
version: PostGIS in Docker, `go run ./cmd/server` from `backend/`
(migrations run automatically), seed the data (below), then Expo dev
client on a physical Android device over USB (`adb reverse` for ports
8080 and 8081, Metro without `--localhost`, open
`http://localhost:8081` in the dev launcher).

Tests: `go test ./...` in `backend/`; `npx tsc --noEmit`,
`npx expo lint`, `npx jest` in `mobile/`.

## Data seeding (order matters)

1. Boot the backend once — migrations create the schema.
2. `backend/scripts/seed_addis_dev.sql` — 9 terminals, 34 directed
   route edges.
3. `backend/scripts/seed_route_geometry.sql` — road geometry,
   distances, and calibrated travel times for those edges
   (generated from OSRM by `backend/scripts/fetch_route_geometry.py`;
   one `CALIBRATION_FACTOR` constant to tune after real-journey
   validation).

Both seeds are idempotent and safe to re-run.

## Deploy

See [docs/deploy.md](docs/deploy.md) — Render (Docker web service +
managed Postgres) or a VPS with `docker compose up -d --build`, plus
first-admin creation, mobile release builds, backups, and rollback.
Production requires a real `JWT_SECRET`; the backend refuses to boot
without one.
