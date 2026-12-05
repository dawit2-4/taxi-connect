# Taxi Connect — MVP Completion Roadmap

**Last Updated:** 2026-12-01  
**Current Phase:** Phase 0 — Stabilize the Project (`IN PROGRESS`)

---

## Phase Status Overview

| Phase | Name | Status | Summary |
|-------|------|--------|---------|
| Phase 0 | Stabilize the Project | `IN PROGRESS` | Build, lint, typecheck, and backend/service tests pass; DB/backend runtime & physical Android device verification pending |
| Phase 1 | Complete Origin-Destination Route Planning | `IN PROGRESS` | Core flow implemented in `App.tsx`, but swap/reset, terminal-by-name search, map marker selection, alternative route lines, route-fit camera, and confidence display remain |
| Phase 2 | Complete MapLibre Integration | `IN PROGRESS` | `@maplibre/maplibre-react-native` v11.5.0 integrated and `react-native-maps` removed; needs alternative routes, marker tap sync, tile-failure/offline handling, and device validation |
| Phase 3 | Queue Reporting System | `IN PROGRESS` | Backend `POST /queue/report` exists (JWT-protected); mobile reporting UI/client and backend duplicate/rate-limit/abuse protections missing |
| Phase 4 | Waiting-Time Estimation | `IN PROGRESS` | Backend `QueueService.GetEstimate` has 10-min recency decay on wait times; needs queue-length integration, outlier/stale handling, variance-aware confidence, logging, and edge tests |
| Phase 5 | Real-Time Updates | `IN PROGRESS` | Backend `/ws/queue/updates` + `ConnectionManager` exist (with mutex-reentrancy bug on write failure); mobile WebSocket client/fallback missing |
| Phase 6 | Routing Intelligence | `IN PROGRESS` | Backend Dijkstra + single-edge removal exists; needs transfer penalties, route ranking (fastest / fewest transfers / alternative), cycle/duplicate guarantees, and unit tests |
| Phase 7 | Authentication and User Identity | `IN PROGRESS` | Backend `auth` and `user` packages exist, but routes are not mounted in `main.go` and `user/postgres.go` has SQL scan/update bugs; mobile auth UI missing |
| Phase 8 | Quality Assurance | `NOT STARTED` | Full backend/mobile/device QA, fixing outdated `App.test.tsx` assertions, and WebSocket/routing/auth tests |
| Phase 9 | Production Deployment | `NOT STARTED` | Hosting, HTTPS, env-based config, CORS, backups, and release APK/AAB |
| Phase 10 | Beta Launch and Real-World Validation | `NOT STARTED` | Addis Ababa pilot terminals, beta users, metrics, and feedback |

---

## Phase 0 — Stabilize the Project (`IN PROGRESS`)

### Completed Tasks
- Inspected Git working tree (`main`, 1 commit ahead of `origin/main`, uncommitted changes preserved).
- Inspected backend structure (`cmd/server`, `internal/auth`, `internal/config`, `internal/queue`, `internal/terminals`, `internal/user`, `migrations/001`–`005`, `tests/`).
- Inspected mobile structure (`App.tsx`, `services/terminalService.ts`, `theme.ts`, `app.json`, `android/`, test & lint configs).
- Fixed `mobile/tsconfig.json`, `mobile/services/terminalService.test.ts`, `mobile/jest.setup.js`, and `mobile/App.test.tsx` so `npx tsc --noEmit` passes with 0 errors and all 3 `App.test.tsx` tests pass without React `act(...)` warnings.
- Fixed PostgreSQL user repository SQL bugs in `backend/internal/user/postgres.go` (`GetUserByID`, `GetUserByEmail` now select `created_at` and handle nullable `accuracy_rate`; `UpdateUser` assigns `accuracy_rate = $8` and returns `ErrUserNotFound` when no rows match) with regression tests in `backend/internal/user/postgres_test.go`.
- Fixed WebSocket `ConnectionManager` deadlock in `backend/internal/queue/connection.go` (snapshot subscribers under `RLock`, release map mutex before per-subscriber synchronized `WriteJSON`, clean up failed subscribers afterward) with tests in `backend/tests/queue_connection_test.go`.
- Fixed `RegisterHandler`/`MeHandler` error checking (`errors.Is`) in `backend/internal/user/handler.go` and registered `/auth/register`, `/auth/login`, and JWT-protected `/auth/me` routes in `backend/cmd/server/main.go` (plus inactive-user check in `userRepositoryAdapter`), verified in `backend/cmd/server/main_test.go`.
- Added environment-based `ServerConfig` (`APP_ENV`/`GO_ENV`, `SERVER_PORT`/`PORT` defaulting to `8080`, `JWT_SECRET` required in production and ephemeral random fallback in development, plus `DB_PASSWORD` required in production) in `backend/internal/config/server.go` and `backend/cmd/server/main.go`, with tests in `backend/internal/config/server_test.go`.
- Updated `docs/development-setup.md` with accurate DB/server/JWT env vars, Windows & Docker PostGIS commands, and test notes.

