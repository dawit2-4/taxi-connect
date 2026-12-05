package main

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"taxi-connect/backend/internal/queue"
	"taxi-connect/backend/internal/terminals"
	userpkg "taxi-connect/backend/internal/user"
)

type inMemoryUserRepo struct {
	mu    sync.RWMutex
	users map[uuid.UUID]userpkg.User
}

func newInMemoryUserRepo() *inMemoryUserRepo {
	return &inMemoryUserRepo{users: make(map[uuid.UUID]userpkg.User)}
}

func (r *inMemoryUserRepo) CreateUser(_ context.Context, u userpkg.User) (uuid.UUID, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, existing := range r.users {
		if existing.Email == u.Email {
			return uuid.Nil, userpkg.ErrUserAlreadyExists
		}
	}
	u.ID = uuid.New()
	r.users[u.ID] = u
	return u.ID, nil
}

func (r *inMemoryUserRepo) GetUserByID(_ context.Context, id uuid.UUID) (*userpkg.User, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	u, ok := r.users[id]
	if !ok {
		return nil, userpkg.ErrUserNotFound
	}
	copyUser := u
	return &copyUser, nil
}

func (r *inMemoryUserRepo) GetUserByEmail(_ context.Context, email string) (*userpkg.User, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	for _, u := range r.users {
		if u.Email == email {
			copyUser := u
			return &copyUser, nil
		}
	}
	return nil, userpkg.ErrUserNotFound
}

func (r *inMemoryUserRepo) UpdateUser(_ context.Context, u userpkg.User) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.users[u.ID]; !ok {
		return userpkg.ErrUserNotFound
	}
	r.users[u.ID] = u
	return nil
}

func (r *inMemoryUserRepo) DeleteUser(_ context.Context, id uuid.UUID) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.users, id)
	return nil
}

func (r *inMemoryUserRepo) ListUsers(_ context.Context, _, _ int) ([]userpkg.User, error) {
	return nil, nil
}

func (r *inMemoryUserRepo) GetUserReputation(_ context.Context, id uuid.UUID) (float64, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	u, ok := r.users[id]
	if !ok {
		return 0, userpkg.ErrUserNotFound
	}
	return u.ReputationScore, nil
}

func (r *inMemoryUserRepo) IncrementReportCount(_ context.Context, id uuid.UUID) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	u, ok := r.users[id]
	if !ok {
		return userpkg.ErrUserNotFound
	}
	u.ReportCount++
	r.users[id] = u
	return nil
}

type stubQueueRepo struct{}

func (s *stubQueueRepo) StoreReportWithCooldown(_ context.Context, _ queue.QueueReport, _ time.Duration) (uuid.UUID, error) {
	return uuid.New(), nil
}

func (s *stubQueueRepo) GetRecentReportsSince(_ context.Context, _, _ uuid.UUID, _ time.Time) ([]queue.QueueReport, error) {
	return nil, nil
}

type stubTerminalRepo struct {
	ids map[uuid.UUID]terminals.Terminal
}

func (s *stubTerminalRepo) Create(context.Context, terminals.Terminal) (uuid.UUID, error) {
	return uuid.Nil, nil
}
func (s *stubTerminalRepo) GetByID(_ context.Context, id uuid.UUID) (*terminals.Terminal, error) {
	t, ok := s.ids[id]
	if !ok {
		return nil, terminals.ErrTerminalNotFound
	}
	return &t, nil
}
func (s *stubTerminalRepo) GetByName(context.Context, string) (*terminals.Terminal, error) {
	return nil, terminals.ErrTerminalNotFound
}
func (s *stubTerminalRepo) List(context.Context) ([]terminals.Terminal, error) { return nil, nil }
func (s *stubTerminalRepo) Update(context.Context, terminals.Terminal) error  { return nil }
func (s *stubTerminalRepo) Delete(context.Context, uuid.UUID) error           { return nil }
func (s *stubTerminalRepo) FindNearby(context.Context, float64, float64, float64) ([]terminals.Terminal, error) {
	return nil, nil
}
func (s *stubTerminalRepo) GetRouteEdges(context.Context) ([]terminals.RouteEdge, error) {
	return nil, nil
}
func (s *stubTerminalRepo) EdgeExists(_ context.Context, fromID, toID uuid.UUID) (bool, error) {
	_, okFrom := s.ids[fromID]
	_, okTo := s.ids[toID]
	return okFrom && okTo && fromID != toID, nil
}

