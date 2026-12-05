package config

import (
	"crypto/rand"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
)

// ServerConfig holds HTTP server and authentication configuration.
type ServerConfig struct {
	Port            string
	JWTSecret       []byte
	Environment     string
	EphemeralSecret bool
}

// IsProduction reports whether the server is configured for a production environment.
func (c ServerConfig) IsProduction() bool {
	return c.Environment == "production" || c.Environment == "prod"
}

var insecureSecrets = map[string]bool{
	"your-secret-key-change-in-production": true,
	"changeme":                             true,
	"secret":                               true,
	"dev-secret":                           true,
}

// LoadServerConfig reads server port and JWT settings from environment variables.
// In production (APP_ENV/GO_ENV = production), JWT_SECRET is strictly required and
// known placeholder secrets are rejected. In development, an empty JWT_SECRET falls
// back to a per-process cryptographically random secret instead of a static literal.
func LoadServerConfig() (ServerConfig, error) {
	env := strings.ToLower(strings.TrimSpace(os.Getenv("APP_ENV")))
	if env == "" {
		env = strings.ToLower(strings.TrimSpace(os.Getenv("GO_ENV")))
	}
	if env == "" {
		env = "development"
	}

	rawPort := strings.TrimSpace(os.Getenv("SERVER_PORT"))
	if rawPort == "" {
		rawPort = strings.TrimSpace(os.Getenv("PORT"))
	}
	if rawPort == "" {
		rawPort = "8080"
	}
	rawPort = strings.TrimPrefix(rawPort, ":")
	portNum, err := strconv.Atoi(rawPort)
	if err != nil || portNum < 1 || portNum > 65535 {
		return ServerConfig{}, fmt.Errorf("invalid server port %q: must be between 1 and 65535", rawPort)
	}

	cfg := ServerConfig{
		Port:        strconv.Itoa(portNum),
		Environment: env,
	}

	secret := strings.TrimSpace(os.Getenv("JWT_SECRET"))
	if cfg.IsProduction() {
		if secret == "" {
			return ServerConfig{}, errors.New("JWT_SECRET is required in production")
		}
		if insecureSecrets[strings.ToLower(secret)] {
			return ServerConfig{}, errors.New("JWT_SECRET uses an insecure placeholder value in production")
		}
		cfg.JWTSecret = []byte(secret)
		return cfg, nil
	}

	if secret == "" {
		buf := make([]byte, 32)
		if _, err := rand.Read(buf); err != nil {
			return ServerConfig{}, fmt.Errorf("failed to generate ephemeral development JWT secret: %w", err)
		}
		cfg.JWTSecret = buf
		cfg.EphemeralSecret = true
	} else {
		cfg.JWTSecret = []byte(secret)
	}

	return cfg, nil
}