### Remaining Tasks
- Start PostgreSQL/PostGIS (Docker Desktop is currently stopped; no local PostgreSQL listening on port `5433`).
- Start backend (`cd backend && go run ./cmd/server`) and verify `/health`, migrations `004`–`005`, and DB queries against live PostgreSQL.
- Connect physical Android device via USB, run `adb reverse tcp:8080 tcp:8080`, launch the app, and verify live API connectivity.
- Run `go test -race ./...` in an environment with `gcc` / `CGO_ENABLED=1` available (CI/Linux or Windows with MinGW).

### Blockers
- **Database / Docker not running:** `docker info` failed to connect to Docker Desktop pipe; no PostgreSQL service detected on Windows.
- **No Android device attached:** `adb devices` returned an empty list during inspection.
- **No C compiler (`gcc`) on Windows:** `CGO_ENABLED=1 go test -race ./...` failed to build (`cgo: C compiler "gcc" not found`).

### Verified Check Results (2026-12-01)
| Check | Command | Result | Notes |
|-------|---------|--------|-------|
| Backend build | `cd backend && go build ./...` | PASS | Exit code 0 |
| Backend tests | `cd backend && go test -count=1 ./...` | PASS | `cmd/server`, `internal/config`, `internal/user`, `tests` all passed (`internal/{auth,queue,terminals,terminals/repository}` have no test files yet) |
| Backend race detector | `CGO_ENABLED=1 go test -race ./...` | FAIL (ENV) | `cgo: C compiler "gcc" not found` on Windows |
| Mobile TypeScript | `cd mobile && npx tsc --noEmit` | PASS | Exit code 0, 0 errors |
| Mobile lint | `cd mobile && npx expo lint` | PASS | Exit code 0, 0 errors, 3 warnings in `App.tsx` |
| Mobile service tests | `cd mobile && npx jest services/terminalService.test.ts` | PASS | 4/4 passed |
| Mobile component tests | `cd mobile && npx jest App.test.tsx` | PASS | 3/3 passed, 0 `act(...)` warnings |
| Backend + DB startup | `go run ./cmd/server` | NOT VERIFIED | Docker Desktop / PostgreSQL not running |
| Physical Android device | `adb devices` | NOT VERIFIED | No device connected |

---

## Phase 1 — Complete Origin-Destination Route Planning (`IN PROGRESS`)

### Completed Tasks
- Nearby terminal discovery (`fetchNearbyTerminals`) with 2/5/10 km radius toggle and Addis Ababa fallback (`9.03, 38.74`).
- Origin selection from nearby terminal list (`chooseOrigin`).
- Destination place search via Nominatim (`searchPlaces`) + nearby terminal lookup (`destinationTerminals`) + destination terminal selection (`chooseDestinationTerminal`).
- Duplicate origin/destination guard in `chooseDestinationTerminal`.
- Route alternatives fetch (`fetchRouteAlternatives`) with segment breakdown, travel time, wait time, and hop count.
- Selected route GeoJSON `LineString` rendered on MapLibre map.

