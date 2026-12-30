# Taxi Connect — Development Setup Guide

## Prerequisites

### Required Software
| Tool | Version | Purpose |
|------|---------|---------|
| Go | 1.21+ | Backend server |
| Node.js | 20+ (LTS) | Mobile app (Expo) |
| PostgreSQL | 15+ | Database |
| PostGIS | 3.4+ | Spatial extensions for PostgreSQL |
| Android Studio | Latest | Android SDK, emulator, `adb` |
| Git | Latest | Version control |

### Android Device Setup (Physical Device)
1. **Enable Developer Options**: Settings → About phone → Tap "Build number" 7 times
2. **Enable USB Debugging**: Settings → System → Developer options → USB debugging
3. **Connect via USB**: Use a data-capable USB cable
4. **Verify connection**: `adb devices` should show your device

---

## Backend Setup

### Database
The backend defaults to connecting to PostgreSQL + PostGIS on `localhost:5433` (`taxi_connect` database, user `postgres`, password `postgres`).

If using Docker (e.g., Docker Desktop on Windows):
```powershell
# Start Docker Desktop first, then run a PostGIS container on port 5433
docker run --name taxi-connect-db -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=taxi_connect -p 5433:5432 -d postgis/postgis:15-3.4
```

If using a local PostgreSQL + PostGIS installation:
```sql
CREATE DATABASE taxi_connect;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS postgis;
```

> **Note on Migrations 001–003:** `backend/cmd/server/main.go` intentionally has migrations `001_create_extensions.sql`, `002_create_tables.sql`, and `003_create_queue_table.sql` commented out. On a brand-new empty database, those schemas must already exist (or be applied manually after inspection) before migrations 004 and 005 can succeed. Do not uncomment them without confirming database state.

### Configuration
Database settings are loaded in `backend/internal/config/database.go` via `LoadDBConfig()` with these defaults:
- `DB_HOST` (default: `localhost`)
- `DB_PORT` (default: `5433`)
- `DB_USER` (default: `postgres`)
- `DB_PASSWORD` (default: `postgres` in development; **required** via env var when `APP_ENV=production`)
- `DB_NAME` (default: `taxi_connect`)
- `DB_SSLMODE` (default: `disable`)

Server and JWT settings are loaded in `backend/internal/config/server.go` via `LoadServerConfig()`:
- `APP_ENV` / `GO_ENV` (default: `development`; set to `production` for production deployments)
- `SERVER_PORT` (falls back to `PORT`, default: `8080`)
- `JWT_SECRET` (optional in development — generates a random per-process ephemeral secret if unset; **required** in `production` and rejects insecure placeholder values)

### Run Backend
Must be run from inside `backend/` because `runMigrations` loads relative `migrations/*.sql` paths:
```bash
cd backend
go run ./cmd/server
```
- Server starts on `:8080`
- Runs migrations `001`–`008` automatically, tracked in `schema_migrations` (already-applied migrations are skipped)

### Verify Backend
```bash
curl http://localhost:8080/health
# Should return: OK
```

### Seed Route Data
Terminals, route edges, road geometry, and travel times are seeded in three steps, in this order:
1. **Boot the backend once** (`go run ./cmd/server` from `backend/`) so migrations run, including `008_add_route_geometry.sql`.
2. **Apply `backend/scripts/seed_addis_dev.sql`** — the 9 Addis Ababa terminals and 34 directed route edges.
3. **Apply `backend/scripts/seed_route_geometry.sql`** — road geometry, road distance, and OSRM-based travel times for every edge (generated; idempotent, safe to re-run).

```powershell
Get-Content backend\scripts\seed_addis_dev.sql | docker exec -i taxi-postgis psql -U postgres -d taxi_connect
Get-Content backend\scripts\seed_route_geometry.sql | docker exec -i taxi-postgis psql -U postgres -d taxi_connect
```
(Adjust the container name if yours differs; with a local PostgreSQL install, use `psql -U postgres -d taxi_connect -f <file>` instead.)

