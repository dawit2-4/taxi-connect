package user

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// avatarStubRepo records UpdateAvatar calls. The embedded interface is nil:
// any other repository method would panic, proving validation happens
// before the repository is touched.
type avatarStubRepo struct {
	UserRepository
	updatedID     uuid.UUID
	updatedAvatar string
	calls         int
}

func (r *avatarStubRepo) UpdateAvatar(_ context.Context, id uuid.UUID, avatar string) error {
	r.calls++
	r.updatedID = id
	r.updatedAvatar = avatar
	return nil
}

func TestIsValidAvatarAllowlist(t *testing.T) {
	for _, id := range []string{
		"default", "minibus", "redat", "sunrise", "city",
		"star", "leaf", "wave", "bolt", "smile",
	} {
		assert.True(t, IsValidAvatar(id), "avatar %q must be allowed", id)
	}
	for _, id := range []string{
		"", "admin", "MINIBUS", "Default", " redat", "redat ",
		"https://example.com/a.png", "../etc/passwd", "<script>", "default2",
	} {
		assert.False(t, IsValidAvatar(id), "avatar %q must be rejected", id)
	}
}

func TestUpdateAvatarServiceValidationAndHappyPath(t *testing.T) {
	repo := &avatarStubRepo{}
	svc := NewUserService(repo)
	userID := uuid.New()

	// Invalid ids are rejected before the repository is touched.
	_, err := svc.UpdateAvatar(context.Background(), userID, "not-a-preset")
	assert.ErrorIs(t, err, ErrInvalidAvatar)
	assert.Equal(t, 0, repo.calls)

	// Surrounding whitespace is trimmed, then the allowlist applies.
	got, err := svc.UpdateAvatar(context.Background(), userID, "  redat  ")
	require.NoError(t, err)
	assert.Equal(t, "redat", got)
	assert.Equal(t, 1, repo.calls)
	assert.Equal(t, userID, repo.updatedID)
	assert.Equal(t, "redat", repo.updatedAvatar)
}

func TestUpdateAvatarHandlerUnauthorizedAndInvalid(t *testing.T) {
	repo := &avatarStubRepo{}
	handler := UpdateAvatarHandler(NewUserService(repo))

	// No user ID in context (middleware not run / no token): 401.
	req := httptest.NewRequest(http.MethodPatch, "/auth/me/avatar", strings.NewReader(`{"avatar":"redat"}`))
	rec := httptest.NewRecorder()
	handler(rec, req)
	assert.Equal(t, http.StatusUnauthorized, rec.Code)
	assert.Equal(t, 0, repo.calls)

	// Authenticated but invalid avatar: friendly 400, nothing stored.
	req = httptest.NewRequest(http.MethodPatch, "/auth/me/avatar", strings.NewReader(`{"avatar":"hacker"}`))
	req = req.WithContext(context.WithValue(req.Context(), "userID", uuid.New()))
	rec = httptest.NewRecorder()
	handler(rec, req)
	assert.Equal(t, http.StatusBadRequest, rec.Code)
	assert.Contains(t, rec.Body.String(), "Please choose one of the available avatars.")
	assert.Equal(t, 0, repo.calls)

	// Malformed JSON: same friendly 400, no raw decode error.
	req = httptest.NewRequest(http.MethodPatch, "/auth/me/avatar", strings.NewReader(`{not json`))
	req = req.WithContext(context.WithValue(req.Context(), "userID", uuid.New()))
	rec = httptest.NewRecorder()
	handler(rec, req)
	assert.Equal(t, http.StatusBadRequest, rec.Code)
	assert.Contains(t, rec.Body.String(), "Please choose one of the available avatars.")
	assert.NotContains(t, rec.Body.String(), "invalid character")
	assert.Equal(t, 0, repo.calls)
}