### Remaining Tasks
- Search terminals directly by name (backend has `GET /terminals/name/{name}` and `GET /terminals`, mobile currently only searches Nominatim places).
- Swap origin and destination action.
- Clear/reset origin and full journey selection cleanly.
- Distinct loading indicator while `fetchRouteAlternatives` is in flight (currently only checks `!routeError && routeAlternatives.length === 0`, which is indistinguishable from idle or empty).
- Display queue confidence in route cards/segments clearly.
- Render unselected route alternatives less prominently and allow tapping map routes/markers to synchronize selection.
- Zoom/fit camera bounds to the selected route.
- Fix low-contrast white text on lime-green (`#B6FF35`) active pills/buttons.
- Fix duplicate origin/destination error visibility in `App.tsx` (`chooseDestinationTerminal` sets `routeError` when `terminal.id === selectedOrigin`, but `routeError` is currently only rendered when `selectedDestinationTerminal` is already set).
- Validate all Phase 1 edge cases (valid, same origin/dest, no route, backend down, multiple alternatives, missing geometry, invalid coordinates).

---

## Phase 2 — Complete MapLibre Integration (`IN PROGRESS`)

### Completed Tasks
- Integrated `@maplibre/maplibre-react-native` (`^11.5.0`) with Expo plugin in `mobile/app.json` and `android/` native project.
- Removed `react-native-maps` from `mobile/package.json`.
- Configured OpenFreeMap Liberty style (`https://tiles.openfreemap.org/styles/liberty`) with `attribution` and `logo` enabled on `MapView`.
- Rendered user location marker, terminal markers, destination pin, and selected route GeoJSON layer.
- Handled foreground location permission denial and disabled location services with fallback coordinates.

### Remaining Tasks
- Add interactive `onPress` handling on terminal `Marker`s and route layers.
- Render unselected route alternatives in addition to the selected route.
- Support camera fit-to-route bounds on route selection.
- Handle map tile loading failures and network-unavailable states gracefully.
- Verify OpenFreeMap licensing/attribution visibility and production usage limits.
- Validate MapLibre rendering and interaction on physical Android device.

---

## Phase 3 — Queue Reporting System (`IN PROGRESS`)

### Completed Tasks
- Backend `POST /queue/report` endpoint (`QueueHandler.StoreReportHandler`) with `JWTMiddleware`.
- Backend `QueueService.StoreReport` validation (terminal existence, distinct terminals, non-negative wait time/queue length, at least one metric required).
- Unit tests in `backend/tests/queue_service_test.go` and `backend/tests/queue_handler_test.go`.

### Remaining Tasks
- Inspect and align required report fields (taxi availability, queue movement/speed if supported, optional comment, timestamp).
- Add backend duplicate submission checks, rate limiting, and abuse prevention.
- Add mobile API client and fast 10–15 second reporting UI.
- Display terminal queue summary (estimated queue, wait time, report count, last updated, confidence) in mobile UI.
- Decide/verify authentication requirement for reporting once Phase 7 auth endpoints are wired.

---

## Phase 4 — Waiting-Time Estimation (`IN PROGRESS`)

### Completed Tasks
- `QueueService.GetEstimate` implemented with 10-minute lookback, exponential decay (`tau = 5.0` min) over `ReportedWaitMinutes`, and 5-tier confidence (`0.2`–`0.9`).

### Remaining Tasks
- Incorporate `ReportedQueueLength` meaningfully (currently ignored in wait-time estimation).
- Handle stale reports, outliers, and variance/agreement between reports in confidence scoring.
- Add sensible prediction bounds and structured calculation logging.
- Expand unit tests for edge cases (stale reports, outliers, conflicting reports, boundaries).

---

## Phase 5 — Real-Time Updates (`IN PROGRESS`)

### Completed Tasks
- Backend `GET /ws/queue/updates` endpoint (`QueueWebSocketHandler`), `ConnectionManager`, and `SimpleQueueNotifier`.
- Fixed mutex deadlock in `backend/internal/queue/connection.go` (`BroadcastToRoute` snapshots subscribers under `RLock` and performs network writes and failed-subscriber cleanup safely outside the map lock).
- Added failed-write cleanup and concurrency tests in `backend/tests/queue_connection_test.go`.

