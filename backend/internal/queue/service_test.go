package queue

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"taxi-connect/backend/internal/auth"
	"taxi-connect/backend/internal/terminals"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type atomicQueueRepo struct {
	mu      sync.Mutex
	reports []QueueReport
}

func (r *atomicQueueRepo) StoreReportWithCooldown(
	_ context.Context,
	report QueueReport,
	cooldown time.Duration,
) (uuid.UUID, error) {
	if report.UserID == nil || *report.UserID == uuid.Nil {
		return uuid.Nil, ErrUnauthenticated
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	if cooldown > 0 {
		cutoff := report.ReportedAt.Add(-cooldown)
		for i := len(r.reports) - 1; i >= 0; i-- {
			prev := r.reports[i]
			if prev.UserID != nil &&
				*prev.UserID == *report.UserID &&
				prev.FromTerminalID == report.FromTerminalID &&
				prev.ToTerminalID == report.ToTerminalID &&
				prev.ReportedAt.After(cutoff) {
				remaining := prev.ReportedAt.Add(cooldown).Sub(report.ReportedAt)
				seconds := int(remaining.Seconds())
				if remaining > time.Duration(seconds)*time.Second {
					seconds++
				}
				if seconds < 1 {
					seconds = 1
				}
				return uuid.Nil, &CooldownError{RetryAfterSeconds: seconds}
			}
		}
	}

	report.ID = uuid.New()
	r.reports = append(r.reports, report)
	return report.ID, nil
}

func (r *atomicQueueRepo) GetRecentReportsSince(
	_ context.Context,
	fromID, toID uuid.UUID,
	cutoff time.Time,
) ([]QueueReport, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	var out []QueueReport
	for _, rep := range r.reports {
		if rep.FromTerminalID == fromID &&
			rep.ToTerminalID == toID &&
			!rep.ReportedAt.Before(cutoff) {
			out = append(out, rep)
		}
	}
	return out, nil
}

type stubUserRepo struct {
	mu          sync.Mutex
	increments  map[uuid.UUID]int
	activeUsers map[uuid.UUID]bool
}

func (u *stubUserRepo) IncrementReportCount(_ context.Context, id uuid.UUID) error {
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.increments == nil {
		u.increments = make(map[uuid.UUID]int)
	}
	u.increments[id]++
	return nil
}

func (u *stubUserRepo) GetUserByID(_ context.Context, id uuid.UUID) (interface{}, error) {
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.activeUsers != nil && u.activeUsers[id] {
		return struct{}{}, nil
	}
	return nil, fmt.Errorf("user not found")
}

type stubTerminalRepo struct {
	terminals map[uuid.UUID]terminals.Terminal
	edges     map[string]bool
}

func (s *stubTerminalRepo) Create(context.Context, terminals.Terminal) (uuid.UUID, error) {
	return uuid.Nil, nil
}
func (s *stubTerminalRepo) GetByID(_ context.Context, id uuid.UUID) (*terminals.Terminal, error) {
	t, ok := s.terminals[id]
	if !ok {
		return nil, terminals.ErrTerminalNotFound
	}
	return &t, nil
}
func (s *stubTerminalRepo) GetByName(context.Context, string) (*terminals.Terminal, error) {
	return nil, nil
}
func (s *stubTerminalRepo) List(context.Context) ([]terminals.Terminal, error) { return nil, nil }
func (s *stubTerminalRepo) Update(context.Context, terminals.Terminal) error   { return nil }
func (s *stubTerminalRepo) Delete(context.Context, uuid.UUID) error            { return nil }
func (s *stubTerminalRepo) FindNearby(context.Context, float64, float64, float64) ([]terminals.Terminal, error) {
	return nil, nil
}
func (s *stubTerminalRepo) GetRouteEdges(context.Context) ([]terminals.RouteEdge, error) {
	return nil, nil
}
func (s *stubTerminalRepo) EdgeExists(_ context.Context, fromID, toID uuid.UUID) (bool, error) {
	return s.edges[fromID.String()+":"+toID.String()], nil
}

type recordingNotifier struct {
	mu      sync.Mutex
	updates []string
}

func (n *recordingNotifier) NotifyQueueUpdate(fromID, toID uuid.UUID) {
	n.mu.Lock()
	defer n.mu.Unlock()
	n.updates = append(n.updates, fromID.String()+":"+toID.String())
}

func intPtr(v int) *int       { return &v }
func strPtr(v string) *string { return &v }

func newTestFixture() (*QueueService, *atomicQueueRepo, *stubUserRepo, *stubTerminalRepo, *recordingNotifier, uuid.UUID, uuid.UUID, uuid.UUID) {
	megID := uuid.New()
	garID := uuid.New()
	boleID := uuid.New()
	userID := uuid.New()

	repo := &atomicQueueRepo{}
	userRepo := &stubUserRepo{activeUsers: map[uuid.UUID]bool{userID: true}}
	termRepo := &stubTerminalRepo{
		terminals: map[uuid.UUID]terminals.Terminal{
			megID:  {ID: megID, Name: "Megenagna"},
			garID:  {ID: garID, Name: "Garment"},
			boleID: {ID: boleID, Name: "Bole"},
		},
		edges: map[string]bool{
			megID.String() + ":" + garID.String():  true,
			garID.String() + ":" + megID.String():  true,
			megID.String() + ":" + boleID.String(): true,
		},
	}
	notifier := &recordingNotifier{}
	svc := NewQueueService(repo, userRepo, termRepo, notifier)
	return svc, repo, userRepo, termRepo, notifier, megID, garID, userID
}

func TestQueueService_StoreReport_ValidationCases(t *testing.T) {
	svc, repo, userRepo, _, _, megID, garID, userID := newTestFixture()
	boleID := uuid.Nil
	for id := range svc.termRepo.(*stubTerminalRepo).terminals {
		if id != megID && id != garID {
			boleID = id
		}
	}

	fixedTime := time.Date(2026, 12, 3, 12, 0, 0, 0, time.FixedZone("EAT", 3*3600))
	svc.now = func() time.Time { return fixedTime }

	t.Run("accepts crowd-level-only report and normalizes UTC timestamp", func(t *testing.T) {
		ctx := context.WithValue(context.Background(), "userID", userID)
		id, err := svc.StoreReport(ctx, QueueReport{
			FromTerminalID: megID,
			ToTerminalID:   garID,
			CrowdLevel:     strPtr(" Busy "),
			ReportedAt:     time.Date(2099, 1, 1, 0, 0, 0, 0, time.UTC),
		})
		require.NoError(t, err)
		require.NotEqual(t, uuid.Nil, id)
		require.Len(t, repo.reports, 1)
		stored := repo.reports[0]
		assert.Equal(t, id, stored.ID)
		assert.Equal(t, CrowdLevelBusy, *stored.CrowdLevel)
		assert.Equal(t, time.UTC, stored.ReportedAt.Location())
		assert.True(t, stored.ReportedAt.Equal(fixedTime.UTC()))
		assert.Equal(t, 1, userRepo.increments[userID])
	})

	t.Run("accepts valid wait-time report at boundary 0..90", func(t *testing.T) {
		otherUser := uuid.New()
		ctx := context.WithValue(context.Background(), "userID", otherUser)
		id, err := svc.StoreReport(ctx, QueueReport{
			FromTerminalID:      megID,
			ToTerminalID:        garID,
			ReportedWaitMinutes: intPtr(90),
		})
		require.NoError(t, err)
		require.NotEqual(t, uuid.Nil, id)
		assert.Equal(t, 90, *repo.reports[len(repo.reports)-1].ReportedWaitMinutes)
	})

	t.Run("accepts valid queue-length report at boundary 0..200 and 240-char note", func(t *testing.T) {
		otherUser := uuid.New()
		ctx := context.WithValue(context.Background(), "userID", otherUser)
		notes240 := strings.Repeat("a", 240)
		id, err := svc.StoreReport(ctx, QueueReport{
			FromTerminalID:      garID,
			ToTerminalID:        megID,
			ReportedQueueLength: intPtr(200),
			ReporterNotes:       "  " + notes240 + "  ",
		})
		require.NoError(t, err)
		require.NotEqual(t, uuid.Nil, id)
		stored := repo.reports[len(repo.reports)-1]
		assert.Equal(t, 200, *stored.ReportedQueueLength)
		assert.Len(t, stored.ReporterNotes, 240)
	})

	t.Run("rejects unauthenticated context", func(t *testing.T) {
		_, err := svc.StoreReport(context.Background(), QueueReport{
			FromTerminalID: megID,
			ToTerminalID:   garID,
			CrowdLevel:     strPtr(CrowdLevelLow),
		})
		assert.ErrorIs(t, err, ErrUnauthenticated)
	})

	t.Run("rejects missing all observations", func(t *testing.T) {
		ctx := context.WithValue(context.Background(), "userID", userID)
		_, err := svc.StoreReport(ctx, QueueReport{
			FromTerminalID: megID,
			ToTerminalID:   garID,
		})
		assert.ErrorIs(t, err, ErrInvalidReport)
	})

	t.Run("rejects invalid crowd level", func(t *testing.T) {
		ctx := context.WithValue(context.Background(), "userID", userID)
		_, err := svc.StoreReport(ctx, QueueReport{
			FromTerminalID: megID,
			ToTerminalID:   garID,
			CrowdLevel:     strPtr("overflowing"),
		})
		assert.ErrorIs(t, err, ErrInvalidReport)
	})

	t.Run("rejects negative and excessive wait times and queue lengths", func(t *testing.T) {
		ctx := context.WithValue(context.Background(), "userID", userID)

		_, err := svc.StoreReport(ctx, QueueReport{FromTerminalID: megID, ToTerminalID: garID, ReportedWaitMinutes: intPtr(-1)})
		assert.ErrorIs(t, err, ErrInvalidReport)

		_, err = svc.StoreReport(ctx, QueueReport{FromTerminalID: megID, ToTerminalID: garID, ReportedWaitMinutes: intPtr(91)})
		assert.ErrorIs(t, err, ErrInvalidReport)

		_, err = svc.StoreReport(ctx, QueueReport{FromTerminalID: megID, ToTerminalID: garID, ReportedQueueLength: intPtr(-1)})
		assert.ErrorIs(t, err, ErrInvalidReport)

		_, err = svc.StoreReport(ctx, QueueReport{FromTerminalID: megID, ToTerminalID: garID, ReportedQueueLength: intPtr(201)})
		assert.ErrorIs(t, err, ErrInvalidReport)
	})

	t.Run("rejects notes exceeding 240 characters", func(t *testing.T) {
		ctx := context.WithValue(context.Background(), "userID", userID)
		_, err := svc.StoreReport(ctx, QueueReport{
			FromTerminalID: megID,
			ToTerminalID:   garID,
			CrowdLevel:     strPtr(CrowdLevelLow),
			ReporterNotes:  strings.Repeat("x", 241),
		})
		assert.ErrorIs(t, err, ErrInvalidReport)
	})

	t.Run("accepts 240 Unicode runes including Amharic and emoji", func(t *testing.T) {
		unicodeUser := uuid.New()
		ctx := context.WithValue(context.Background(), "userID", unicodeUser)
		notes240Unicode := strings.Repeat("መ", 120) + strings.Repeat("🚕", 120)
		require.Greater(t, len(notes240Unicode), 240) // multi-byte UTF-8 exceeds 240 bytes

		id, err := svc.StoreReport(ctx, QueueReport{
			FromTerminalID: megID,
			ToTerminalID:   garID,
			CrowdLevel:     strPtr(CrowdLevelModerate),
			ReporterNotes:  notes240Unicode,
		})
		require.NoError(t, err)
		require.NotEqual(t, uuid.Nil, id)
		assert.Equal(t, notes240Unicode, repo.reports[len(repo.reports)-1].ReporterNotes)
	})

	t.Run("rejects 241 Unicode runes including Amharic and emoji", func(t *testing.T) {
		unicodeUser := uuid.New()
		ctx := context.WithValue(context.Background(), "userID", unicodeUser)
		notes241Unicode := strings.Repeat("ሰ", 121) + strings.Repeat("🚐", 120)

		_, err := svc.StoreReport(ctx, QueueReport{
			FromTerminalID: megID,
			ToTerminalID:   garID,
			CrowdLevel:     strPtr(CrowdLevelBusy),
			ReporterNotes:  notes241Unicode,
		})
		assert.ErrorIs(t, err, ErrInvalidReport)
	})

	t.Run("rejects nil UUIDs and identical terminals", func(t *testing.T) {
		ctx := context.WithValue(context.Background(), "userID", userID)

		_, err := svc.StoreReport(ctx, QueueReport{FromTerminalID: uuid.Nil, ToTerminalID: garID, CrowdLevel: strPtr(CrowdLevelLow)})
		assert.ErrorIs(t, err, ErrInvalidReport)

		_, err = svc.StoreReport(ctx, QueueReport{FromTerminalID: megID, ToTerminalID: megID, CrowdLevel: strPtr(CrowdLevelLow)})
		assert.ErrorIs(t, err, ErrSameTerminals)
	})

	t.Run("rejects missing terminal and valid terminals with no directed edge", func(t *testing.T) {
		ctx := context.WithValue(context.Background(), "userID", userID)

		_, err := svc.StoreReport(ctx, QueueReport{
			FromTerminalID: uuid.New(),
			ToTerminalID:   garID,
			CrowdLevel:     strPtr(CrowdLevelLow),
		})
		assert.ErrorIs(t, err, ErrTerminalNotFound)

		// Bole -> Garment has two valid terminals, but no directed edge in termRepo.edges.
		_, err = svc.StoreReport(ctx, QueueReport{
			FromTerminalID: boleID,
			ToTerminalID:   garID,
			CrowdLevel:     strPtr(CrowdLevelLow),
		})
		assert.ErrorIs(t, err, ErrRouteEdgeNotFound)
	})
}

func TestQueueService_StoreReport_CooldownAndConcurrency(t *testing.T) {
	svc, repo, _, _, _, megID, garID, userID := newTestFixture()

	currentTime := time.Date(2026, 12, 3, 12, 0, 0, 0, time.UTC)
	var timeMu sync.Mutex
	svc.now = func() time.Time {
		timeMu.Lock()
		defer timeMu.Unlock()
		return currentTime
	}

	ctxUser1 := context.WithValue(context.Background(), "userID", userID)

	// First submission succeeds.
	_, err := svc.StoreReport(ctxUser1, QueueReport{
		FromTerminalID: megID,
		ToTerminalID:   garID,
		CrowdLevel:     strPtr(CrowdLevelModerate),
	})
	require.NoError(t, err)

	// Same user + same corridor 90s later hits cooldown with ~210s retry_after.
	timeMu.Lock()
	currentTime = currentTime.Add(90 * time.Second)
	timeMu.Unlock()

	_, err = svc.StoreReport(ctxUser1, QueueReport{
		FromTerminalID: megID,
		ToTerminalID:   garID,
		CrowdLevel:     strPtr(CrowdLevelBusy),
	})
	var cooldownErr *CooldownError
	require.ErrorAs(t, err, &cooldownErr)
	assert.Equal(t, 210, cooldownErr.RetryAfterSeconds)

	// Same user on reverse corridor Garment -> Megenagna has an independent cooldown.
	_, err = svc.StoreReport(ctxUser1, QueueReport{
		FromTerminalID: garID,
		ToTerminalID:   megID,
		CrowdLevel:     strPtr(CrowdLevelLow),
	})
	require.NoError(t, err)

	// Different user on Megenagna -> Garment is allowed during user1's cooldown.
	ctxUser2 := context.WithValue(context.Background(), "userID", uuid.New())
	_, err = svc.StoreReport(ctxUser2, QueueReport{
		FromTerminalID: megID,
		ToTerminalID:   garID,
		CrowdLevel:     strPtr(CrowdLevelVeryBusy),
	})
	require.NoError(t, err)

	// After full 5 minutes elapse, user1 can report again.
	timeMu.Lock()
	currentTime = currentTime.Add(4 * time.Minute)
	timeMu.Unlock()
	_, err = svc.StoreReport(ctxUser1, QueueReport{
		FromTerminalID: megID,
		ToTerminalID:   garID,
		CrowdLevel:     strPtr(CrowdLevelLow),
	})
	require.NoError(t, err)

	// Concurrent burst from user3 on Megenagna -> Garment: exactly 1 succeeds, 9 get CooldownError.
	user3 := uuid.New()
	ctxUser3 := context.WithValue(context.Background(), "userID", user3)
	const workers = 10
	var wg sync.WaitGroup
	errs := make(chan error, workers)

	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, callErr := svc.StoreReport(ctxUser3, QueueReport{
				FromTerminalID: megID,
				ToTerminalID:   garID,
				CrowdLevel:     strPtr(CrowdLevelBusy),
			})
			errs <- callErr
		}()
	}
	wg.Wait()
	close(errs)

	successCount := 0
	cooldownCount := 0
	for callErr := range errs {
		if callErr == nil {
			successCount++
			continue
		}
		var ce *CooldownError
		if assert.ErrorAs(t, callErr, &ce) {
			cooldownCount++
		}
	}
	assert.Equal(t, 1, successCount)
	assert.Equal(t, workers-1, cooldownCount)
	assert.Len(t, repo.reports, 5)
}

