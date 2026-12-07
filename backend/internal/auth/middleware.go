package auth

import (
	"context"
	"fmt"
	"net/http"
	"strings"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
)

// Context keys set by JWTMiddleware. The string values match the keys the
// rest of the codebase already uses ("userID" predates this package).
const (
	UserIDContextKey   = "userID"
	UserRoleContextKey = "userRole"
)

// UserRepository defines the interface for user data access.
// This is defined here to avoid import cycles with the user package.
// We use interface{} for the user type to avoid needing to define the actual user struct.
type UserRepository interface {
	GetUserByID(ctx context.Context, id uuid.UUID) (interface{}, error)
}

// ValidateToken parses and validates a JWT and returns the user ID and role
// from its claims. The role defaults to "user" when the claim is absent
// (tokens issued before roles existed carry no role claim). Expiry is
// enforced by the JWT parser. The token value is never included in any
// returned error or log message.
func ValidateToken(tokenString string, jwtSecret []byte) (uuid.UUID, string, error) {
	token, err := jwt.Parse(tokenString, func(token *jwt.Token) (interface{}, error) {
		// Validate signing method
		if _, ok := token.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, fmt.Errorf("unexpected signing method: %v", token.Header["alg"])
		}
		return jwtSecret, nil
	})
	if err != nil {
		return uuid.Nil, "", fmt.Errorf("Invalid token: %w", err)
	}

	claims, ok := token.Claims.(jwt.MapClaims)
	if !ok || !token.Valid {
		return uuid.Nil, "", fmt.Errorf("Invalid token")
	}

	// Extract user ID from claims (using "sub" standard claim)
	userIDStr, ok := claims["sub"].(string)
	if !ok || userIDStr == "" {
		return uuid.Nil, "", fmt.Errorf("Invalid token: missing user ID")
	}

	// Convert user ID string to UUID
	userID, err := uuid.Parse(userIDStr)
	if err != nil {
		return uuid.Nil, "", fmt.Errorf("Invalid token: invalid user ID format")
	}

	// Role claim is optional; pre-role tokens have none.
	role, _ := claims["role"].(string)
	if role == "" {
		role = "user"
	}

	return userID, role, nil
}

// JWTMiddleware validates JWT tokens and sets user ID and role in context
func JWTMiddleware(userRepo UserRepository, jwtSecret []byte) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			// 1. Extract token from Authorization header
			authHeader := r.Header.Get("Authorization")
			if authHeader == "" {
				http.Error(w, "Authorization header required", http.StatusUnauthorized)
				return
			}

			// 2. Check if it's a Bearer token
			parts := strings.Split(authHeader, " ")
			if len(parts) != 2 || parts[0] != "Bearer" {
				http.Error(w, "Authorization header format must be Bearer {token}", http.StatusUnauthorized)
				return
			}
			tokenString := parts[1]

			// 3. Parse and validate token (shared with the WebSocket path)
			userID, role, err := ValidateToken(tokenString, jwtSecret)
			if err != nil {
				http.Error(w, err.Error(), http.StatusUnauthorized)
				return
			}

			// 4. Verify user exists
			if _, err := userRepo.GetUserByID(r.Context(), userID); err != nil {
				http.Error(w, "Invalid token: user not found", http.StatusUnauthorized)
				return
			}

			// 5. Set user ID and role in context. The role here comes from
			// the JWT claim and is informational only: admin
			// authorization (RequireAdmin) re-reads the current role
			// from the database, so demotion/promotion take effect
			// without waiting for token expiry.
			ctx := context.WithValue(r.Context(), UserIDContextKey, userID)
			ctx = context.WithValue(ctx, UserRoleContextKey, role)
			r = r.WithContext(ctx)

			// 6. Call next handler
			next.ServeHTTP(w, r)
		})
	}
}

// RequireAdmin rejects requests without an authenticated user (401) and
// requests from users whose CURRENT database role is not admin (403).
// Admin authorization reads the role from the database on every call —
// never from the JWT claim — so demoting (or promoting) a user takes
// effect immediately, even for tokens issued before the change. Admin
// writes are rare, so one extra lookup per write is acceptable.
// It must run inside JWTMiddleware so the user ID is already in context.
func RequireAdmin(loadRole func(context.Context, uuid.UUID) (string, error), next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		userID, ok := r.Context().Value(UserIDContextKey).(uuid.UUID)
		if !ok {
			http.Error(w, "Authentication required", http.StatusUnauthorized)
			return
		}
		role, err := loadRole(r.Context(), userID)
		if err != nil {
			http.Error(w, "Authentication required", http.StatusUnauthorized)
			return
		}
		if role != "admin" {
			http.Error(w, "Admin access required", http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}