### Remaining Tasks
- Improve WebSocket read loop, ping/pong health checks, and error handling in `QueueHandler.QueueWebSocketHandler`.
- Implement real tests in `backend/tests/queue_websocket_test.go`.
- Implement mobile WebSocket client (subscriptions, reconnection with exponential backoff, duplicate event handling, background/foreground lifecycle, cleanup, and polling fallback).

---

## Phase 6 — Routing Intelligence (`IN PROGRESS`)

### Completed Tasks
- Backend `GET /routes/alternatives` (`FindAlternativeRoutes`) using Dijkstra + single-edge removal over `route_edges`, enriched with `queueService.GetEstimate`.

### Remaining Tasks
- Review graph correctness, cycles, disconnected terminals, and duplicate alternatives in `FindAlternativeRoutes`.
- Include waiting-time and transfer penalties in routing/ranking (currently Dijkstra optimizes travel time only, then re-sorts candidates by `total_time_minutes`).
- Support MVP route options clearly: fastest route, fewest transfers, alternative route.
- Add comprehensive routing unit tests in `backend/internal/terminals/` or `backend/tests/`.

---

## Phase 7 — Authentication and User Identity (`IN PROGRESS`)

### Completed Tasks
- `backend/internal/auth/` (`JWTMiddleware`, `HashPassword`, `CheckPassword`).
- `backend/internal/user/` (`RegisterHandler`, `LoginHandler`, `MeHandler`, `UserService`, `postgresUserRepository`).
- `backend/migrations/004_create_users.sql`.
- Fixed SQL column/placeholder bugs in `backend/internal/user/postgres.go` (`GetUserByID`, `GetUserByEmail`, `UpdateUser`) and error-unwrapping bugs in `backend/internal/user/handler.go`.
- Registered `/auth/register`, `/auth/login`, and JWT-protected `/auth/me` in `backend/cmd/server/main.go` and replaced hardcoded JWT secret with env-based `LoadServerConfig()`.
- Added regression tests in `backend/internal/user/postgres_test.go`, `backend/internal/config/server_test.go`, and `backend/cmd/server/main_test.go`.

### Remaining Tasks
- Implement token renewal/refresh, rate limiting, and optional report history.
- Implement mobile auth screens/session storage while keeping terminal browsing, route exploration, and queue viewing accessible without an account.

---

## Phase 8 — Quality Assurance (`NOT STARTED`)

### Tasks
- Add backend unit/integration tests for `terminals`, `routing`, `auth`, `user`, `queue` WebSockets, and database layer.
- Update `mobile/App.test.tsx` to match current UI and clean up React `act(...)` warnings; expand mobile test coverage.
- Run end-to-end physical Android device QA (offline, slow network, backend down, permissions, lifecycle) and document bug report.

---

## Phase 9 — Production Deployment (`NOT STARTED`)

### Tasks
- Evaluate free-tier hosting options for Go backend and PostgreSQL/PostGIS and get user approval before provisioning.
- Configure production environment variables (`EXPO_PUBLIC_API_BASE_URL`, `JWT_SECRET`, `DB_*`, `PORT`), HTTPS, CORS, health checks, backups, and logging.
- Build and verify release Android APK/AAB.

---

## Phase 10 — Beta Launch and Real-World Validation (`NOT STARTED`)

### Tasks
- Select initial connected Addis Ababa terminals and verify coordinates/edges.
- Recruit beta users, set up feedback channel, monitor health/errors/metrics, and prioritize post-MVP improvements.

---

## Important Decisions & Notes
- **Migrations 001–003:** Intentionally commented out in `backend/cmd/server/main.go`; do not uncomment or run without inspecting target DB state.
- **Uncommitted workspace files:** Existing uncommitted edits in `backend/tests/`, `mobile/`, and `docs/` have been preserved without discarding or committing.
- **Backend empty packages:** `backend/internal/{gebeta,http/response,maps,observability,redis,routing}` currently contain no Go files; routing logic currently lives in `backend/internal/terminals/service.go`.
