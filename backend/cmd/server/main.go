package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io/ioutil"
	"log"
	"net/http"
	"os"
	"path/filepath"

	"taxi-connect/backend/internal/auth"
	"taxi-connect/backend/internal/config"
	"taxi-connect/backend/internal/queue"
	queuerepo "taxi-connect/backend/internal/queue"
	"taxi-connect/backend/internal/terminals"
	terminalrepo "taxi-connect/backend/internal/terminals/repository"
	userRepo "taxi-connect/backend/internal/user"

	"github.com/google/uuid"
	"github.com/gorilla/websocket"
	_ "github.com/jackc/pgx/v5/stdlib" // Register pgx driver with database/sql
)

// userRepositoryAdapter adapts the user package's UserRepository to the auth package's UserRepository interface.
type userRepositoryAdapter struct {
	userRepo userRepo.UserRepository
}

// GetUserByID returns the user for the given ID.
// This method satisfies the auth.UserRepository interface.
func (a *userRepositoryAdapter) GetUserByID(ctx context.Context, id uuid.UUID) (interface{}, error) {
	u, err := a.userRepo.GetUserByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if !u.IsActive {
		return nil, errors.New("user is inactive")
	}
	// The auth middleware only checks for error, not the actual user object
	return struct{}{}, nil
}

func main() {
	serverCfg, err := config.LoadServerConfig()
	if err != nil {
		log.Fatalf("Invalid server configuration: %v", err)
	}
	if serverCfg.IsProduction() {
		if _, ok := os.LookupEnv("DB_PASSWORD"); !ok {
			log.Fatal("Invalid database configuration: DB_PASSWORD is required in production")
		}
	}
	if serverCfg.EphemeralSecret {
		log.Println("WARNING: JWT_SECRET is not set; using an ephemeral development secret (tokens invalidate on restart)")
	}

	// Load database configuration and connect
	dbConfig := config.LoadDBConfig()
	db, err := config.ConnectDB(dbConfig)
	if err != nil {
		log.Fatalf("Database connection failed: %v", err)
	}
	defer db.Close()

	// Run migrations
	if err := runMigrations(db); err != nil {
		log.Fatalf("Migration failed: %v", err)
	}

	// Initialize terminal repository, service, and handler
	terminalRepo := terminalrepo.NewPostgresTerminalRepository(db)
	terminalService := terminals.NewTerminalService(terminalRepo)

	// Initialize queue repository
	queueRepo := queuerepo.NewPostgresQueueRepository(db)

	// Initialize user repository and service
	userRepoInstance := userRepo.NewPostgresUserRepository(db)
	userService := userRepo.NewUserService(userRepoInstance)

	// Create connection manager for WebSocket subscriptions
	connectionManager := queue.NewConnectionManager()

	// Create notifier that uses the connection manager
	notifier := &queue.SimpleQueueNotifier{
		ConnMgr: connectionManager,
	}

	// Initialize queue service with notifier
	queueService := queue.NewQueueService(queueRepo, userRepoInstance, terminalRepo, notifier)

	getQueueEstimate := func(from, to uuid.UUID) (int, float32, error) {
		return queueService.GetSupportedWaitEstimate(context.Background(), from, to)
	}

	terminalHandler := terminals.NewTerminalHandler(terminalService, getQueueEstimate)
	queueHandler := queue.NewQueueHandler(queueService, connectionManager)

	mux := newRouter(terminalHandler, queueHandler, userService, userRepoInstance, serverCfg.JWTSecret)

	addr := ":" + serverCfg.Port
	log.Printf("Starting server on %s (env=%s)", addr, serverCfg.Environment)
	if err := http.ListenAndServe(addr, mux); err != nil {
		log.Fatal(err)
	}
}

