import React, { useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useAuth } from "../hooks/useAuth";
import { validateAuthInput } from "../services/authService";
import { Colors, Radius, Shadows, Spacing, Typography, Pressed } from "../theme";
import { GlassPanel } from "./GlassPanel";
import { MinibusIcon } from "./MinibusIcon";

type AuthMode = "login" | "register";

interface AuthSheetProps {
  visible: boolean;
  /** True when a previous session expired; shows the re-login notice. */
  sessionExpired: boolean;
  onClose: () => void;
  /** Reopen the first-time walkthrough / user manual from the account view. */
  onShowWalkthrough?: () => void;
  /**
   * Mandatory auth gate (Dawit's instruction): full-screen, opaque, no
   * close/skip — a logged-out user must log in or create an account
   * before using the app. Same form logic as the sheet; only the chrome
   * changes. onClose is never invoked in gate mode.
   */
  gate?: boolean;
}

const GENERIC_ERROR =
  "Something went wrong. Please try again.";

const LOGOUT_ERROR =
  "Could not log out. Please try again.";

export function AuthSheet({
  visible,
  sessionExpired,
  onClose,
  onShowWalkthrough,
  gate = false,
}: AuthSheetProps) {
  const { user, login, register, logout } = useAuth();
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<"email" | "password" | null>(
    null,
  );

  if (!visible) return null;

  const handleClose = () => {
    // Clear any stale error so the next open starts fresh.
    setError(null);
    setShowPassword(false);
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
    <View
      style={[styles.overlay, gate && styles.gateOverlay]}
      testID={gate ? "auth-gate" : "auth-sheet"}
    >
      <KeyboardAvoidingView
        style={styles.keyboardAvoider}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <GlassPanel borderRadius={Radius.sheet} style={styles.sheet}>
      <View style={styles.header}>
        {gate && !user ? (
          <View style={styles.headerSpacer} />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close account"
            testID="auth-close-button"
            onPress={handleClose}
            style={({ pressed }) => [styles.backButton, pressed && Pressed]}
          >
            <Text style={styles.backButtonText}>←</Text>
          </Pressable>
        )}
        <Text style={styles.headerTitle}>
          {user
            ? "Your account"
            : gate
              ? "Welcome to Taxi Connect"
              : mode === "login"
                ? "Log in"
                : "Create account"}
        </Text>
        <View style={styles.headerSpacer} />
      </View>

      {user ? (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
        <View style={styles.accountCard}>
          <View style={styles.avatarCircle}>
            <Text style={styles.avatarInitial}>
              {user.email.trim().charAt(0).toUpperCase() || "?"}
            </Text>
          </View>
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
          {onShowWalkthrough && (
            <Pressable
              accessibilityRole="button"
              testID="auth-walkthrough-button"
              onPress={onShowWalkthrough}
              style={({ pressed }) => [
                styles.walkthroughButton,
                pressed && styles.pressedOpacity,
              ]}
            >
              <Text style={styles.walkthroughButtonText}>
                How to use Taxi Connect
              </Text>
            </Pressable>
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
        </ScrollView>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
        <View style={styles.formCard}>
          <View style={styles.brandMark}>
            <MinibusIcon size={gate ? 132 : 72} />
            {gate && (
              <>
                <View style={styles.heroRoute}>
                  <View style={styles.heroStop} />
                  <View style={styles.heroLine} />
                  <View style={styles.heroStop} />
                </View>
                <Text style={styles.heroTagline}>
                  Addis Ababa minibus routes &amp; live queues
                </Text>
              </>
            )}
          </View>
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
            style={[
              styles.input,
              focusedField === "email" && styles.inputFocused,
            ]}
            onFocus={() => setFocusedField("email")}
            onBlur={() => setFocusedField(null)}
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
          <View>
          <TextInput
            testID="auth-password-input"
            style={[
              styles.input,
              styles.passwordInput,
              focusedField === "password" && styles.inputFocused,
            ]}
            onFocus={() => setFocusedField("password")}
            onBlur={() => setFocusedField(null)}
            placeholder="Your password"
            placeholderTextColor={Colors.mutedText}
            value={password}
            onChangeText={(text) => {
              setPassword(text);
              setError(null);
            }}
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="password"
            returnKeyType="done"
            onSubmitEditing={handleSubmit}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={showPassword ? "Hide password" : "Show password"}
            testID="auth-password-visibility"
            onPress={() => setShowPassword((shown) => !shown)}
            style={({ pressed }) => [styles.visibilityButton, pressed && Pressed]}
          >
            <Text style={styles.visibilityText}>
              {showPassword ? "Hide" : "Show"}
            </Text>
          </Pressable>
          </View>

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
            style={({ pressed }) => [styles.toggleButton, pressed && Pressed]}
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
        </ScrollView>
      )}
        </GlassPanel>
      </KeyboardAvoidingView>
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
    paddingTop: topInset,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
    zIndex: 50,
    elevation: 50,
  },
  gateOverlay: {
    // Opaque so the app behind is never visible or reachable logged out.
    backgroundColor: Colors.background,
  },
  keyboardAvoider: {
    flex: 1,
  },
  sheet: {
    flex: 1,
    paddingTop: Spacing.lg,
    ...Shadows.sheet,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.surfaceSubtle,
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
    width: 44,
  },
  scrollContent: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  formCard: {
    gap: Spacing.sm,
  },
  accountCard: {
    gap: Spacing.sm,
    alignItems: "center",
  },
  brandMark: {
    alignItems: "center",
    paddingVertical: Spacing.md,
  },
  heroRoute: {
    flexDirection: "row",
    alignItems: "center",
    width: 180,
    marginTop: Spacing.sm,
  },
  heroStop: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.accent,
  },
  heroLine: {
    flex: 1,
    borderTopWidth: 3,
    borderStyle: "dashed",
    borderColor: Colors.accent,
    marginHorizontal: Spacing.sm,
  },
  heroTagline: {
    ...Typography.body,
    color: Colors.secondaryText,
    textAlign: "center",
    marginTop: Spacing.md,
  },
  inputFocused: {
    borderColor: Colors.accent,
    backgroundColor: Colors.primaryTint,
  },
  passwordInput: {
    paddingRight: 76,
  },
  visibilityButton: {
    position: "absolute",
    right: Spacing.sm,
    top: 0,
    bottom: 0,
    minWidth: 60,
    alignItems: "center",
    justifyContent: "center",
  },
  visibilityText: {
    fontSize: 13,
    fontWeight: "700",
    color: Colors.accent,
  },
  avatarCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.accent,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.xs,
  },
  avatarInitial: {
    fontSize: 28,
    fontWeight: "700",
    color: Colors.onAccent,
  },
  noticeBanner: {
    backgroundColor: Colors.warningSoft,
    borderRadius: Radius.xl,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  noticeText: {
    ...Typography.caption,
    color: Colors.warning,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.mutedText,
    letterSpacing: 1,
    marginTop: Spacing.sm,
    marginLeft: Spacing.lg,
  },
  input: {
    ...Typography.body,
    fontSize: 16,
    color: Colors.primaryText,
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.xl,
    minHeight: 54,
    paddingVertical: 14,
  },
  errorText: {
    ...Typography.caption,
    color: Colors.error,
    fontWeight: "600",
    marginLeft: Spacing.lg,
  },
  submitButton: {
    backgroundColor: Colors.accent,
    borderRadius: Radius.pill,
    minHeight: 54,
    paddingVertical: 15,
    alignItems: "center",
    justifyContent: "center",
    marginTop: Spacing.md,
  },
  submitButtonDisabled: {
    opacity: 0.55,
  },
  submitButtonText: {
    ...Typography.subtitle,
    color: Colors.onAccent,
    fontWeight: "700",
  },
  toggleButton: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    paddingVertical: Spacing.sm,
  },
  toggleText: {
    ...Typography.caption,
    fontSize: 13,
    color: Colors.accent,
    fontWeight: "700",
  },
  hintText: {
    ...Typography.caption,
    color: Colors.secondaryText,
    textAlign: "center",
  },
  accountLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.mutedText,
    letterSpacing: 1,
  },
  accountEmail: {
    ...Typography.subtitle,
    fontSize: 17,
    color: Colors.primaryText,
  },
  accountRole: {
    ...Typography.caption,
    color: Colors.secondaryText,
  },
  walkthroughButton: {
    alignSelf: "stretch",
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.accent,
    borderRadius: Radius.pill,
    minHeight: 52,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    marginTop: Spacing.md,
  },
  walkthroughButtonText: {
    ...Typography.subtitle,
    color: Colors.accent,
    fontWeight: "700",
  },
  logoutButton: {
    alignSelf: "stretch",
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.error,
    borderRadius: Radius.pill,
    minHeight: 52,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    marginTop: Spacing.md,
  },
  logoutButtonText: {
    ...Typography.subtitle,
    color: Colors.error,
    fontWeight: "700",
  },
  pressedOpacity: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
});