func TestQueueService_StoreReport_ExactCooldownBoundary(t *testing.T) {
	svc, repo, _, _, _, megID, garID, userID := newTestFixture()
	baseTime := time.Date(2026, 12, 3, 12, 0, 0, 0, time.UTC)
	now := baseTime
	svc.now = func() time.Time { return now }

	ctx := context.WithValue(context.Background(), "userID", userID)

	// Initial report at 12:00:00Z succeeds.
	_, err := svc.StoreReport(ctx, QueueReport{
		FromTerminalID: megID,
		ToTerminalID:   garID,
		CrowdLevel:     strPtr(CrowdLevelLow),
	})
	require.NoError(t, err)

	// 4m59s later (1s inside the 5-minute window): rejected with retry_after_seconds=1.
	now = baseTime.Add(ReportCooldown - time.Second)
	_, err = svc.StoreReport(ctx, QueueReport{
		FromTerminalID: megID,
		ToTerminalID:   garID,
		CrowdLevel:     strPtr(CrowdLevelBusy),
	})
	var ce1 *CooldownError
	require.ErrorAs(t, err, &ce1)
	assert.Equal(t, 1, ce1.RetryAfterSeconds)

	// 4m59.9s later (100ms inside window): rejected and ceiling rounds up to 1s.
	now = baseTime.Add(ReportCooldown - 100*time.Millisecond)
	_, err = svc.StoreReport(ctx, QueueReport{
		FromTerminalID: megID,
		ToTerminalID:   garID,
		CrowdLevel:     strPtr(CrowdLevelBusy),
	})
	var ce2 *CooldownError
	require.ErrorAs(t, err, &ce2)
	assert.Equal(t, 1, ce2.RetryAfterSeconds)

	// Exactly 5m00s later: cooldown expired, new report allowed.
	now = baseTime.Add(ReportCooldown)
	_, err = svc.StoreReport(ctx, QueueReport{
		FromTerminalID: megID,
		ToTerminalID:   garID,
		CrowdLevel:     strPtr(CrowdLevelModerate),
	})
	require.NoError(t, err)
	assert.Len(t, repo.reports, 2)
}

