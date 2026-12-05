package queue

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"taxi-connect/backend/internal/auth"
	"taxi-connect/backend/internal/terminals"
	terminalrepo "taxi-connect/backend/internal/terminals/repository"
	userpkg "taxi-connect/backend/internal/user"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func validateTestDatabaseConfig(rawURL string) (string, error) {
	trimmed := strings.TrimSpace(rawURL)
	if trimmed == "" {
		return "", errors.New("TEST_DATABASE_URL is empty")
	}

	cfg, err := pgx.ParseConfig(trimmed)
	if err != nil {
		return "", fmt.Errorf("invalid TEST_DATABASE_URL: %w", err)
	}

	dbName := strings.TrimSpace(cfg.Database)
	if dbName == "" || !strings.HasSuffix(strings.ToLower(dbName), "_test") {
		return "", fmt.Errorf(
			"refusing to run PostgreSQL integration tests against database %q: TEST_DATABASE_URL database name must end with _test",
			dbName,
		)
	}

	return dbName, nil
}

func openIntegrationTestDB(t *testing.T) *sql.DB {
	t.Helper()

	rawURL := strings.TrimSpace(os.Getenv("TEST_DATABASE_URL"))
	if rawURL == "" {
		t.Skip("TEST_DATABASE_URL is not set; skipping real PostgreSQL integration test")
	}

	dbName, err := validateTestDatabaseConfig(rawURL)
	require.NoError(t, err)

	db, err := sql.Open("pgx", rawURL)
	require.NoError(t, err)
	db.SetMaxOpenConns(20)
	db.SetMaxIdleConns(10)

	t.Cleanup(func() {
		_ = db.Close()
	})

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	require.NoError(t, db.PingContext(ctx), "failed to connect to TEST_DATABASE_URL")

	var actualDB string
	require.NoError(t, db.QueryRowContext(ctx, `SELECT current_database()`).Scan(&actualDB))
	if !strings.HasSuffix(strings.ToLower(actualDB), "_test") {
		t.Fatalf("refusing to run integration tests against non-test PostgreSQL database %q (parsed %q)", actualDB, dbName)
	}

	var dataType string
	err = db.QueryRowContext(
		ctx,
		`SELECT data_type
		 FROM information_schema.columns
		 WHERE table_schema = 'public'
		   AND table_name = 'queue_reports'
		   AND column_name = 'reported_at'`,
	).Scan(&dataType)
	require.NoError(t, err, "queue_reports table must exist in TEST_DATABASE_URL")
	require.Equal(t, "timestamp with time zone", dataType, "migration 006 must be applied to TEST_DATABASE_URL")

	var hasCrowdLevel bool
	err = db.QueryRowContext(
		ctx,
		`SELECT EXISTS(
			SELECT 1 FROM information_schema.columns
			WHERE table_schema = 'public'
			  AND table_name = 'queue_reports'
			  AND column_name = 'crowd_level'
		)`,
	).Scan(&hasCrowdLevel)
	require.NoError(t, err)
	require.True(t, hasCrowdLevel, "queue_reports.crowd_level column must exist (apply migration 006 to TEST_DATABASE_URL)")

	return db
}

type queueIntegrationFixture struct {
	db          *sql.DB
	termA       uuid.UUID
	termB       uuid.UUID
	termC       uuid.UUID
	user1       uuid.UUID
	user2       uuid.UUID
	terminalIDs []uuid.UUID
	edgeIDs     []uuid.UUID
	userIDs     []uuid.UUID
	mu          sync.Mutex
}

func (f *queueIntegrationFixture) registerUser(t *testing.T) uuid.UUID {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	email := fmt.Sprintf("integ-%s@test.local", uuid.NewString())
	var id uuid.UUID
	err := f.db.QueryRowContext(
		ctx,
		`INSERT INTO users (email, password, is_active) VALUES ($1, $2, TRUE) RETURNING id`,
		email,
		"$2a$10$notusedhashfortestingonlyxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
	).Scan(&id)
	require.NoError(t, err)

	f.mu.Lock()
	f.userIDs = append(f.userIDs, id)
	f.mu.Unlock()
	return id
}