Travel times are `max(5, round(OSRM car minutes × CALIBRATION_FACTOR))`. To recalibrate after validation rides, edit `CALIBRATION_FACTOR` in `backend/scripts/fetch_route_geometry.py`, re-run it to regenerate the seed, and re-apply step 3.

---

## Mobile Setup

### Install Dependencies
```bash
cd mobile
npm install
```

### Configuration
The API base URL is in `mobile/services/terminalService.ts`:
```typescript
export const API_BASE_URL = "http://localhost:8080";
```
- For **USB debugging**: Use `http://localhost:8080` with `adb reverse tcp:8080 tcp:8080`
- For **Wi-Fi development**: Change to your PC's LAN IP (e.g., `http://192.168.1.8:8080`)

### Run on Physical Android Device (USB)
```bash
# 1. Forward backend port over USB
adb reverse tcp:8080 tcp:8080

# 2. Build and install development build (first time only, takes several minutes)
npx expo run:android

# 3. For subsequent development (hot reload)
npx expo start
# Then press 'a' to open on Android, or scan QR code with Expo Go (limited - no native modules)
```

### Run on Android Emulator
```bash
# Start emulator from Android Studio or CLI
emulator -avd <your-avd-name>

# Run development build
npx expo run:android
```

### Verify Mobile App
- App launches showing "Taxi Connect 🚕"
- Map loads with OpenFreeMap style
- Location permission requested on first launch
- Nearby terminals load from backend

---

## Testing Commands

### Backend Tests
```bash
cd backend
go build ./...          # Build check
go test ./...           # All packages (7 test functions / 26 total test & subtest cases in backend/tests)
go test ./internal/...  # Internal packages (currently no test files)
go test -v ./...        # Verbose output
```

### Mobile Tests
```bash
cd mobile

# TypeScript type checking
npx tsc --noEmit

# Linting (ESLint + Expo rules)
npx expo lint

# Service tests (terminalService)
npx jest services/terminalService.test.ts

# All tests
npx jest
```

### Known Test Limitations
- `backend/tests/queue_websocket_test.go` is currently a placeholder with no WebSocket handler upgrade tests yet (ConnectionManager deadlock/cleanup tests are in `backend/tests/queue_connection_test.go`).
- `backend/internal/terminals` and `backend/internal/auth` do not yet have dedicated unit test files (auth middleware and routes are exercised in `backend/cmd/server/main_test.go`).
- Running `go test -race ./...` on Windows requires `CGO_ENABLED=1` and a working C compiler (`gcc`) in `PATH`.

---

## Project Structure

```
taxi-connect/
├── backend/
│   ├── cmd/server/           # Main entry point
│   ├── internal/
│   │   ├── auth/             # JWT authentication
│   │   ├── config/           # Configuration
│   │   ├── queue/            # Queue reporting & estimation
│   │   ├── routing/          # Route graph (empty - logic in terminals)
│   │   ├── terminals/        # Terminal CRUD + routing
│   │   └── user/             # User management
│   ├── migrations/           # SQL migrations (001-005)
│   └── tests/                # Integration tests
├── mobile/
│   ├── App.tsx               # Main application
│   ├── services/
│   │   ├── terminalService.ts    # API client
│   │   └── terminalService.test.ts
│   ├── App.test.tsx          # Component tests (limited)
│   ├── theme.ts              # Design tokens
│   ├── app.json              # Expo config
│   ├── jest.config.js        # Jest config (jest-expo preset)
│   └── package.json
└── docs/
    ├── development-setup.md
    └── TAXI_CONNECT_ROADMAP.md
```

---

## Common Troubleshooting

### Backend Issues
| Problem | Solution |
|---------|----------|
| `go build` fails | Run `go mod tidy` in `backend/` |
| Database connection failed | Check Docker Desktop / PostgreSQL is running on port `5433`; verify `DB_*` env vars or `backend/internal/config/database.go` defaults |
| Migration file not found | Run `go run ./cmd/server` from inside `backend/`, not the repository root |
| Migration errors | Only 004 and 005 run automatically; 001–003 are commented out intentionally (ensure schema exists on fresh DBs) |
| Port 8080 in use | Windows PowerShell: `Get-NetTCPConnection -LocalPort 8080` then `Stop-Process -Id <PID>` |

