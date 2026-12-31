package user

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
)

// RegisterHandler handles user registration
func RegisterHandler(userService *UserService) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		defer r.Body.Close()

		var req struct {
			Email    string `json:"email"`
			Password string `json:"password"`
		}

		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "Invalid JSON: "+err.Error(), http.StatusBadRequest)
			return
		}

		req.Email = strings.TrimSpace(req.Email)
		if req.Email == "" || req.Password == "" {
			http.Error(w, "Email and password are required", http.StatusBadRequest)
			return
		}

		id, err := userService.RegisterUser(r.Context(), req.Email, req.Password)
		if err != nil {
			if errors.Is(err, ErrUserAlreadyExists) {
				http.Error(w, "Email already registered", http.StatusConflict)
				return
			}
			http.Error(w, "Registration failed: "+err.Error(), http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		json.NewEncoder(w).Encode(map[string]string{
			"id": id.String(),
		})
	}
}

// LoginHandler handles user login
func LoginHandler(userService *UserService, jwtSecret []byte) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		defer r.Body.Close()

		var req struct {
			Email    string `json:"email"`
			Password string `json:"password"`
		}

		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "Invalid JSON: "+err.Error(), http.StatusBadRequest)
			return
		}

		req.Email = strings.TrimSpace(req.Email)
		if req.Email == "" || req.Password == "" {
			http.Error(w, "Email and password are required", http.StatusBadRequest)
			return
		}

		userID, err := userService.AuthenticateUser(r.Context(), req.Email, req.Password)
		if err != nil {
			http.Error(w, "Invalid email or password", http.StatusUnauthorized)
			return
		}

		// Fetch the user so the token can carry the role.
		user, err := userService.GetUserByID(r.Context(), userID)
		if err != nil {
			http.Error(w, "Failed to load user", http.StatusInternalServerError)
			return
		}

		// Generate JWT token
		token := jwt.New(jwt.SigningMethodHS256)
		claims := token.Claims.(jwt.MapClaims)
		claims["sub"] = userID.String()
		claims["role"] = user.Role
		claims["iat"] = time.Now().Unix()
		claims["exp"] = time.Now().Add(time.Hour * 24).Unix() // 24 hour expiration

		tokenString, err := token.SignedString(jwtSecret)
		if err != nil {
			http.Error(w, "Failed to generate token: "+err.Error(), http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{
			"token": tokenString,
		})
	}
}

// MeHandler returns current user's profile
func MeHandler(userService *UserService) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		// Get user ID from context (set by JWT middleware)
		userIDValue := r.Context().Value("userID")
		if userIDValue == nil {
			http.Error(w, "User ID not found in context", http.StatusUnauthorized)
			return
		}

		userID, ok := userIDValue.(uuid.UUID)
		if !ok {
			http.Error(w, "Invalid user ID in context", http.StatusUnauthorized)
			return
		}

		user, err := userService.GetUserByID(r.Context(), userID)
		if err != nil {
			if errors.Is(err, ErrUserNotFound) {
				http.Error(w, "User not found", http.StatusNotFound)
				return
			}
			http.Error(w, "Failed to get user", http.StatusInternalServerError)
			return
		}

		avatar := user.Avatar
		if avatar == "" {
			avatar = DefaultAvatar
		}

		// Return user data without password
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"id":               user.ID,
			"email":            user.Email,
			"role":             user.Role,
			"avatar":           avatar,
			"created_at":       user.CreatedAt,
			"is_active":        user.IsActive,
			"reputation_score": user.ReputationScore,
			"report_count":     user.ReportCount,
			"accuracy_rate":    user.AccuracyRate,
		})
	}
}

// UpdateAvatarHandler updates the current user's avatar preset.
// It must run inside the JWT middleware so the user ID is already in
// context; only that user's avatar can change. Errors are plain,
// friendly text — raw server errors are never returned.
func UpdateAvatarHandler(userService *UserService) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		defer r.Body.Close()

		userIDValue := r.Context().Value("userID")
		if userIDValue == nil {
			http.Error(w, "User ID not found in context", http.StatusUnauthorized)
			return
		}
		userID, ok := userIDValue.(uuid.UUID)
		if !ok {
			http.Error(w, "Invalid user ID in context", http.StatusUnauthorized)
			return
		}

		var req struct {
			Avatar string `json:"avatar"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "Please choose one of the available avatars.", http.StatusBadRequest)
			return
		}

		avatar, err := userService.UpdateAvatar(r.Context(), userID, req.Avatar)
		if err != nil {
			switch {
			case errors.Is(err, ErrInvalidAvatar):
				http.Error(w, "Please choose one of the available avatars.", http.StatusBadRequest)
			case errors.Is(err, ErrUserNotFound):
				http.Error(w, "User not found", http.StatusNotFound)
			default:
				http.Error(w, "Could not update your avatar. Please try again.", http.StatusInternalServerError)
			}
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{
			"avatar": avatar,
		})
	}
}