func TestQueueHandler_StoreReportHandler_HTTPAndAuth(t *testing.T) {
	svc, repo, userRepo, _, _, megID, garID, userID := newTestFixture()
	handler := NewQueueHandler(svc, NewConnectionManager())

	now := time.Date(2026, 12, 3, 12, 0, 0, 0, time.UTC)
	svc.now = func() time.Time { return now }

	jwtMiddleware := auth.JWTMiddleware(userRepo, []byte("test-secret"))
	protected := jwtMiddleware(http.HandlerFunc(handler.StoreReportHandler))

	t.Run("rejects unauthenticated request via JWTMiddleware with 401", func(t *testing.T) {
		body := fmt.Sprintf(`{"from_terminal_id":"%s","to_terminal_id":"%s","crowd_level":"busy"}`, megID, garID)
		req := httptest.NewRequest(http.MethodPost, "/queue/report", bytes.NewBufferString(body))
		rec := httptest.NewRecorder()

		protected.ServeHTTP(rec, req)
		assert.Equal(t, http.StatusUnauthorized, rec.Code)
	})

	t.Run("rejects invalid terminal UUID JSON with 400", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/queue/report", bytes.NewBufferString(`{"from_terminal_id":"not-a-uuid","to_terminal_id":"`+garID.String()+`","crowd_level":"low"}`))
		req = req.WithContext(context.WithValue(req.Context(), "userID", userID))
		rec := httptest.NewRecorder()

		handler.StoreReportHandler(rec, req)
		assert.Equal(t, http.StatusBadRequest, rec.Code)
	})

	t.Run("stores valid report ignoring client reported_at, then returns 429 JSON with retry_after_seconds", func(t *testing.T) {
		payload := fmt.Sprintf(
			`{"from_terminal_id":"%s","to_terminal_id":"%s","crowd_level":"busy","reported_at":"2020-01-01T00:00:00Z"}`,
			megID, garID,
		)

		req1 := httptest.NewRequest(http.MethodPost, "/queue/report", bytes.NewBufferString(payload))
		req1 = req1.WithContext(context.WithValue(req1.Context(), "userID", userID))
		rec1 := httptest.NewRecorder()

		handler.StoreReportHandler(rec1, req1)
		require.Equal(t, http.StatusCreated, rec1.Code)

		var createdResp struct {
			ID uuid.UUID `json:"id"`
		}
		require.NoError(t, json.Unmarshal(rec1.Body.Bytes(), &createdResp))
		assert.NotEqual(t, uuid.Nil, createdResp.ID)
		require.Len(t, repo.reports, 1)
		assert.True(t, repo.reports[0].ReportedAt.Equal(now))

		now = now.Add(45 * time.Second)
		req2 := httptest.NewRequest(http.MethodPost, "/queue/report", bytes.NewBufferString(payload))
		req2 = req2.WithContext(context.WithValue(req2.Context(), "userID", userID))
		rec2 := httptest.NewRecorder()

		handler.StoreReportHandler(rec2, req2)
		require.Equal(t, http.StatusTooManyRequests, rec2.Code)
		assert.Equal(t, "255", rec2.Header().Get("Retry-After"))

		var cooldownResp struct {
			Error             string `json:"error"`
			RetryAfterSeconds int    `json:"retry_after_seconds"`
		}
		require.NoError(t, json.Unmarshal(rec2.Body.Bytes(), &cooldownResp))
		assert.Equal(t, 255, cooldownResp.RetryAfterSeconds)
		assert.NotEmpty(t, cooldownResp.Error)
	})
}