func TestAuthRoutesAndQueueReportProtection(t *testing.T) {
	userRepo := newInMemoryUserRepo()
	userSvc := userpkg.NewUserService(userRepo)

	fromID := uuid.New()
	toID := uuid.New()
	termRepo := &stubTerminalRepo{
		ids: map[uuid.UUID]terminals.Terminal{
			fromID: {ID: fromID, Name: "Megenagna"},
			toID:   {ID: toID, Name: "Bole"},
		},
	}
	termSvc := terminals.NewTerminalService(termRepo)
	termHandler := terminals.NewTerminalHandler(termSvc, nil)

	cm := queue.NewConnectionManager()
	qSvc := queue.NewQueueService(&stubQueueRepo{}, userRepo, termRepo, &queue.SimpleQueueNotifier{ConnMgr: cm})
	qHandler := queue.NewQueueHandler(qSvc, cm)

	jwtSecret := []byte("unit-test-jwt-secret-key-at-least-32-bytes")
	mux := newRouter(termHandler, qHandler, userSvc, userRepo, jwtSecret)

	// 1. Register without auth succeeds and does not leak password.
	regBody := `{"email":"commuter@example.com","password":"supersecretpassword"}`
	req := httptest.NewRequest(http.MethodPost, "/auth/register", bytes.NewBufferString(regBody))
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	require.Equal(t, http.StatusCreated, rec.Code)
	assert.NotContains(t, rec.Body.String(), "supersecretpassword")
	assert.NotContains(t, rec.Body.String(), "password")

	var regResp map[string]string
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &regResp))
	registeredID := regResp["id"]
	require.NotEmpty(t, registeredID)

	// Duplicate registration returns 409 Conflict.
	reqDup := httptest.NewRequest(http.MethodPost, "/auth/register", bytes.NewBufferString(regBody))
	recDup := httptest.NewRecorder()
	mux.ServeHTTP(recDup, reqDup)
	assert.Equal(t, http.StatusConflict, recDup.Code)

	// 2. Login without auth returns JWT token and no password.
	reqLogin := httptest.NewRequest(http.MethodPost, "/auth/login", bytes.NewBufferString(regBody))
	recLogin := httptest.NewRecorder()
	mux.ServeHTTP(recLogin, reqLogin)
	require.Equal(t, http.StatusOK, recLogin.Code)
	assert.NotContains(t, recLogin.Body.String(), "supersecretpassword")

	var loginResp map[string]string
	require.NoError(t, json.Unmarshal(recLogin.Body.Bytes(), &loginResp))
	token := loginResp["token"]
	require.NotEmpty(t, token)

	// Wrong password rejected with 401.
	reqBadLogin := httptest.NewRequest(http.MethodPost, "/auth/login", bytes.NewBufferString(`{"email":"commuter@example.com","password":"wrong"}`))
	recBadLogin := httptest.NewRecorder()
	mux.ServeHTTP(recBadLogin, reqBadLogin)
	assert.Equal(t, http.StatusUnauthorized, recBadLogin.Code)

	// 3. /auth/me rejects unauthenticated and invalid tokens.
	reqMeNoAuth := httptest.NewRequest(http.MethodGet, "/auth/me", nil)
	recMeNoAuth := httptest.NewRecorder()
	mux.ServeHTTP(recMeNoAuth, reqMeNoAuth)
	assert.Equal(t, http.StatusUnauthorized, recMeNoAuth.Code)

	reqMeBadToken := httptest.NewRequest(http.MethodGet, "/auth/me", nil)
	reqMeBadToken.Header.Set("Authorization", "Bearer invalid.jwt.token")
	recMeBadToken := httptest.NewRecorder()
	mux.ServeHTTP(recMeBadToken, reqMeBadToken)
	assert.Equal(t, http.StatusUnauthorized, recMeBadToken.Code)

	// 4. /auth/me succeeds with valid token and never returns password.
	reqMe := httptest.NewRequest(http.MethodGet, "/auth/me", nil)
	reqMe.Header.Set("Authorization", "Bearer "+token)
	recMe := httptest.NewRecorder()
	mux.ServeHTTP(recMe, reqMe)
	require.Equal(t, http.StatusOK, recMe.Code)
	assert.NotContains(t, recMe.Body.String(), "supersecretpassword")
	assert.NotContains(t, recMe.Body.String(), "password")

	var meResp map[string]interface{}
	require.NoError(t, json.Unmarshal(recMe.Body.Bytes(), &meResp))
	assert.Equal(t, registeredID, meResp["id"])
	assert.Equal(t, "commuter@example.com", meResp["email"])

	// 5. /queue/report requires auth and works with valid token.
	wait := 10
	reportPayload, err := json.Marshal(map[string]interface{}{
		"from_terminal_id":      fromID,
		"to_terminal_id":        toID,
		"reported_wait_minutes": wait,
	})
	require.NoError(t, err)

	reqQueueUnauth := httptest.NewRequest(http.MethodPost, "/queue/report", bytes.NewReader(reportPayload))
	recQueueUnauth := httptest.NewRecorder()
	mux.ServeHTTP(recQueueUnauth, reqQueueUnauth)
	assert.Equal(t, http.StatusUnauthorized, recQueueUnauth.Code)

	reqQueueAuth := httptest.NewRequest(http.MethodPost, "/queue/report", bytes.NewReader(reportPayload))
	reqQueueAuth.Header.Set("Authorization", "Bearer "+token)
	recQueueAuth := httptest.NewRecorder()
	mux.ServeHTTP(recQueueAuth, reqQueueAuth)
	assert.Equal(t, http.StatusCreated, recQueueAuth.Code)
}