func setupQueueIntegrationFixture(t *testing.T, db *sql.DB) *queueIntegrationFixture {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	suffix := uuid.NewString()[:8]
	f := &queueIntegrationFixture{db: db}

	insertTerminal := func(label, wkt string) uuid.UUID {
		var id uuid.UUID
		err := db.QueryRowContext(
			ctx,
			`INSERT INTO terminals (name, location) VALUES ($1, ST_GeogFromText($2)) RETURNING id`,
			fmt.Sprintf("integ-%s-%s", label, suffix),
			wkt,
		).Scan(&id)
		require.NoError(t, err)
		f.terminalIDs = append(f.terminalIDs, id)
		return id
	}

	insertEdge := func(fromID, toID uuid.UUID, minutes int) {
		var edgeID uuid.UUID
		err := db.QueryRowContext(
			ctx,
			`INSERT INTO route_edges (from_terminal_id, to_terminal_id, travel_time_minutes) VALUES ($1, $2, $3) RETURNING id`,
			fromID,
			toID,
			minutes,
		).Scan(&edgeID)
		require.NoError(t, err)
		f.edgeIDs = append(f.edgeIDs, edgeID)
	}

	t.Cleanup(func() {
		cleanCtx, cleanCancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cleanCancel()

		f.mu.Lock()
		termIDs := append([]uuid.UUID(nil), f.terminalIDs...)
		edgeIDs := append([]uuid.UUID(nil), f.edgeIDs...)
		userIDs := append([]uuid.UUID(nil), f.userIDs...)
		f.mu.Unlock()

		for _, tid := range termIDs {
			_, _ = db.ExecContext(cleanCtx, `DELETE FROM queue_reports WHERE from_terminal_id = $1 OR to_terminal_id = $1`, tid)
		}
		for _, uid := range userIDs {
			_, _ = db.ExecContext(cleanCtx, `DELETE FROM queue_reports WHERE user_id = $1`, uid)
		}
		for _, eid := range edgeIDs {
			_, _ = db.ExecContext(cleanCtx, `DELETE FROM route_edges WHERE id = $1`, eid)
		}
		for _, tid := range termIDs {
			_, _ = db.ExecContext(cleanCtx, `DELETE FROM terminals WHERE id = $1`, tid)
		}
		for _, uid := range userIDs {
			_, _ = db.ExecContext(cleanCtx, `DELETE FROM users WHERE id = $1`, uid)
		}
	})

	f.termA = insertTerminal("a", "POINT(38.8027 9.0197)")
	f.termB = insertTerminal("b", "POINT(38.7346 8.9372)")
	f.termC = insertTerminal("c", "POINT(38.7862 8.9985)")

	// Seed A -> B and reverse B -> A; intentionally omit A -> C for edge-validation testing.
	insertEdge(f.termA, f.termB, 15)
	insertEdge(f.termB, f.termA, 15)

	f.user1 = f.registerUser(t)
	f.user2 = f.registerUser(t)

	return f
}

func TestValidateIntegrationDBName(t *testing.T) {
	dbName, err := validateTestDatabaseConfig("postgres://postgres:postgres@localhost:5433/taxi_connect_test?sslmode=disable")
	require.NoError(t, err)
	assert.Equal(t, "taxi_connect_test", dbName)

	for _, bad := range []string{
		"",
		"postgres://postgres:postgres@localhost:5433/taxi_connect?sslmode=disable",
		"postgres://postgres:postgres@localhost:5433/postgres",
		"host=localhost port=5433 user=postgres dbname=taxi_connect sslmode=disable",
	} {
		_, badErr := validateTestDatabaseConfig(bad)
		assert.Error(t, badErr, "expected refusal for %q", bad)
	}
}