func TestQueueService_GetEstimate_DeduplicationAnonymousAndDecay(t *testing.T) {
	svc, repo, _, _, _, megID, garID, user1 := newTestFixture()
	baseNow := time.Date(2026, 12, 3, 14, 0, 0, 0, time.UTC)
	svc.now = func() time.Time { return baseNow }

	user2 := uuid.New()
	user3 := uuid.New()

	t.Run("deduplicates same user keeping latest report without inflating confidence", func(t *testing.T) {
		repo.reports = []QueueReport{
			{
				ID:                  uuid.New(),
				FromTerminalID:      megID,
				ToTerminalID:        garID,
				UserID:              &user1,
				ReportedWaitMinutes: intPtr(30),
				ReportedAt:          baseNow.Add(-15 * time.Minute),
			},
			{
				ID:                  uuid.New(),
				FromTerminalID:      megID,
				ToTerminalID:        garID,
				UserID:              &user1,
				ReportedWaitMinutes: intPtr(12),
				ReportedAt:          baseNow.Add(-9 * time.Minute),
			},
			{
				ID:                  uuid.New(),
				FromTerminalID:      megID,
				ToTerminalID:        garID,
				UserID:              &user1,
				ReportedWaitMinutes: intPtr(14),
				ReportedAt:          baseNow.Add(-2 * time.Minute),
			},
		}

		est, err := svc.GetEstimate(context.Background(), megID, garID)
		require.NoError(t, err)
		assert.Equal(t, EstimateStatusInsufficient, est.Status)
		assert.Equal(t, 1, est.DistinctReporters)
		assert.Equal(t, 1, est.WaitReportCount)
		assert.Equal(t, 14, est.CurrentWaitTime)
		assert.Less(t, float64(est.ConfidenceScore), 0.35)

		// Fewer than 3 distinct reporters must not pass supported route gating.
		_, _, gateErr := svc.GetSupportedWaitEstimate(context.Background(), megID, garID)
		assert.ErrorIs(t, gateErr, ErrNoRecentData)
	})

	t.Run("anonymous reports with nil UserID stay unmerged for summary but never count as DistinctReporters or supported", func(t *testing.T) {
		repo.reports = []QueueReport{
			{
				ID:                  uuid.New(),
				FromTerminalID:      megID,
				ToTerminalID:        garID,
				UserID:              nil,
				ReportedWaitMinutes: intPtr(10),
				ReportedAt:          baseNow.Add(-1 * time.Minute),
			},
			{
				ID:                  uuid.New(),
				FromTerminalID:      megID,
				ToTerminalID:        garID,
				UserID:              nil,
				ReportedWaitMinutes: intPtr(11),
				ReportedAt:          baseNow.Add(-2 * time.Minute),
			},
			{
				ID:                  uuid.New(),
				FromTerminalID:      megID,
				ToTerminalID:        garID,
				UserID:              nil,
				ReportedWaitMinutes: intPtr(12),
				ReportedAt:          baseNow.Add(-2 * time.Minute),
			},
		}

		est, err := svc.GetEstimate(context.Background(), megID, garID)
		require.NoError(t, err)
		assert.Equal(t, 3, est.ReportedCount)
		assert.Equal(t, 0, est.DistinctReporters)
		assert.Equal(t, 0, est.WaitReportCount)
		assert.Equal(t, 11, est.CurrentWaitTime)
		assert.Equal(t, float32(0), est.ConfidenceScore)
		assert.Equal(t, EstimateStatusInsufficient, est.Status)

		_, _, gateErr := svc.GetSupportedWaitEstimate(context.Background(), megID, garID)
		assert.ErrorIs(t, gateErr, ErrNoRecentData)
	})

	t.Run("7-minute half-life decay and exact 20-minute boundary with clock clamping", func(t *testing.T) {
		// One report at age 0 (weight 1.0, wait 10) and one at exact 7m half-life (weight 0.5, wait 25):
		// weighted mean = (10*1.0 + 25*0.5) / 1.5 = 15.0.
		// Plus a future clock-skewed report clamped to age=0 and an expired >20m report ignored.
		repo.reports = []QueueReport{
			{
				ID:                  uuid.New(),
				FromTerminalID:      megID,
				ToTerminalID:        garID,
				UserID:              &user1,
				ReportedWaitMinutes: intPtr(10),
				ReportedAt:          baseNow.Add(30 * time.Second), // slightly ahead -> clamped to age 0, weight 1.0
			},
			{
				ID:                  uuid.New(),
				FromTerminalID:      megID,
				ToTerminalID:        garID,
				UserID:              &user2,
				ReportedWaitMinutes: intPtr(25),
				ReportedAt:          baseNow.Add(-7 * time.Minute), // half-life -> weight 0.5
			},
			{
				ID:                  uuid.New(),
				FromTerminalID:      megID,
				ToTerminalID:        garID,
				UserID:              &user3,
				ReportedWaitMinutes: intPtr(60),
				ReportedAt:          baseNow.Add(-20*time.Minute - time.Second), // expired
			},
		}

		est, err := svc.GetEstimate(context.Background(), megID, garID)
		require.NoError(t, err)
		assert.Equal(t, 2, est.DistinctReporters)
		assert.Equal(t, 2, est.WaitReportCount)
		assert.Equal(t, 15, est.CurrentWaitTime)
		// 2 distinct reporters must be low_confidence and rejected for route gating.
		assert.Equal(t, EstimateStatusLowConfidence, est.Status)
		_, _, gateErr := svc.GetSupportedWaitEstimate(context.Background(), megID, garID)
		assert.ErrorIs(t, gateErr, ErrNoRecentData)

		// Exactly 20m00s old report IS included at the boundary.
		repo.reports = []QueueReport{
			{
				ID:                  uuid.New(),
				FromTerminalID:      megID,
				ToTerminalID:        garID,
				UserID:              &user1,
				ReportedWaitMinutes: intPtr(12),
				ReportedAt:          baseNow.Add(-EstimateWindow),
			},
		}
		estBoundary, err := svc.GetEstimate(context.Background(), megID, garID)
		require.NoError(t, err)
		assert.Equal(t, 1, estBoundary.DistinctReporters)
		assert.Equal(t, 12, estBoundary.CurrentWaitTime)
	})
}