### Mobile Issues
| Problem | Solution |
|---------|----------|
| "Could not load nearby terminals" | Run `adb reverse tcp:8080 tcp:8080`; verify `API_BASE_URL = http://localhost:8080` |
| Map doesn't load | Device needs internet for map tiles (`https://tiles.openfreemap.org`) |
| Location permission denied | Grant in Android settings; app falls back to Addis Ababa (9.03, 38.74) |
| `expo run:android` fails | Ensure `ANDROID_HOME` set; run `npx expo-doctor` |
| Metro bundler connection issues | `npx expo start --clear` to clear cache |
| TypeScript errors in test files | `tsc --noEmit` should pass; runtime test failures are known limitations |

### USB Debugging Issues
| Problem | Solution |
|---------|----------|
| `adb devices` shows empty | Try different USB cable/port; enable "File Transfer" mode on phone |
| `adb reverse` fails | Restart adb: `adb kill-server && adb start-server` |
| App installs but crashes | Check `adb logcat` for native crashes; ensure development build (`expo run:android`) not Expo Go |

---

## Environment Variables

### Backend
Development defaults shown (`backend/internal/config/database.go` and `backend/internal/config/server.go`):
```powershell
$env:APP_ENV="development"
$env:SERVER_PORT="8080"
$env:JWT_SECRET="replace-with-local-dev-secret"
$env:DB_HOST="localhost"
$env:DB_PORT="5433"
$env:DB_USER="postgres"
$env:DB_PASSWORD="postgres"
$env:DB_NAME="taxi_connect"
$env:DB_SSLMODE="disable"
```
- In **development**: if `JWT_SECRET` is unset, the server generates an ephemeral random secret on startup (tokens invalidate on restart).
- In **production** (`APP_ENV=production`): `JWT_SECRET` (non-placeholder) and `DB_PASSWORD` are strictly required; startup fails immediately if missing.

### Mobile
No environment variables required — API URL is in `services/terminalService.ts`.

---

## Useful Commands Reference

```bash
# Backend
cd backend
go run ./cmd/server              # Start server
go build ./...                   # Build check
go test ./...                    # Run tests
go mod tidy                      # Clean dependencies

# Mobile
cd mobile
npm install                      # Install deps
npx expo start                   # Start dev server
npx expo run:android             # Build & install on device
npx expo run:ios                 # Build & install on iOS (macOS only)
npx expo lint                    # Lint
npx tsc --noEmit                 # Type check
npx expo-doctor                  # Diagnose config issues
npx jest services/terminalService.test.ts  # Run service tests

# Database
psql -U taxi_user -d taxi_connect -f backend/migrations/005_seed_terminals_and_routes.sql

# Android
adb devices                      # List connected devices
adb reverse tcp:8080 tcp:8080    # Forward port for USB debugging
adb logcat                       # View device logs
adb shell                        # Open shell on device
```

---

## Map Configuration

- **Style**: OpenFreeMap Liberty (`https://tiles.openfreemap.org/styles/liberty`)
- **Attribution**: Required — OpenFreeMap uses OSM data
- **Tiles**: Served from openfreemap.org (free, no API key)
- **Fallback**: Addis Ababa coordinates (9.03, 38.74) when location unavailable

---

## Development Workflow

1. **Start backend**: `cd backend && go run ./cmd/server`
2. **Start mobile**: `cd mobile && npx expo start` (or `npx expo run:android` for native)
3. **Make changes** → hot reload (JS) or rebuild (native)
4. **Run tests** before committing
5. **Commit** with descriptive messages

---

## Production Considerations (Future Phases)

- Replace `http://localhost:8080` with environment-based config (`EXPO_PUBLIC_API_BASE_URL`)
- Use EAS Build for release APK/AAB: `eas build --platform android`
- Configure PostgreSQL connection pooling
- Set up HTTPS/TLS for backend
- Configure CORS for production domains
- Implement database backup strategy
- Set up monitoring and logging