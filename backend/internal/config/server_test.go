package config

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestLoadServerConfig_DevelopmentDefaults(t *testing.T) {
	t.Setenv("APP_ENV", "")
	t.Setenv("GO_ENV", "")
	t.Setenv("SERVER_PORT", "")
	t.Setenv("PORT", "")
	t.Setenv("JWT_SECRET", "")

	cfg, err := LoadServerConfig()
	require.NoError(t, err)
	assert.Equal(t, "8080", cfg.Port)
	assert.Equal(t, "development", cfg.Environment)
	assert.False(t, cfg.IsProduction())
	assert.True(t, cfg.EphemeralSecret)
	assert.Len(t, cfg.JWTSecret, 32)
}

func TestLoadServerConfig_CustomPortAndSecret(t *testing.T) {
	t.Setenv("APP_ENV", "development")
	t.Setenv("SERVER_PORT", ":9090")
	t.Setenv("JWT_SECRET", "my-local-dev-secret-value")

	cfg, err := LoadServerConfig()
	require.NoError(t, err)
	assert.Equal(t, "9090", cfg.Port)
	assert.False(t, cfg.EphemeralSecret)
	assert.Equal(t, []byte("my-local-dev-secret-value"), cfg.JWTSecret)
}

func TestLoadServerConfig_InvalidPortFails(t *testing.T) {
	t.Setenv("SERVER_PORT", "not-a-port")
	_, err := LoadServerConfig()
	assert.Error(t, err)
}

func TestLoadServerConfig_ProductionRequiresValidJWTSecret(t *testing.T) {
	t.Setenv("APP_ENV", "production")
	t.Setenv("SERVER_PORT", "8080")

	t.Setenv("JWT_SECRET", "")
	_, err := LoadServerConfig()
	assert.ErrorContains(t, err, "JWT_SECRET is required")

	t.Setenv("JWT_SECRET", "your-secret-key-change-in-production")
	_, err = LoadServerConfig()
	assert.ErrorContains(t, err, "insecure placeholder")

	t.Setenv("JWT_SECRET", "prod-strong-random-secret-key-value")
	cfg, err := LoadServerConfig()
	require.NoError(t, err)
	assert.True(t, cfg.IsProduction())
	assert.False(t, cfg.EphemeralSecret)
	assert.Equal(t, []byte("prod-strong-random-secret-key-value"), cfg.JWTSecret)
}