func TestQueueService_GetEstimate_OutliersConflictsCrowdAndSupported(t *testing.T) {
	svc, repo, _, _, _, megID, garID, u1 := newTestFixture()
	baseNow := time.Date(2026, 12, 3, 15, 0, 0, 0, time.UTC)
	svc.now = func() time.Time { return baseNow }
	u2, u3, u4 := uuid.New(), uuid.New(), uuid.New()

	t.Run("MAD outlier detection with zero MAD preserves 10-minute floor and rejects extreme spike", func(t *testing.T) {
		repo.reports = []QueueReport{
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: &u1, ReportedWaitMinutes: intPtr(10), ReportedAt: baseNow.Add(-1 * time.Minute)},
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: &u2, ReportedWaitMinutes: intPtr(10), ReportedAt: baseNow.Add(-2 * time.Minute)},
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: &u3, ReportedWaitMinutes: intPtr(10), ReportedAt: baseNow.Add(-3 * time.Minute)},
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: &u4, ReportedWaitMinutes: intPtr(75), ReportedAt: baseNow.Add(-1 * time.Minute)},
		}

		est, err := svc.GetEstimate(context.Background(), megID, garID)
		require.NoError(t, err)
		assert.Equal(t, 10, est.CurrentWaitTime)
		assert.Equal(t, EstimateStatusSupported, est.Status)
		wait, conf, err := svc.GetSupportedWaitEstimate(context.Background(), megID, garID)
		require.NoError(t, err)
		assert.Equal(t, 10, wait)
		assert.GreaterOrEqual(t, conf, float32(MinSupportedConfidence))
	})

	t.Run("three conflicting reports do not become supported", func(t *testing.T) {
		repo.reports = []QueueReport{
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: &u1, ReportedWaitMinutes: intPtr(2), ReportedAt: baseNow.Add(-1 * time.Minute)},
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: &u2, ReportedWaitMinutes: intPtr(20), ReportedAt: baseNow.Add(-1 * time.Minute)},
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: &u3, ReportedWaitMinutes: intPtr(45), ReportedAt: baseNow.Add(-1 * time.Minute)},
		}

		est, err := svc.GetEstimate(context.Background(), megID, garID)
		require.NoError(t, err)
		assert.Equal(t, EstimateStatusLowConfidence, est.Status)
		_, _, gateErr := svc.GetSupportedWaitEstimate(context.Background(), megID, garID)
		assert.ErrorIs(t, gateErr, ErrNoRecentData)
	})

	t.Run("three stale agreeing reports stay low_confidence due to freshness threshold", func(t *testing.T) {
		repo.reports = []QueueReport{
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: &u1, ReportedWaitMinutes: intPtr(12), ReportedAt: baseNow.Add(-14 * time.Minute)},
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: &u2, ReportedWaitMinutes: intPtr(12), ReportedAt: baseNow.Add(-15 * time.Minute)},
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: &u3, ReportedWaitMinutes: intPtr(13), ReportedAt: baseNow.Add(-16 * time.Minute)},
		}

		est, err := svc.GetEstimate(context.Background(), megID, garID)
		require.NoError(t, err)
		assert.Equal(t, EstimateStatusLowConfidence, est.Status)
		_, _, gateErr := svc.GetSupportedWaitEstimate(context.Background(), megID, garID)
		assert.ErrorIs(t, gateErr, ErrNoRecentData)
	})

	t.Run("crowd-only and queue-length-only reports summarize separately without fabricating wait time", func(t *testing.T) {
		repo.reports = []QueueReport{
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: &u1, CrowdLevel: strPtr(CrowdLevelBusy), ReportedAt: baseNow.Add(-1 * time.Minute)},
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: &u2, CrowdLevel: strPtr(CrowdLevelBusy), ReportedQueueLength: intPtr(18), ReportedAt: baseNow.Add(-2 * time.Minute)},
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: &u3, ReportedQueueLength: intPtr(22), ReportedAt: baseNow.Add(-2 * time.Minute)},
		}

		est, err := svc.GetEstimate(context.Background(), megID, garID)
		require.NoError(t, err)
		assert.Equal(t, EstimateStatusInsufficient, est.Status)
		assert.Equal(t, 0, est.CurrentWaitTime)
		assert.Equal(t, float32(0), est.ConfidenceScore)
		assert.Equal(t, 3, est.DistinctReporters)
		assert.Equal(t, 0, est.WaitReportCount)
		require.NotNil(t, est.DominantCrowdLevel)
		assert.Equal(t, CrowdLevelBusy, *est.DominantCrowdLevel)
		require.NotNil(t, est.AverageQueueLength)
		assert.Equal(t, 20, *est.AverageQueueLength)

		_, _, gateErr := svc.GetSupportedWaitEstimate(context.Background(), megID, garID)
		assert.ErrorIs(t, gateErr, ErrNoRecentData)
	})

	t.Run("GetEstimateHandler returns explicit no_data payload when repository is empty", func(t *testing.T) {
		repo.reports = nil
		handler := NewQueueHandler(svc, NewConnectionManager())
		req := httptest.NewRequest(http.MethodGet, fmt.Sprintf("/queue/estimate?from=%s&to=%s", megID, garID), nil)
		rec := httptest.NewRecorder()
		handler.GetEstimateHandler(rec, req)

		require.Equal(t, http.StatusOK, rec.Code)
		var resp map[string]interface{}
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
		assert.Equal(t, EstimateStatusNoData, resp["status"])
		assert.Equal(t, float64(0), resp["distinct_reporters"])
	})
}