func newRouter(
	terminalHandler *terminals.TerminalHandler,
	queueHandler *queue.QueueHandler,
	userService *userRepo.UserService,
	userRepoInstance userRepo.UserRepository,
	jwtSecret []byte,
) *http.ServeMux {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("OK"))
	})

	// Auth middleware (defined before the routes that use it)
	var userAuthRepo auth.UserRepository = &userRepositoryAdapter{userRepoInstance}
	jwtMiddleware := auth.JWTMiddleware(userAuthRepo, jwtSecret)

	// loadRole reads a user's current role from the database for admin
	// authorization (see auth.RequireAdmin).
	loadRole := func(ctx context.Context, id uuid.UUID) (string, error) {
		u, err := userRepoInstance.GetUserByID(ctx, id)
		if err != nil {
			return "", err
		}
		return u.Role, nil
	}

	// Terminal routes
	// Reads stay public; writes require a valid JWT and the admin role.
	createTerminalHandler := jwtMiddleware(auth.RequireAdmin(loadRole, http.HandlerFunc(terminalHandler.CreateTerminalHandler)))
	updateTerminalHandler := jwtMiddleware(auth.RequireAdmin(loadRole, http.HandlerFunc(terminalHandler.UpdateTerminalHandler)))
	deleteTerminalHandler := jwtMiddleware(auth.RequireAdmin(loadRole, http.HandlerFunc(terminalHandler.DeleteTerminalHandler)))
	mux.HandleFunc("/terminals", func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			terminalHandler.ListTerminalsHandler(w, r)
		case http.MethodPost:
			createTerminalHandler.ServeHTTP(w, r)
		default:
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		}
	})

	mux.HandleFunc("/terminals/", func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			terminalHandler.GetTerminalHandler(w, r)
		case http.MethodPut:
			updateTerminalHandler.ServeHTTP(w, r)
		case http.MethodDelete:
			deleteTerminalHandler.ServeHTTP(w, r)
		default:
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		}
	})

	mux.HandleFunc("/terminals/name/", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet {
			terminalHandler.GetTerminalByNameHandler(w, r)
		} else {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		}
	})

	mux.HandleFunc("/terminals/near", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet {
			terminalHandler.FindTerminalsNearHandler(w, r)
		} else {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		}
	})

	// Route alternatives routes
	mux.HandleFunc("/routes/alternatives", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet {
			terminalHandler.FindAlternativeRoutesHandler(w, r)
		} else {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		}
	})

	// Authentication routes
	registerHandler := userRepo.RegisterHandler(userService)
	mux.HandleFunc("/auth/register", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost {
			registerHandler(w, r)
		} else {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		}
	})

	loginHandler := userRepo.LoginHandler(userService, jwtSecret)
	mux.HandleFunc("/auth/login", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost {
			loginHandler(w, r)
		} else {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		}
	})

	meHandler := jwtMiddleware(userRepo.MeHandler(userService))
	mux.HandleFunc("/auth/me", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet {
			meHandler.ServeHTTP(w, r)
		} else {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		}
	})

	updateAvatarHandler := jwtMiddleware(userRepo.UpdateAvatarHandler(userService))
	mux.HandleFunc("/auth/me/avatar", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPatch {
			updateAvatarHandler.ServeHTTP(w, r)
		} else {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		}
	})

	// Queue routes
	queueReportHandler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodPost:
			queueHandler.StoreReportHandler(w, r)
		default:
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		}
	})
	mux.Handle("/queue/report", jwtMiddleware(queueReportHandler))

	mux.HandleFunc("/queue/estimate", func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			queueHandler.GetEstimateHandler(w, r)
		default:
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		}
	})

	// WebSocket routes
	// Authenticate with the Sec-WebSocket-Protocol header: the client
	// offers the "taxi-connect-v1" protocol followed by its JWT as a
	// second subprotocol, e.g. new WebSocket(url, ["taxi-connect-v1",
	// token]). The token is validated with the same helper as the HTTP
	// middleware, before the upgrade. It never appears in the URL, so it
	// cannot leak into access or reverse-proxy logs; the 101 response
	// echoes only the "taxi-connect-v1" protocol name. Any authenticated
	// user may subscribe; only terminal management is admin-only. The
	// token value is never logged.
	wsHandler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		protocols := websocket.Subprotocols(r)
		if len(protocols) < 2 || protocols[0] != queue.WebSocketProtocol {
			http.Error(w, "Authentication token required", http.StatusUnauthorized)
			return
		}
		userID, _, err := auth.ValidateToken(protocols[1], jwtSecret)
		if err != nil {
			http.Error(w, "Invalid token", http.StatusUnauthorized)
			return
		}
		if _, err := userAuthRepo.GetUserByID(r.Context(), userID); err != nil {
			http.Error(w, "Invalid token: user not found", http.StatusUnauthorized)
			return
		}
		queueHandler.QueueWebSocketHandler(w, r)
	})
	mux.HandleFunc("/ws/queue/updates", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet {
			wsHandler.ServeHTTP(w, r)
		} else {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		}
	})

	return mux
}

// runMigrations executes all SQL migration files in order, tracking each
// applied migration in the schema_migrations table so re-runs are safe.
// A migration runs inside a single transaction and its version is recorded
// only on success, so a failed migration leaves no partial state behind.
func runMigrations(db *sql.DB) error {
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
		version TEXT PRIMARY KEY,
		applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
	)`); err != nil {
		return fmt.Errorf("creating schema_migrations table: %w", err)
	}

	files := []string{
		"migrations/001_create_extensions.sql",
		"migrations/002_create_tables.sql",
		"migrations/003_create_queue_table.sql",
		"migrations/004_create_users.sql",
		"migrations/005_seed_terminals_and_routes.sql",
		"migrations/006_queue_reporting_hardening.sql",
		"migrations/007_add_role_to_users.sql",
		"migrations/008_add_route_geometry.sql",
		"migrations/009_add_avatar_to_users.sql",
	}

	for _, file := range files {
		version := filepath.Base(file)

		var applied bool
		err := db.QueryRow(
			"SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version = $1)", version,
		).Scan(&applied)
		if err != nil {
			return fmt.Errorf("checking migration %s: %w", file, err)
		}
		if applied {
			log.Printf("Skipping already applied migration: %s", file)
			continue
		}

		log.Printf("Running migration: %s", file)
		content, err := ioutil.ReadFile(file)
		if err != nil {
			return fmt.Errorf("reading migration %s: %w", file, err)
		}

		tx, err := db.Begin()
		if err != nil {
			return fmt.Errorf("starting transaction for migration %s: %w", file, err)
		}
		if _, err := tx.Exec(string(content)); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("executing migration %s: %w", file, err)
		}
		if _, err := tx.Exec(
			"INSERT INTO schema_migrations (version) VALUES ($1)", version,
		); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("recording migration %s: %w", file, err)
		}
		if err := tx.Commit(); err != nil {
			return fmt.Errorf("committing migration %s: %w", file, err)
		}
		log.Printf("Completed migration: %s", file)
	}
	return nil
}