func TestPostgresIntegration_QueueService_CooldownCorridorsAndEdgeValidation(t *testing.T) {
	db := openIntegrationTestDB(t)
	f := setupQueueIntegrationFixture(t, db)

	qRepo := NewPostgresQueueRepository(db)
	tRepo := terminalrepo.NewPostgresTerminalRepository(db)
	uRepo := userpkg.NewPostgresUserRepository(db)
	svc := NewQueueService(qRepo, uRepo, tRepo, nil)

	baseTime := time.Date(2026, 12, 3, 12, 0, 0, 0, time.UTC)
	now := baseTime
	svc.now = func() time.Time { return now }

	ctx1 := context.WithValue(context.Background(), "userID", f.user1)
	ctx2 := context.WithValue(context.Background(), "userID", f.user2)

	// 1. First report accepted.
	id1, err := svc.StoreReport(ctx1, QueueReport{
		FromTerminalID: f.termA,
		ToTerminalID:   f.termB,
		CrowdLevel:     strPtr(CrowdLevelBusy),
	})
	require.NoError(t, err)
	require.NotEqual(t, uuid.Nil, id1)

	var reportCount int
	require.NoError(t, db.QueryRow(`SELECT report_count FROM users WHERE id = $1`, f.user1).Scan(&reportCount))
	assert.Equal(t, 1, reportCount)

	// 2. Second report by same user on same corridor within 5 minutes rejected.
	now = baseTime.Add(ReportCooldown - time.Second)
	_, err = svc.StoreReport(ctx1, QueueReport{
		FromTerminalID: f.termA,
		ToTerminalID:   f.termB,
		CrowdLevel:     strPtr(CrowdLevelVeryBusy),
	})
	var ce *CooldownError
	require.ErrorAs(t, err, &ce)
	assert.Equal(t, 1, ce.RetryAfterSeconds)

	// 3. Different user can report same corridor independently.
	idUser2, err := svc.StoreReport(ctx2, QueueReport{
		FromTerminalID: f.termA,
		ToTerminalID:   f.termB,
		CrowdLevel:     strPtr(CrowdLevelModerate),
	})
	require.NoError(t, err)
	require.NotEqual(t, uuid.Nil, idUser2)

	// 4. Reverse corridor (B -> A) has independent cooldown for user1.
	idReverse, err := svc.StoreReport(ctx1, QueueReport{
		FromTerminalID: f.termB,
		ToTerminalID:   f.termA,
		CrowdLevel:     strPtr(CrowdLevelLow),
	})
	require.NoError(t, err)
	require.NotEqual(t, uuid.Nil, idReverse)

	// 5. Exact 5-minute boundary for user1 on A -> B is accepted.
	now = baseTime.Add(ReportCooldown)
	idAfterCooldown, err := svc.StoreReport(ctx1, QueueReport{
		FromTerminalID: f.termA,
		ToTerminalID:   f.termB,
		CrowdLevel:     strPtr(CrowdLevelLow),
	})
	require.NoError(t, err)
	require.NotEqual(t, uuid.Nil, idAfterCooldown)

	var storedCount int
	require.NoError(
		t,
		db.QueryRow(
			`SELECT COUNT(*) FROM queue_reports WHERE user_id = $1 AND from_terminal_id = $2 AND to_terminal_id = $3`,
			f.user1, f.termA, f.termB,
		).Scan(&storedCount),
	)
	assert.Equal(t, 2, storedCount)

	// 6. Valid terminals with no directed edge in route_edges (A -> C) rejected.
	_, err = svc.StoreReport(ctx1, QueueReport{
		FromTerminalID: f.termA,
		ToTerminalID:   f.termC,
		CrowdLevel:     strPtr(CrowdLevelLow),
	})
	assert.ErrorIs(t, err, ErrRouteEdgeNotFound)
}