func TestQueueService_AnonymousReportGatingAndRoutingRegression(t *testing.T) {
	svc, repo, _, termRepo, _, megID, garID, u1 := newTestFixture()
	baseNow := time.Date(2026, 12, 3, 15, 30, 0, 0, time.UTC)
	svc.now = func() time.Time { return baseNow }
	u2, u3 := uuid.New(), uuid.New()

	t.Run("two authenticated wait users plus multiple anonymous wait reports cannot reach supported or inflate sample factor", func(t *testing.T) {
		repo.reports = []QueueReport{
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: &u1, ReportedWaitMinutes: intPtr(10), ReportedAt: baseNow.Add(-1 * time.Minute)},
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: &u2, ReportedWaitMinutes: intPtr(11), ReportedAt: baseNow.Add(-1 * time.Minute)},
		}
		estAuthOnly, err := svc.GetEstimate(context.Background(), megID, garID)
		require.NoError(t, err)
		assert.Equal(t, EstimateStatusLowConfidence, estAuthOnly.Status)
		assert.Equal(t, 2, estAuthOnly.DistinctReporters)

		// Add 4 agreeing fresh anonymous reports: must NOT change Status, DistinctReporters, or ConfidenceScore.
		repo.reports = append(repo.reports,
			QueueReport{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: nil, ReportedWaitMinutes: intPtr(10), ReportedAt: baseNow.Add(-1 * time.Minute)},
			QueueReport{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: nil, ReportedWaitMinutes: intPtr(10), ReportedAt: baseNow.Add(-1 * time.Minute)},
			QueueReport{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: nil, ReportedWaitMinutes: intPtr(11), ReportedAt: baseNow.Add(-1 * time.Minute)},
			QueueReport{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: nil, ReportedWaitMinutes: intPtr(12), ReportedAt: baseNow.Add(-1 * time.Minute)},
		)

		estWithAnon, err := svc.GetEstimate(context.Background(), megID, garID)
		require.NoError(t, err)
		assert.Equal(t, EstimateStatusLowConfidence, estWithAnon.Status)
		assert.Equal(t, 2, estWithAnon.DistinctReporters)
		assert.Equal(t, 2, estWithAnon.WaitReportCount)
		assert.Equal(t, 6, estWithAnon.ReportedCount)
		assert.Equal(t, estAuthOnly.ConfidenceScore, estWithAnon.ConfidenceScore)

		_, _, gateErr := svc.GetSupportedWaitEstimate(context.Background(), megID, garID)
		assert.ErrorIs(t, gateErr, ErrNoRecentData)
	})

	t.Run("anonymous crowd-level and queue-length observations do not inflate reporter confidence", func(t *testing.T) {
		repo.reports = []QueueReport{
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: &u1, ReportedWaitMinutes: intPtr(12), ReportedAt: baseNow.Add(-1 * time.Minute)},
		}
		estSingle, err := svc.GetEstimate(context.Background(), megID, garID)
		require.NoError(t, err)

		repo.reports = append(repo.reports,
			QueueReport{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: nil, CrowdLevel: strPtr(CrowdLevelBusy), ReportedAt: baseNow.Add(-1 * time.Minute)},
			QueueReport{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: nil, CrowdLevel: strPtr(CrowdLevelBusy), ReportedQueueLength: intPtr(24), ReportedAt: baseNow.Add(-1 * time.Minute)},
			QueueReport{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: nil, ReportedQueueLength: intPtr(26), ReportedAt: baseNow.Add(-1 * time.Minute)},
		)
		estWithAnonCrowd, err := svc.GetEstimate(context.Background(), megID, garID)
		require.NoError(t, err)
		assert.Equal(t, 1, estWithAnonCrowd.DistinctReporters)
		assert.Equal(t, 4, estWithAnonCrowd.ReportedCount)
		assert.Equal(t, EstimateStatusInsufficient, estWithAnonCrowd.Status)
		assert.Equal(t, estSingle.ConfidenceScore, estWithAnonCrowd.ConfidenceScore)
		require.NotNil(t, estWithAnonCrowd.DominantCrowdLevel)
		assert.Equal(t, CrowdLevelBusy, *estWithAnonCrowd.DominantCrowdLevel)
		require.NotNil(t, estWithAnonCrowd.AverageQueueLength)
		assert.Equal(t, 25, *estWithAnonCrowd.AverageQueueLength)
	})

	t.Run("three distinct authenticated users reach supported and route ranking ignores anonymous-only delays", func(t *testing.T) {
		var boleID uuid.UUID
		for id := range termRepo.terminals {
			if id != megID && id != garID {
				boleID = id
			}
		}

		routingRepo := &routingTestTerminalRepo{
			terminals: termRepo.terminals,
			edges: []terminals.RouteEdge{
				{FromTerminalID: megID, ToTerminalID: garID, TravelTimeMinutes: 15},
				{FromTerminalID: megID, ToTerminalID: boleID, TravelTimeMinutes: 10},
				{FromTerminalID: boleID, ToTerminalID: garID, TravelTimeMinutes: 12},
			},
		}
		tSvc := terminals.NewTerminalService(routingRepo)
		gateFn := func(from, to uuid.UUID) (int, float32, error) {
			return svc.GetSupportedWaitEstimate(context.Background(), from, to)
		}

		// Anonymous-only heavy delay on Megenagna -> Garment must leave direct 15m route ranked #1.
		repo.reports = []QueueReport{
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: nil, ReportedWaitMinutes: intPtr(45), ReportedAt: baseNow.Add(-1 * time.Minute)},
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: nil, ReportedWaitMinutes: intPtr(45), ReportedAt: baseNow.Add(-1 * time.Minute)},
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: nil, ReportedWaitMinutes: intPtr(45), ReportedAt: baseNow.Add(-1 * time.Minute)},
		}

		routesAnon, err := tSvc.FindAlternativeRoutes(context.Background(), megID, garID, 3, gateFn)
		require.NoError(t, err)
		require.Len(t, routesAnon, 2)
		assert.Equal(t, 15, routesAnon[0].TotalTimeMinutes)
		assert.Equal(t, 0, routesAnon[0].TotalEstimatedWaitMinutes)

		// Now 3 distinct authenticated users agree on 10m wait on Megenagna -> Garment (while Megenagna -> Bole has 0).
		repo.reports = []QueueReport{
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: &u1, ReportedWaitMinutes: intPtr(10), ReportedAt: baseNow.Add(-1 * time.Minute)},
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: &u2, ReportedWaitMinutes: intPtr(10), ReportedAt: baseNow.Add(-2 * time.Minute)},
			{ID: uuid.New(), FromTerminalID: megID, ToTerminalID: garID, UserID: &u3, ReportedWaitMinutes: intPtr(11), ReportedAt: baseNow.Add(-2 * time.Minute)},
		}
		estSupported, err := svc.GetEstimate(context.Background(), megID, garID)
		require.NoError(t, err)
		assert.Equal(t, EstimateStatusSupported, estSupported.Status)
		assert.Equal(t, 3, estSupported.DistinctReporters)

		routesAuth, err := tSvc.FindAlternativeRoutes(context.Background(), megID, garID, 3, gateFn)
		require.NoError(t, err)
		require.Len(t, routesAuth, 2)
		// Bole 2-hop (22m) beats direct (15m + 10m supported wait = 25m).
		assert.Equal(t, 22, routesAuth[0].TotalTimeMinutes)
		assert.Equal(t, 25, routesAuth[1].TotalTimeMinutes)
		assert.Equal(t, 10, routesAuth[1].TotalEstimatedWaitMinutes)
	})
}

