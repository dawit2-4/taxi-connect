import React, { useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useAuth } from "../hooks/useAuth";
import { validateAuthInput } from "../services/authService";
import { Colors, Radius, Shadows, Spacing, Typography } from "../theme";

type AuthMode = "login" | "register";

interface AuthSheetProps {
  visible: boolean;
  /** True when a previous session expired; shows the re-login notice. */
  sessionExpired: boolean;
  onClose: () => void;
}

const GENERIC_ERROR =
  "Something went wrong. Please try again.";

const LOGOUT_ERROR =
  "Could not log out. Please try again.";

export function AuthSheet({ visible, sessionExpired, onClose }: AuthSheetProps) {
  const { user, login, register, logout } = useAuth();
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  if (!visible) return null;

  const handleClose = () => {
    // Clear any stale error so the next open starts fresh.
    setError(null);
    Keyboard.dismiss();
    onClose();
  };

  const handleToggleMode = () => {
    setMode((prev) => (prev === "login" ? "register" : "login"));
    setError(null);
  };

  const handleSubmit = async () => {
    const validationError = validateAuthInput(email, password);
    if (validationError) {
      setError(validationError);
      return;
    }
    const trimmedEmail = email.trim();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(trimmedEmail, password);
      } else {
        await register(trimmedEmail, password);
      }
      handleClose();
    } catch (err) {
      // Auth service errors already carry friendly, user-facing messages.
      // Never render raw server text or technical details.
      setError(
        err instanceof Error && err.message ? err.message : GENERIC_ERROR,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    setError(null);
    setLoggingOut(true);
    try {
      await logout();
      handleClose();
    } catch {
      // The session is still active (the stored token was not deleted),
      // so stay on the account view with an error the user can retry from.
      setError(LOGOUT_ERROR);
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <View style={styles.overlay} testID="auth-sheet">
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close account"
          testID="auth-close-button"
          onPress={handleClose}
          style={styles.backButton}
        >
          <Text style={styles.backButtonText}>←</Text>
        </Pressable>
        <Text style={styles.headerTitle}>
          {user ? "Your account" : mode === "login" ? "Log in" : "Create account"}
        </Text>
        <View style={styles.headerSpacer} />
      </View>

      {user ? (
        <View style={styles.accountCard}>
          <Text style={styles.accountLabel}>SIGNED IN AS</Text>
          <Text style={styles.accountEmail} numberOfLines={1}>
            {user.email}
          </Text>
          <Text style={styles.accountRole}>Role: {user.role}</Text>
          {error && (
            <Text style={styles.errorText} testID="auth-error">
              {error}
            </Text>
          )}
          <Pressable
            accessibilityRole="button"
            testID="auth-logout-button"
            onPress={handleLogout}
            disabled={loggingOut}
            style={({ pressed }) => [
              styles.logoutButton,
              loggingOut && styles.submitButtonDisabled,
              pressed && styles.pressedOpacity,
            ]}
          >
            {loggingOut ? (
              <ActivityIndicator size="small" color={Colors.error} />
            ) : (
              <Text style={styles.logoutButtonText}>Log out</Text>
            )}
          </Pressable>
        </View>
      ) : (
        <View style={styles.formCard}>
          {sessionExpired && (
            <View style={styles.noticeBanner}>
              <Text
                style={styles.noticeText}
                testID="auth-session-expired-notice"
              >
                Your session expired, please log in again.
              </Text>
            </View>
          )}

          <Text style={styles.fieldLabel}>EMAIL</Text>
          <TextInput
            testID="auth-email-input"
            style={styles.input}
            placeholder="you@example.com"
            placeholderTextColor={Colors.mutedText}
            value={email}
            onChangeText={(text) => {
              setEmail(text);
              setError(null);
            }}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            returnKeyType="next"
          />

          <Text style={styles.fieldLabel}>PASSWORD</Text>
          <TextInput
            testID="auth-password-input"
            style={styles.input}
            placeholder="Your password"
            placeholderTextColor={Colors.mutedText}
            value={password}
            onChangeText={(text) => {
              setPassword(text);
              setError(null);
            }}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="password"
            returnKeyType="done"
            onSubmitEditing={handleSubmit}
          />

          {error && (
            <Text style={styles.errorText} testID="auth-error">
              {error}
            </Text>
          )}

          <Pressable
            accessibilityRole="button"
            testID="auth-submit-button"
            onPress={handleSubmit}
            disabled={submitting}
            style={({ pressed }) => [
              styles.submitButton,
              submitting && styles.submitButtonDisabled,
              pressed && styles.pressedOpacity,
            ]}
          >
            {submitting ? (
              <ActivityIndicator size="small" color={Colors.onPrimary} />
            ) : (
              <Text style={styles.submitButtonText}>
                {mode === "login" ? "Log in" : "Create account"}
              </Text>
            )}
          </Pressable>

          <Pressable
            accessibilityRole="button"
            testID="auth-mode-toggle"
            onPress={handleToggleMode}
            style={styles.toggleButton}
          >
            <Text style={styles.toggleText}>
              {mode === "login"
                ? "No account yet? Create one"
                : "Already have an account? Log in"}
            </Text>
          </Pressable>

          <Text style={styles.hintText}>
            {mode === "login"
              ? "Log in to report queues and see verified wait times."
              : "Your account is used to report queues. Queue reports need a logged-in account."}
          </Text>
        </View>
      )}
    </View>
  );
}

const topInset = Platform.select({
  ios: 54,
  android: (StatusBar.currentHeight ?? 24) + 8,
  default: 16,
});

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Colors.background,
    paddingTop: topInset,
    zIndex: 50,
    elevation: 50,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  backButtonText: {
    fontSize: 20,
    color: Colors.primaryText,
    fontWeight: "600",
  },
  headerTitle: {
    ...Typography.h2,
    color: Colors.primaryText,
  },
  headerSpacer: {
    width: 40,
  },
  formCard: {
    marginHorizontal: Spacing.lg,
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    gap: Spacing.sm,
    ...Shadows.card,
  },
  accountCard: {
    marginHorizontal: Spacing.lg,
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    gap: Spacing.sm,
    ...Shadows.card,
  },
  noticeBanner: {
    backgroundColor: Colors.warningSoft,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  noticeText: {
    ...Typography.caption,
    color: Colors.warning,
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: "800",
    color: Colors.mutedText,
    letterSpacing: 0.6,
  },
  input: {
    ...Typography.body,
    color: Colors.primaryText,
    fontWeight: "600",
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
  },
  errorText: {
    ...Typography.caption,
    color: Colors.error,
    fontWeight: "600",
  },
  submitButton: {
    backgroundColor: Colors.primary,
    borderRadius: Radius.lg,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    marginTop: Spacing.sm,
  },
  submitButtonDisabled: {
    opacity: 0.7,
  },
  submitButtonText: {
    ...Typography.subtitle,
    color: Colors.onPrimary,
    fontWeight: "700",
  },
  toggleButton: {
    alignItems: "center",
    paddingVertical: Spacing.sm,
  },
  toggleText: {
    ...Typography.caption,
    color: Colors.primary,
    fontWeight: "700",
  },
  hintText: {
    ...Typography.caption,
    color: Colors.mutedText,
    textAlign: "center",
  },
  accountLabel: {
    fontSize: 10,
    fontWeight: "800",
    color: Colors.mutedText,
    letterSpacing: 0.6,
  },
  accountEmail: {
    ...Typography.subtitle,
    color: Colors.primaryText,
  },
  accountRole: {
    ...Typography.caption,
    color: Colors.secondaryText,
  },
  logoutButton: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.error,
    borderRadius: Radius.lg,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
    marginTop: Spacing.sm,
  },
  logoutButtonText: {
    ...Typography.subtitle,
    color: Colors.error,
    fontWeight: "700",
  },
  pressedOpacity: {
    opacity: 0.88,
  },
});
