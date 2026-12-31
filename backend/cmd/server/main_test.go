package main

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/gorilla/websocket"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"taxi-connect/backend/internal/auth"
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

func (r *inMemoryUserRepo) UpdateAvatar(_ context.Context, id uuid.UUID, avatar string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	u, ok := r.users[id]
	if !ok {
		return userpkg.ErrUserNotFound
	}
	u.Avatar = avatar
	r.users[id] = u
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
func (s *stubTerminalRepo) Update(context.Context, terminals.Terminal) error   { return nil }
func (s *stubTerminalRepo) Delete(context.Context, uuid.UUID) error            { return nil }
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

// TestTerminalAdminAuthAndWebSocketAuth covers Task 3.3: admin-only terminal
// writes and token-authenticated WebSocket subscriptions.
func TestTerminalAdminAuthAndWebSocketAuth(t *testing.T) {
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
	srv := httptest.NewServer(mux)
	defer srv.Close()

	doReq := func(method, path, body, token string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		return rec
	}

	login := func(email, password string) string {
		t.Helper()
		payload, err := json.Marshal(map[string]string{"email": email, "password": password})
		require.NoError(t, err)
		rec := doReq(http.MethodPost, "/auth/login", string(payload), "")
		require.Equal(t, http.StatusOK, rec.Code, "login for %s", email)
		var resp map[string]string
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
		require.NotEmpty(t, resp["token"])
		return resp["token"]
	}

	// Craft a token directly (used for the expired-token cases).
	craftToken := func(userID uuid.UUID, role string, exp time.Time) string {
		t.Helper()
		claims := jwt.MapClaims{
			"sub":  userID.String(),
			"role": role,
			"iat":  time.Now().Unix(),
			"exp":  exp.Unix(),
		}
		tokenString, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(jwtSecret)
		require.NoError(t, err)
		return tokenString
	}

	// (f) Registration with a crafted {"role":"admin"} body still creates a
	// regular user: RegisterHandler only reads email/password.
	regBody := `{"email":"user@example.com","password":"userpass123","role":"admin"}`
	recReg := doReq(http.MethodPost, "/auth/register", regBody, "")
	require.Equal(t, http.StatusCreated, recReg.Code)
	var regResp map[string]string
	require.NoError(t, json.Unmarshal(recReg.Body.Bytes(), &regResp))
	userID, err := uuid.Parse(regResp["id"])
	require.NoError(t, err)

	userToken := login("user@example.com", "userpass123")

	recMe := doReq(http.MethodGet, "/auth/me", "", userToken)
	require.Equal(t, http.StatusOK, recMe.Code)
	var meResp map[string]interface{}
	require.NoError(t, json.Unmarshal(recMe.Body.Bytes(), &meResp))
	assert.Equal(t, "user", meResp["role"], "role injection at registration must be ignored")

	// Admin user, created directly in the repo (production equivalent: SQL
	// promotion with UPDATE users SET role = 'admin' WHERE email = ...).
	adminHash, err := auth.HashPassword("adminpass123")
	require.NoError(t, err)
	_, err = userRepo.CreateUser(context.Background(), userpkg.User{
		Email:     "admin@example.com",
		Password:  adminHash,
		Role:      "admin",
		IsActive:  true,
		CreatedAt: time.Now(),
	})
	require.NoError(t, err)
	adminToken := login("admin@example.com", "adminpass123")

	recMeAdmin := doReq(http.MethodGet, "/auth/me", "", adminToken)
	require.Equal(t, http.StatusOK, recMeAdmin.Code)
	var meAdminResp map[string]interface{}
	require.NoError(t, json.Unmarshal(recMeAdmin.Body.Bytes(), &meAdminResp))
	assert.Equal(t, "admin", meAdminResp["role"])

	// Public reads stay public without any token.
	assert.Equal(t, http.StatusOK, doReq(http.MethodGet, "/terminals", "", "").Code)
	assert.Equal(t, http.StatusOK, doReq(http.MethodGet, "/terminals/"+fromID.String(), "", "").Code)

	terminalBody := `{"name":"New Terminal","location":"POINT(38.8000 8.9667)"}`
	updateBody := `{"name":"Megenagna Updated","location":"POINT(38.8000 8.9667)"}`

	// (a) Regular user gets 403 on POST, PUT and DELETE.
	assert.Equal(t, http.StatusForbidden, doReq(http.MethodPost, "/terminals", terminalBody, userToken).Code)
	assert.Equal(t, http.StatusForbidden, doReq(http.MethodPut, "/terminals/"+fromID.String(), updateBody, userToken).Code)
	assert.Equal(t, http.StatusForbidden, doReq(http.MethodDelete, "/terminals/"+fromID.String(), "", userToken).Code)

	// (b) Admin gets through.
	assert.Equal(t, http.StatusCreated, doReq(http.MethodPost, "/terminals", terminalBody, adminToken).Code)
	assert.Equal(t, http.StatusOK, doReq(http.MethodPut, "/terminals/"+fromID.String(), updateBody, adminToken).Code)
	assert.Equal(t, http.StatusOK, doReq(http.MethodDelete, "/terminals/"+fromID.String(), "", adminToken).Code)

	// (c) Missing token gives 401 on the write endpoints.
	assert.Equal(t, http.StatusUnauthorized, doReq(http.MethodPost, "/terminals", terminalBody, "").Code)
	assert.Equal(t, http.StatusUnauthorized, doReq(http.MethodPut, "/terminals/"+fromID.String(), updateBody, "").Code)
	assert.Equal(t, http.StatusUnauthorized, doReq(http.MethodDelete, "/terminals/"+fromID.String(), "", "").Code)

	// (d) Malformed token gives 401.
	assert.Equal(t, http.StatusUnauthorized, doReq(http.MethodPost, "/terminals", terminalBody, "invalid.jwt.token").Code)

	// (e) Expired token gives 401.
	expiredToken := craftToken(userID, "admin", time.Now().Add(-time.Hour))
	assert.Equal(t, http.StatusUnauthorized, doReq(http.MethodPost, "/terminals", terminalBody, expiredToken).Code)

	// WebSocket checks. The token travels as a subprotocol, never in the
	// URL: new WebSocket(url, ["taxi-connect-v1", token]).
	wsBase := "ws://" + strings.TrimPrefix(srv.URL, "http://") + "/ws/queue/updates"
	wsURL := wsBase + "?from=" + fromID.String() + "&to=" + toID.String()
	dialWS := func(protocols []string, header http.Header) (*websocket.Conn, *http.Response, error) {
		return (&websocket.Dialer{Subprotocols: protocols}).Dial(wsURL, header)
	}

	// (c) WS without a token is rejected with 401.
	_, resp, err := dialWS(nil, nil)
	require.Error(t, err)
	require.NotNil(t, resp)
	assert.Equal(t, http.StatusUnauthorized, resp.StatusCode)

	// WS with the wrong protocol name is rejected with 401.
	_, resp, err = dialWS([]string{"other-protocol", userToken}, nil)
	require.Error(t, err)
	require.NotNil(t, resp)
	assert.Equal(t, http.StatusUnauthorized, resp.StatusCode)

	// (d) WS with a malformed token is rejected with 401.
	_, resp, err = dialWS([]string{"taxi-connect-v1", "invalid.jwt.token"}, nil)
	require.Error(t, err)
	require.NotNil(t, resp)
	assert.Equal(t, http.StatusUnauthorized, resp.StatusCode)

	// (e) WS with an expired token is rejected with 401.
	_, resp, err = dialWS([]string{"taxi-connect-v1", expiredToken}, nil)
	require.Error(t, err)
	require.NotNil(t, resp)
	assert.Equal(t, http.StatusUnauthorized, resp.StatusCode)

	// (g) WS with a valid regular-user token connects (no Origin header),
	// and the 101 echoes only the protocol name — never the token.
	conn, resp, err := dialWS([]string{"taxi-connect-v1", userToken}, nil)
	require.NoError(t, err)
	require.NotNil(t, resp)
	assert.Equal(t, http.StatusSwitchingProtocols, resp.StatusCode)
	assert.Equal(t, "taxi-connect-v1", resp.Header.Get("Sec-Websocket-Protocol"))
	require.NotNil(t, conn)
	_ = conn.Close()

	// (g) WS with a valid admin token connects too.
	conn, _, err = dialWS([]string{"taxi-connect-v1", adminToken}, nil)
	require.NoError(t, err)
	require.NotNil(t, conn)
	_ = conn.Close()

	// (h) WS with a disallowed Origin is rejected with 403.
	disallowedHeader := http.Header{}
	disallowedHeader.Set("Origin", "http://evil.example.com")
	_, resp, err = dialWS([]string{"taxi-connect-v1", userToken}, disallowedHeader)
	require.Error(t, err)
	require.NotNil(t, resp)
	assert.Equal(t, http.StatusForbidden, resp.StatusCode)

	// A localhost Origin is allowed.
	localHeader := http.Header{}
	localHeader.Set("Origin", "http://localhost:8081")
	conn, resp, err = dialWS([]string{"taxi-connect-v1", userToken}, localHeader)
	require.NoError(t, err)
	require.NotNil(t, resp)
	assert.Equal(t, http.StatusSwitchingProtocols, resp.StatusCode)
	require.NotNil(t, conn)
	_ = conn.Close()
}

// TestAdminAuthorizationUsesCurrentDatabaseRole proves admin authorization
// reads the CURRENT database role, not the JWT claim: a token issued while
// a user was admin must stop working after demotion, and a token issued
// while a user was regular must start working after promotion.
func TestAdminAuthorizationUsesCurrentDatabaseRole(t *testing.T) {
	userRepo := newInMemoryUserRepo()
	userSvc := userpkg.NewUserService(userRepo)

	fromID := uuid.New()
	termRepo := &stubTerminalRepo{
		ids: map[uuid.UUID]terminals.Terminal{
			fromID: {ID: fromID, Name: "Megenagna"},
		},
	}
	termSvc := terminals.NewTerminalService(termRepo)
	termHandler := terminals.NewTerminalHandler(termSvc, nil)

	cm := queue.NewConnectionManager()
	qSvc := queue.NewQueueService(&stubQueueRepo{}, userRepo, termRepo, &queue.SimpleQueueNotifier{ConnMgr: cm})
	qHandler := queue.NewQueueHandler(qSvc, cm)

	jwtSecret := []byte("unit-test-jwt-secret-key-at-least-32-bytes")
	mux := newRouter(termHandler, qHandler, userSvc, userRepo, jwtSecret)

	doReq := func(method, path, body, token string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		return rec
	}

	login := func(email, password string) string {
		t.Helper()
		payload, err := json.Marshal(map[string]string{"email": email, "password": password})
		require.NoError(t, err)
		rec := doReq(http.MethodPost, "/auth/login", string(payload), "")
		require.Equal(t, http.StatusOK, rec.Code, "login for %s", email)
		var resp map[string]string
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
		require.NotEmpty(t, resp["token"])
		return resp["token"]
	}

	setRole := func(email, role string) {
		t.Helper()
		stored, err := userRepo.GetUserByEmail(context.Background(), email)
		require.NoError(t, err)
		stored.Role = role
		require.NoError(t, userRepo.UpdateUser(context.Background(), *stored))
	}

	terminalBody := `{"name":"New Terminal","location":"POINT(38.8000 8.9667)"}`

	// Admin user, created directly in the repo (production equivalent: SQL
	// promotion with UPDATE users SET role = 'admin' WHERE email = ...).
	adminHash, err := auth.HashPassword("adminpass123")
	require.NoError(t, err)
	_, err = userRepo.CreateUser(context.Background(), userpkg.User{
		Email:     "admin@example.com",
		Password:  adminHash,
		Role:      "admin",
		IsActive:  true,
		CreatedAt: time.Now(),
	})
	require.NoError(t, err)
	adminToken := login("admin@example.com", "adminpass123")
	// Sanity: the token works while the user is an admin.
	assert.Equal(t, http.StatusCreated, doReq(http.MethodPost, "/terminals", terminalBody, adminToken).Code)

	// (a) DEMOTION: the stored role becomes "user" but the token still
	// carries the "admin" claim — the same token must now get 403.
	setRole("admin@example.com", "user")
	assert.Equal(t, http.StatusForbidden, doReq(http.MethodPost, "/terminals", terminalBody, adminToken).Code)

	// Regular user, registered through the real endpoint.
	regBody := `{"email":"user@example.com","password":"userpass123"}`
	require.Equal(t, http.StatusCreated, doReq(http.MethodPost, "/auth/register", regBody, "").Code)
	userToken := login("user@example.com", "userpass123")
	// Sanity: the token is refused while the user is regular.
	assert.Equal(t, http.StatusForbidden, doReq(http.MethodPost, "/terminals", terminalBody, userToken).Code)

	// (b) PROMOTION: the stored role becomes "admin" but the token still
	// carries the "user" claim — the same token must now get 201.
	setRole("user@example.com", "admin")
	assert.Equal(t, http.StatusCreated, doReq(http.MethodPost, "/terminals", terminalBody, userToken).Code)
}

// TestUpdateAvatarEndpoint covers PATCH /auth/me/avatar: JWT required,
// allowlist validation, happy path reflected in /auth/me (with the trust
// fields), and isolation — one user cannot change another's avatar.
func TestUpdateAvatarEndpoint(t *testing.T) {
	userRepo := newInMemoryUserRepo()
	userSvc := userpkg.NewUserService(userRepo)
	termRepo := &stubTerminalRepo{ids: map[uuid.UUID]terminals.Terminal{}}
	termHandler := terminals.NewTerminalHandler(terminals.NewTerminalService(termRepo), nil)
	cm := queue.NewConnectionManager()
	qSvc := queue.NewQueueService(&stubQueueRepo{}, userRepo, termRepo, &queue.SimpleQueueNotifier{ConnMgr: cm})
	qHandler := queue.NewQueueHandler(qSvc, cm)
	jwtSecret := []byte("unit-test-jwt-secret-key-at-least-32-bytes")
	mux := newRouter(termHandler, qHandler, userSvc, userRepo, jwtSecret)

	doReq := func(method, path, body, token string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		return rec
	}
	registerAndLogin := func(email string) string {
		t.Helper()
		body := `{"email":"` + email + `","password":"supersecretpassword"}`
		require.Equal(t, http.StatusCreated, doReq(http.MethodPost, "/auth/register", body, "").Code)
		rec := doReq(http.MethodPost, "/auth/login", body, "")
		require.Equal(t, http.StatusOK, rec.Code)
		var resp map[string]string
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
		require.NotEmpty(t, resp["token"])
		return resp["token"]
	}
	me := func(token string) map[string]interface{} {
		t.Helper()
		rec := doReq(http.MethodGet, "/auth/me", "", token)
		require.Equal(t, http.StatusOK, rec.Code)
		var resp map[string]interface{}
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
		return resp
	}

	tokenA := registerAndLogin("a@example.com")
	tokenB := registerAndLogin("b@example.com")

	// New accounts start on the default avatar; trust fields are present.
	meA := me(tokenA)
	assert.Equal(t, "default", meA["avatar"])
	assert.Equal(t, float64(0), meA["reputation_score"])
	assert.Equal(t, float64(0), meA["report_count"])
	assert.Equal(t, float64(0), meA["accuracy_rate"])

	// Unauthorized: no token and a bad token both get 401.
	assert.Equal(t, http.StatusUnauthorized,
		doReq(http.MethodPatch, "/auth/me/avatar", `{"avatar":"redat"}`, "").Code)
	assert.Equal(t, http.StatusUnauthorized,
		doReq(http.MethodPatch, "/auth/me/avatar", `{"avatar":"redat"}`, "invalid.jwt.token").Code)

	// Wrong method gets 405.
	assert.Equal(t, http.StatusMethodNotAllowed,
		doReq(http.MethodGet, "/auth/me/avatar", "", tokenA).Code)

	// Allowlist validation: anything outside the presets is a friendly 400
	// and leaves the avatar unchanged.
	for _, body := range []string{
		`{"avatar":"hacker"}`, `{"avatar":""}`, `{}`, `{"avatar":"https://example.com/a.png"}`,
	} {
		rec := doReq(http.MethodPatch, "/auth/me/avatar", body, tokenA)
		assert.Equal(t, http.StatusBadRequest, rec.Code, "body %s", body)
		assert.Contains(t, rec.Body.String(), "Please choose one of the available avatars.")
	}
	assert.Equal(t, "default", me(tokenA)["avatar"])

	// Happy path: every preset is accepted and returned.
	for _, id := range []string{
		"default", "minibus", "redat", "sunrise", "city",
		"star", "leaf", "wave", "bolt", "smile",
	} {
		rec := doReq(http.MethodPatch, "/auth/me/avatar", `{"avatar":"`+id+`"}`, tokenA)
		require.Equal(t, http.StatusOK, rec.Code, "avatar %s", id)
		var resp map[string]string
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
		assert.Equal(t, id, resp["avatar"])
	}
	assert.Equal(t, "smile", me(tokenA)["avatar"])

	// Isolation: user B's avatar never changed.
	assert.Equal(t, "default", me(tokenB)["avatar"])
}