type routingTestTerminalRepo struct {
	terminals map[uuid.UUID]terminals.Terminal
	edges     []terminals.RouteEdge
}

func (r *routingTestTerminalRepo) Create(context.Context, terminals.Terminal) (uuid.UUID, error) {
	return uuid.Nil, nil
}
func (r *routingTestTerminalRepo) GetByID(_ context.Context, id uuid.UUID) (*terminals.Terminal, error) {
	t, ok := r.terminals[id]
	if !ok {
		return nil, terminals.ErrTerminalNotFound
	}
	return &t, nil
}
func (r *routingTestTerminalRepo) GetByName(context.Context, string) (*terminals.Terminal, error) {
	return nil, nil
}
func (r *routingTestTerminalRepo) List(context.Context) ([]terminals.Terminal, error) {
	return nil, nil
}
func (r *routingTestTerminalRepo) Update(context.Context, terminals.Terminal) error { return nil }
func (r *routingTestTerminalRepo) Delete(context.Context, uuid.UUID) error          { return nil }
func (r *routingTestTerminalRepo) FindNearby(context.Context, float64, float64, float64) ([]terminals.Terminal, error) {
	return nil, nil
}
func (r *routingTestTerminalRepo) GetRouteEdges(context.Context) ([]terminals.RouteEdge, error) {
	return r.edges, nil
}
func (r *routingTestTerminalRepo) EdgeExists(_ context.Context, fromID, toID uuid.UUID) (bool, error) {
	for _, e := range r.edges {
		if e.FromTerminalID == fromID && e.ToTerminalID == toID {
			return true, nil
		}
	}
	return false, nil
}