func TestPostgresIntegration_ConcurrentAdvisoryLock_SameAndDifferentUsers(t *testing.T) {
	db := openIntegrationTestDB(t)
	f := setupQueueIntegrationFixture(t, db)

	qRepo := NewPostgresQueueRepository(db)
	tRepo := terminalrepo.NewPostgresTerminalRepository(db)
	uRepo := userpkg.NewPostgresUserRepository(db)
	svc := NewQueueService(qRepo, uRepo, tRepo, nil)

	fixed := time.Date(2026, 12, 3, 13, 0, 0, 0, time.UTC)
	svc.now = func() time.Time { return fixed }

	t.Run("same user concurrent submissions on same corridor allow exactly one", func(t *testing.T) {
		const workers = 12
		startCh := make(chan struct{})
		var wg sync.WaitGroup
		results := make(chan error, workers)

		for i := 0; i < workers; i++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				<-startCh
				ctx := context.WithValue(context.Background(), "userID", f.user1)
				_, err := svc.StoreReport(ctx, QueueReport{
					FromTerminalID: f.termA,
					ToTerminalID:   f.termB,
					CrowdLevel:     strPtr(CrowdLevelBusy),
				})
				results <- err
			}()
		}

		close(startCh)
		wg.Wait()
		close(results)

		successes := 0
		cooldowns := 0
		for err := range results {
			if err == nil {
				successes++
				continue
			}
			var ce *CooldownError
			if assert.ErrorAs(t, err, &ce) {
				cooldowns++
			}
		}

		assert.Equal(t, 1, successes)
		assert.Equal(t, workers-1, cooldowns)

		var rowCount int
		require.NoError(
			t,
			db.QueryRow(
				`SELECT COUNT(*) FROM queue_reports WHERE user_id = $1 AND from_terminal_id = $2 AND to_terminal_id = $3`,
				f.user1, f.termA, f.termB,
			).Scan(&rowCount),
		)
		assert.Equal(t, 1, rowCount)
	})

	t.Run("different users can submit concurrently on same corridor", func(t *testing.T) {
		const userWorkers = 8
		workerUsers := make([]uuid.UUID, userWorkers)
		for i := 0; i < userWorkers; i++ {
			workerUsers[i] = f.registerUser(t)
		}

		startCh := make(chan struct{})
		var wg sync.WaitGroup
		results := make(chan error, userWorkers)

		for _, uid := range workerUsers {
			wg.Add(1)
			go func(id uuid.UUID) {
				defer wg.Done()
				<-startCh
				ctx := context.WithValue(context.Background(), "userID", id)
				_, err := svc.StoreReport(ctx, QueueReport{
					FromTerminalID: f.termA,
					ToTerminalID:   f.termB,
					CrowdLevel:     strPtr(CrowdLevelModerate),
				})
				results <- err
			}(uid)
		}

		close(startCh)
		wg.Wait()
		close(results)

		for err := range results {
			assert.NoError(t, err)
		}

		var distinctCount int
		require.NoError(
			t,
			db.QueryRow(
				`SELECT COUNT(DISTINCT user_id) FROM queue_reports WHERE from_terminal_id = $1 AND to_terminal_id = $2`,
				f.termA, f.termB,
			).Scan(&distinctCount),
		)
		assert.Equal(t, userWorkers+1, distinctCount) // f.user1 from subtest 1 + 8 workerUsers
	})
}

func TestPostgresIntegration_CheckConstraintsAndForeignKeys(t *testing.T) {
	db := openIntegrationTestDB(t)
	f := setupQueueIntegrationFixture(t, db)

	execInsert := func(fromID, toID uuid.UUID, userID uuid.UUID, crowd *string, wait *int, length *int) error {
		_, err := db.Exec(
			`INSERT INTO queue_reports (
				from_terminal_id, to_terminal_id, user_id, crowd_level, reported_wait_minutes, reported_queue_length, reported_at
			) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
			fromID, toID, userID, crowd, wait, length, time.Now().UTC(),
		)
		return err
	}

	assertPGCode := func(t *testing.T, err error, expectedCode string) {
		t.Helper()
		require.Error(t, err)
		var pgErr *pgconn.PgError
		require.ErrorAs(t, err, &pgErr)
		assert.Equal(t, expectedCode, pgErr.Code, "unexpected SQLSTATE for error: %v", err)
	}

	t.Run("CHECK constraints reject invalid values", func(t *testing.T) {
		assertPGCode(t, execInsert(f.termA, f.termB, f.user1, strPtr("packed"), nil, nil), "23514")
		assertPGCode(t, execInsert(f.termA, f.termB, f.user1, nil, intPtr(-1), nil), "23514")
		assertPGCode(t, execInsert(f.termA, f.termB, f.user1, nil, intPtr(91), nil), "23514")
		assertPGCode(t, execInsert(f.termA, f.termB, f.user1, nil, nil, intPtr(-1)), "23514")
		assertPGCode(t, execInsert(f.termA, f.termB, f.user1, nil, nil, intPtr(201)), "23514")
		assertPGCode(t, execInsert(f.termA, f.termA, f.user1, strPtr(CrowdLevelLow), nil, nil), "23514")
	})

	t.Run("FOREIGN KEY constraints reject nonexistent terminal and user IDs", func(t *testing.T) {
		assertPGCode(t, execInsert(uuid.New(), f.termB, f.user1, strPtr(CrowdLevelLow), nil, nil), "23503")
		assertPGCode(t, execInsert(f.termA, uuid.New(), f.user1, strPtr(CrowdLevelLow), nil, nil), "23503")
		assertPGCode(t, execInsert(f.termA, f.termB, uuid.New(), strPtr(CrowdLevelLow), nil, nil), "23503")
	})
}

func TestPostgresIntegration_TimestamptzAndHTTPMiddlewareFlow(t *testing.T) {
	db := openIntegrationTestDB(t)
	f := setupQueueIntegrationFixture(t, db)

	qRepo := NewPostgresQueueRepository(db)
	tRepo := terminalrepo.NewPostgresTerminalRepository(db)
	uRepo := userpkg.NewPostgresUserRepository(db)
	svc := NewQueueService(qRepo, uRepo, tRepo, nil)
	handler := NewQueueHandler(svc, NewConnectionManager())

	eatZone := time.FixedZone("EAT", 3*3600)
	eatTime := time.Date(2026, 12, 3, 15, 0, 0, 0, eatZone) // 12:00:00Z
	expectedUTC := eatTime.UTC()
	svc.now = func() time.Time { return eatTime }

	jwtSecret := []byte("integration-test-jwt-secret-key-32b")
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"sub": f.user1.String(),
		"iat": time.Now().Unix(),
		"exp": time.Now().Add(time.Hour).Unix(),
	})
	tokenStr, err := token.SignedString(jwtSecret)
	require.NoError(t, err)

	jwtMiddleware := auth.JWTMiddleware(&userAuthAdapter{uRepo}, jwtSecret)
	protected := jwtMiddleware(http.HandlerFunc(handler.StoreReportHandler))

	body := fmt.Sprintf(
		`{"from_terminal_id":"%s","to_terminal_id":"%s","crowd_level":"busy","reporter_notes":"መገናኛ 🚕","reported_at":"2001-01-01T00:00:00Z"}`,
		f.termA, f.termB,
	)

	req1 := httptest.NewRequest(http.MethodPost, "/queue/report", bytes.NewBufferString(body))
	req1.Header.Set("Authorization", "Bearer "+tokenStr)
	rec1 := httptest.NewRecorder()

	protected.ServeHTTP(rec1, req1)
	require.Equal(t, http.StatusCreated, rec1.Code)

	var created struct {
		ID uuid.UUID `json:"id"`
	}
	require.NoError(t, json.Unmarshal(rec1.Body.Bytes(), &created))
	require.NotEqual(t, uuid.Nil, created.ID)

	// Verify TIMESTAMPTZ instant preserved accurately in PostgreSQL regardless of input TZ.
	reports, err := qRepo.GetRecentReportsSince(context.Background(), f.termA, f.termB, expectedUTC.Add(-5*time.Minute))
	require.NoError(t, err)
	require.Len(t, reports, 1)
	assert.True(t, reports[0].ReportedAt.UTC().Equal(expectedUTC))
	assert.Equal(t, "መገናኛ 🚕", reports[0].ReporterNotes)
	require.NotNil(t, reports[0].CrowdLevel)
	assert.Equal(t, CrowdLevelBusy, *reports[0].CrowdLevel)

	afterReports, err := qRepo.GetRecentReportsSince(context.Background(), f.termA, f.termB, expectedUTC.Add(time.Second))
	require.NoError(t, err)
	assert.Empty(t, afterReports)

	// Second authenticated HTTP submission 60s later triggers 429 JSON with retry_after_seconds=240.
	svc.now = func() time.Time { return eatTime.Add(60 * time.Second) }
	req2 := httptest.NewRequest(http.MethodPost, "/queue/report", bytes.NewBufferString(body))
	req2.Header.Set("Authorization", "Bearer "+tokenStr)
	rec2 := httptest.NewRecorder()

	protected.ServeHTTP(rec2, req2)
	require.Equal(t, http.StatusTooManyRequests, rec2.Code)
	assert.Equal(t, "240", rec2.Header().Get("Retry-After"))

	var cooldownResp struct {
		RetryAfterSeconds int `json:"retry_after_seconds"`
	}
	require.NoError(t, json.Unmarshal(rec2.Body.Bytes(), &cooldownResp))
	assert.Equal(t, 240, cooldownResp.RetryAfterSeconds)
}

func TestPostgresIntegration_AggregationGatingAndRouteRanking(t *testing.T) {
	db := openIntegrationTestDB(t)
	f := setupQueueIntegrationFixture(t, db)

	qRepo := NewPostgresQueueRepository(db)
	tRepo := terminalrepo.NewPostgresTerminalRepository(db)
	uRepo := userpkg.NewPostgresUserRepository(db)
	qSvc := NewQueueService(qRepo, uRepo, tRepo, nil)
	tSvc := terminals.NewTerminalService(tRepo)

	// Add direct slower corridor (A -> C: 18m) and detour C -> B (8m) and A -> B (12m static).
	var edge1, edge2 uuid.UUID
	require.NoError(t, db.QueryRow(
		`INSERT INTO route_edges (from_terminal_id, to_terminal_id, travel_time_minutes) VALUES ($1, $2, 18) RETURNING id`,
		f.termA, f.termC,
	).Scan(&edge1))
	require.NoError(t, db.QueryRow(
		`INSERT INTO route_edges (from_terminal_id, to_terminal_id, travel_time_minutes) VALUES ($1, $2, 8) RETURNING id`,
		f.termC, f.termB,
	).Scan(&edge2))
	f.edgeIDs = append(f.edgeIDs, edge1, edge2)
	// Note: setupQueueIntegrationFixture already seeded A->B at 15m; A->C->B is 26m static.

	now := time.Date(2026, 12, 3, 16, 0, 0, 0, time.UTC)
	qSvc.now = func() time.Time { return now }

	user3 := f.registerUser(t)
	gateFn := func(from, to uuid.UUID) (int, float32, error) {
		return qSvc.GetSupportedWaitEstimate(context.Background(), from, to)
	}

	// 1. Single reporter submitting 40m wait on A->B MUST NOT affect route wait times or ranking.
	_, err := qSvc.StoreReport(context.WithValue(context.Background(), "userID", f.user1), QueueReport{
		FromTerminalID:      f.termA,
		ToTerminalID:        f.termB,
		ReportedWaitMinutes: intPtr(40),
	})
	require.NoError(t, err)

	routes1, err := tSvc.FindAlternativeRoutes(context.Background(), f.termA, f.termB, 3, gateFn)
	require.NoError(t, err)
	require.Len(t, routes1, 2)
	assert.Equal(t, 15, routes1[0].TotalTimeMinutes)
	assert.Equal(t, 0, routes1[0].TotalEstimatedWaitMinutes)

	// 2. Second distinct reporter (only 2 reporters) + crowd-only third reporter still MUST NOT alter route wait time.
	_, err = qSvc.StoreReport(context.WithValue(context.Background(), "userID", f.user2), QueueReport{
		FromTerminalID:      f.termA,
		ToTerminalID:        f.termB,
		ReportedWaitMinutes: intPtr(40),
	})
	require.NoError(t, err)
	_, err = qSvc.StoreReport(context.WithValue(context.Background(), "userID", user3), QueueReport{
		FromTerminalID: f.termA,
		ToTerminalID:   f.termB,
		CrowdLevel:     strPtr(CrowdLevelVeryBusy),
	})
	require.NoError(t, err)

	routes2, err := tSvc.FindAlternativeRoutes(context.Background(), f.termA, f.termB, 3, gateFn)
	require.NoError(t, err)
	assert.Equal(t, 0, routes2[0].TotalEstimatedWaitMinutes)

	est2, err := qSvc.GetEstimate(context.Background(), f.termA, f.termB)
	require.NoError(t, err)
	assert.Equal(t, EstimateStatusLowConfidence, est2.Status)
	assert.Equal(t, 3, est2.DistinctReporters)
	assert.Equal(t, 2, est2.WaitReportCount)
	require.NotNil(t, est2.DominantCrowdLevel)
	assert.Equal(t, CrowdLevelVeryBusy, *est2.DominantCrowdLevel)

	// 3. Anonymous (user_id IS NULL) wait reports inserted in DB must NOT reach supported
	//    and must NOT influence route wait times even when 4 anonymous rows exist.
	for i := 0; i < 4; i++ {
		_, insErr := db.Exec(
			`INSERT INTO queue_reports (from_terminal_id, to_terminal_id, user_id, reported_wait_minutes, reported_at)
			 VALUES ($1, $2, NULL, 40, $3)`,
			f.termC, f.termB, now.Add(-time.Minute),
		)
		require.NoError(t, insErr)
	}
	estAnonCB, err := qSvc.GetEstimate(context.Background(), f.termC, f.termB)
	require.NoError(t, err)
	assert.Equal(t, EstimateStatusInsufficient, estAnonCB.Status)
	assert.Equal(t, 0, estAnonCB.DistinctReporters)
	assert.Equal(t, 4, estAnonCB.ReportedCount)

	// 4. When user3 provides an explicit wait observation (via user4 with wait=40m), A->B reaches supported
	//    and A->C->B (26m) overtakes A->B (15m + 40m = 55m), while C->B (anonymous-only) stays 0m wait.
	user4 := f.registerUser(t)
	_, err = qSvc.StoreReport(context.WithValue(context.Background(), "userID", user4), QueueReport{
		FromTerminalID:      f.termA,
		ToTerminalID:        f.termB,
		ReportedWaitMinutes: intPtr(40),
	})
	require.NoError(t, err)

	estSupported, err := qSvc.GetEstimate(context.Background(), f.termA, f.termB)
	require.NoError(t, err)
	assert.Equal(t, EstimateStatusSupported, estSupported.Status)
	assert.Equal(t, 40, estSupported.CurrentWaitTime)

	routes3, err := tSvc.FindAlternativeRoutes(context.Background(), f.termA, f.termB, 3, gateFn)
	require.NoError(t, err)
	require.Len(t, routes3, 2)
	assert.Equal(t, 26, routes3[0].TotalTimeMinutes)
	assert.Equal(t, 0, routes3[0].TotalEstimatedWaitMinutes)
	assert.Equal(t, f.termC, routes3[0].Segments[0].ToTerminalID)
	assert.Equal(t, 55, routes3[1].TotalTimeMinutes)
	assert.Equal(t, 40, routes3[1].TotalEstimatedWaitMinutes)
}

type userAuthAdapter struct {
	repo userpkg.UserRepository
}

func (a *userAuthAdapter) GetUserByID(ctx context.Context, id uuid.UUID) (interface{}, error) {
	return a.repo.GetUserByID(ctx, id)
}
