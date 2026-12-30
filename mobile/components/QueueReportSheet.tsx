import React, { useEffect, useState } from "react";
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
import {
  CROWD_LEVELS,
  CrowdLevel,
  QUEUE_LIMITS,
  QueueCooldownError,
  QueueNetworkError,
  QueueServerError,
  QueueTerminalNotFoundError,
  QueueUnauthorizedError,
  QueueValidationError,
  friendlyQueueValidationMessage,
  submitQueueReport,
} from "../services/queueService";
import { Colors, Radius, Shadows, Spacing, Typography } from "../theme";
import { GlassPanel } from "./GlassPanel";
import { QueueCorridor } from "./QueueEstimateCard";

interface QueueReportSheetProps {
  visible: boolean;
  corridor: QueueCorridor;
  onClose: () => void;
  /** Called after a successful report so the estimate can refetch. */
  onSubmitted: () => void;
  /**
   * Called when the report was rejected with 401. The session has already
   * been cleared via handleUnauthorized (which reopens the login sheet);
   * the parent uses this to return to this form after re-login.
   */
  onSessionExpired: () => void;
}

const CROWD_LABELS: Record<CrowdLevel, string> = {
  low: "Low",
  moderate: "Moderate",
  busy: "Busy",
  very_busy: "Very busy",
};

export interface QueueReportFormValues {
  crowdLevel: CrowdLevel | null;
  waitMinutes: number | null;
  queueLength: number | null;
  notes: string;
}

/** Client-side validation mirroring the backend rules. */
export function validateQueueReportForm(
  values: QueueReportFormValues,
): string | null {
  if (
    values.waitMinutes !== null &&
    (values.waitMinutes < QUEUE_LIMITS.minWaitMinutes ||
      values.waitMinutes > QUEUE_LIMITS.maxWaitMinutes)
  ) {
    return `Wait time must be between ${QUEUE_LIMITS.minWaitMinutes} and ${QUEUE_LIMITS.maxWaitMinutes} minutes.`;
  }
  if (
    values.queueLength !== null &&
    (values.queueLength < QUEUE_LIMITS.minQueueLength ||
      values.queueLength > QUEUE_LIMITS.maxQueueLength)
  ) {
    return `Queue length must be between ${QUEUE_LIMITS.minQueueLength} and ${QUEUE_LIMITS.maxQueueLength} people.`;
  }
  if ([...values.notes.trim()].length > QUEUE_LIMITS.maxNotesLength) {
    return `Notes must be ${QUEUE_LIMITS.maxNotesLength} characters or fewer.`;
  }
  if (
    values.crowdLevel === null &&
    values.waitMinutes === null &&
    values.queueLength === null
  ) {
    return "Add at least a crowd level, wait time, or queue length.";
  }
  return null;
}

export function formatCooldown(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}m ${seconds}s`;
}

export function QueueReportSheet({
  visible,
  corridor,
  onClose,
  onSubmitted,
  onSessionExpired,
}: QueueReportSheetProps) {
  const { token, handleUnauthorized } = useAuth();
  const [crowdLevel, setCrowdLevel] = useState<CrowdLevel | null>(null);
  const [waitMinutes, setWaitMinutes] = useState<number | null>(null);
  const [queueLength, setQueueLength] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showRetry, setShowRetry] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState<number | null>(null);

  // Live cooldown countdown on the disabled submit button.
  useEffect(() => {
    if (cooldownSeconds === null || cooldownSeconds <= 0) return;
    const timer = setTimeout(() => {
      if (cooldownSeconds - 1 <= 0) {
        setCooldownSeconds(null);
        setError(null);
      } else {
        setCooldownSeconds(cooldownSeconds - 1);
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [cooldownSeconds]);

  if (!visible) return null;

  const notesCount = [...notes].length;
  const cooldownActive = cooldownSeconds !== null && cooldownSeconds > 0;

  const resetForm = () => {
    setCrowdLevel(null);
    setWaitMinutes(null);
    setQueueLength(null);
    setNotes("");
    setError(null);
    setShowRetry(false);
    setSubmitted(false);
  };

  const handleClose = () => {
    Keyboard.dismiss();
    onClose();
  };

  const handleDone = () => {
    resetForm();
    handleClose();
  };

  const handleSubmit = async () => {
    const validationError = validateQueueReportForm({
      crowdLevel,
      waitMinutes,
      queueLength,
      notes,
    });
    if (validationError) {
      setError(validationError);
      setShowRetry(false);
      return;
    }
    if (!token) {
      await handleUnauthorized();
      onSessionExpired();
      return;
    }

    setError(null);
    setShowRetry(false);
    setSubmitting(true);
    try {
      await submitQueueReport(
        {
          from_terminal_id: corridor.fromTerminalId,
          to_terminal_id: corridor.toTerminalId,
          crowd_level: crowdLevel ?? undefined,
          reported_wait_minutes: waitMinutes ?? undefined,
          reported_queue_length: queueLength ?? undefined,
          reporter_notes: notes.trim() ? notes.trim() : undefined,
        },
        token,
      );
      setSubmitted(true);
      onSubmitted();
    } catch (err) {
      if (err instanceof QueueUnauthorizedError) {
        await handleUnauthorized();
        onSessionExpired();
        return;
      }
      if (err instanceof QueueCooldownError) {
        setCooldownSeconds(err.retryAfterSeconds);
        setError(
          `You've already reported this route. Try again in ${formatCooldown(err.retryAfterSeconds)}.`,
        );
      } else if (err instanceof QueueValidationError) {
        setError(friendlyQueueValidationMessage(err.serverMessage));
      } else if (err instanceof QueueTerminalNotFoundError) {
        setError(err.message);
      } else if (
        err instanceof QueueNetworkError ||
        err instanceof QueueServerError
      ) {
        setError(err.message);
        setShowRetry(true);
      } else {
        setError("Something went wrong. Please try again.");
        setShowRetry(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.overlay} testID="queue-report-sheet">
      <KeyboardAvoidingView
        style={styles.keyboardAvoider}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <GlassPanel borderRadius={Radius.sheet} style={styles.sheet}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close queue report"
          testID="queue-close-button"
          onPress={handleClose}
          style={styles.backButton}
        >
          <Text style={styles.backButtonText}>←</Text>
        </Pressable>
        <Text style={styles.headerTitle}>Report queue</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.formCard}>
          <Text style={styles.corridorText}>
            {`${corridor.fromName} → ${corridor.toName}`}
          </Text>
          <Text style={styles.hintText}>
            Reporting the queue for the first leg of your selected route.
          </Text>

          {submitted ? (
            <View style={styles.successBox} testID="queue-report-success">
              <View style={styles.successCheck}>
                <Text style={styles.successCheckText}>✓</Text>
              </View>
              <Text style={styles.successTitle}>
                Thanks — your report helps other riders
              </Text>
              <Text style={styles.hintText}>
                The queue estimate for this leg has been refreshed.
              </Text>
              <Pressable
                accessibilityRole="button"
                testID="queue-done-button"
                onPress={handleDone}
                style={({ pressed }) => [
                  styles.submitButton,
                  pressed && styles.pressedOpacity,
                ]}
              >
                <Text style={styles.submitButtonText}>Done</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <Text style={styles.fieldLabel}>CROWD LEVEL (OPTIONAL)</Text>
              <View style={styles.crowdRow}>
                {CROWD_LEVELS.map((level) => {
                  const selected = crowdLevel === level;
                  return (
                    <Pressable
                      key={level}
                      accessibilityRole="button"
                      accessibilityLabel={`Crowd level ${CROWD_LABELS[level]}`}
                      accessibilityState={{ selected }}
                      testID={`queue-crowd-${level}`}
                      onPress={() => {
                        setCrowdLevel(selected ? null : level);
                        setError(null);
                      }}
                      style={({ pressed }) => [
                        styles.crowdChip,
                        selected && styles.crowdChipSelected,
                        pressed && styles.pressedOpacity,
                      ]}
                    >
                      <Text
                        style={[
                          styles.crowdChipText,
                          selected && styles.crowdChipTextSelected,
                        ]}
                      >
                        {selected ? `✓ ${CROWD_LABELS[level]}` : CROWD_LABELS[level]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Stepper
                label="WAIT TIME (OPTIONAL)"
                value={waitMinutes}
                unit="min"
                step={5}
                max={QUEUE_LIMITS.maxWaitMinutes}
                testIDPrefix="queue-wait"
                onChange={(value) => {
                  setWaitMinutes(value);
                  setError(null);
                }}
              />
              <Stepper
                label="QUEUE LENGTH (OPTIONAL)"
                value={queueLength}
                unit="people"
                step={10}
                max={QUEUE_LIMITS.maxQueueLength}
                testIDPrefix="queue-length"
                onChange={(value) => {
                  setQueueLength(value);
                  setError(null);
                }}
              />

              <Text style={styles.fieldLabel}>NOTES (OPTIONAL)</Text>
              <TextInput
                testID="queue-notes-input"
                style={[styles.input, styles.notesInput]}
                placeholder="Anything other riders should know?"
                placeholderTextColor={Colors.mutedText}
                value={notes}
                onChangeText={(text) => {
                  setNotes(text);
                  setError(null);
                }}
                multiline
              />
              <Text
                style={[
                  styles.counterText,
                  notesCount > QUEUE_LIMITS.maxNotesLength &&
                    styles.counterTextError,
                ]}
                testID="queue-notes-counter"
              >
                {`${notesCount}/${QUEUE_LIMITS.maxNotesLength}`}
              </Text>

              {cooldownActive ? (
                <Text style={styles.errorText} testID="queue-report-error">
                  {`You've already reported this route. Try again in ${formatCooldown(cooldownSeconds)}.`}
                </Text>
              ) : (
                error && (
                  <Text style={styles.errorText} testID="queue-report-error">
                    {error}
                  </Text>
                )
              )}

              {showRetry && (
                <Pressable
                  accessibilityRole="button"
                  testID="queue-retry-button"
                  onPress={() => void handleSubmit()}
                  disabled={submitting}
                  style={({ pressed }) => [
                    styles.retryButton,
                    pressed && styles.pressedOpacity,
                  ]}
                >
                  <Text style={styles.retryButtonText}>Retry</Text>
                </Pressable>
              )}

              <Pressable
                accessibilityRole="button"
                accessibilityState={{
                  disabled: submitting || cooldownActive,
                }}
                testID="queue-submit-button"
                onPress={() => void handleSubmit()}
                disabled={submitting || cooldownActive}
                style={({ pressed }) => [
                  styles.submitButton,
                  (submitting || cooldownActive) &&
                    styles.submitButtonDisabled,
                  pressed && styles.pressedOpacity,
                ]}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color={Colors.onPrimary} />
                ) : (
                  <Text style={styles.submitButtonText}>
                    {cooldownActive
                      ? `Try again in ${formatCooldown(cooldownSeconds)}`
                      : "Submit report"}
                  </Text>
                )}
              </Pressable>
            </>
          )}
        </View>
      </ScrollView>
        </GlassPanel>
      </KeyboardAvoidingView>
    </View>
  );
}

interface StepperProps {
  label: string;
  value: number | null;
  unit: string;
  step: number;
  max: number;
  testIDPrefix: string;
  onChange: (value: number | null) => void;
}

function Stepper({
  label,
  value,
  unit,
  step,
  max,
  testIDPrefix,
  onChange,
}: StepperProps) {
  const decrement = () => {
    if (value === null) return;
    const next = value - step;
    onChange(next < 0 ? null : next);
  };
  const increment = () => {
    if (value === null) {
      onChange(0);
      return;
    }
    onChange(Math.min(max, value + step));
  };

  return (
    <View style={styles.stepperBlock}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.stepperRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${label.toLowerCase()}`}
          testID={`${testIDPrefix}-minus`}
          onPress={decrement}
          style={({ pressed }) => [
            styles.stepperButton,
            pressed && styles.pressedOpacity,
          ]}
        >
          <Text style={styles.stepperButtonText}>−</Text>
        </Pressable>
        <Text style={styles.stepperValue} testID={`${testIDPrefix}-value`}>
          {value === null ? "Not set" : `${value} ${unit}`}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Increase ${label.toLowerCase()}`}
          testID={`${testIDPrefix}-plus`}
          onPress={increment}
          style={({ pressed }) => [
            styles.stepperButton,
            pressed && styles.pressedOpacity,
          ]}
        >
          <Text style={styles.stepperButtonText}>+</Text>
        </Pressable>
      </View>
      <Text style={styles.hintText}>
        Tap + to set (0–{max}); tap − below 0 to clear.
      </Text>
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
  corridorText: {
    fontSize: 17,
    fontWeight: "600",
    color: Colors.primaryText,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.mutedText,
    letterSpacing: 1,
    marginTop: Spacing.md,
  },
  crowdRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.sm,
  },
  crowdChip: {
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surfaceSubtle,
    paddingHorizontal: Spacing.lg,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  crowdChipSelected: {
    backgroundColor: Colors.accent,
    borderColor: Colors.accent,
  },
  crowdChipText: {
    color: Colors.primaryText,
    fontWeight: "600",
    fontSize: 14,
  },
  crowdChipTextSelected: {
    color: Colors.onAccent,
    fontWeight: "700",
  },
  stepperBlock: {
    gap: 4,
  },
  stepperRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.sm,
  },
  stepperButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surfaceSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  stepperButtonText: {
    fontSize: 22,
    fontWeight: "600",
    color: Colors.primaryText,
  },
  stepperValue: {
    fontSize: 30,
    fontWeight: "300",
    letterSpacing: -0.4,
    color: Colors.primaryText,
    minWidth: 130,
    textAlign: "center",
  },
  input: {
    ...Typography.body,
    color: Colors.primaryText,
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.xl,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 14,
  },
  notesInput: {
    minHeight: 76,
    textAlignVertical: "top",
  },
  counterText: {
    ...Typography.caption,
    color: Colors.mutedText,
    textAlign: "right",
  },
  counterTextError: {
    color: Colors.error,
    fontWeight: "700",
  },
  errorText: {
    ...Typography.caption,
    color: Colors.error,
    fontWeight: "600",
  },
  hintText: {
    ...Typography.caption,
    color: Colors.secondaryText,
  },
  retryButton: {
    alignSelf: "flex-start",
    backgroundColor: Colors.surfaceSubtle,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.lg,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  retryButtonText: {
    ...Typography.caption,
    color: Colors.primaryText,
    fontWeight: "700",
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
  successBox: {
    gap: Spacing.sm,
    paddingVertical: Spacing.lg,
    alignItems: "center",
  },
  successCheck: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.accent,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.xs,
  },
  successCheckText: {
    fontSize: 28,
    fontWeight: "700",
    color: Colors.onAccent,
  },
  successTitle: {
    ...Typography.subtitle,
    color: Colors.primaryText,
    textAlign: "center",
  },
  pressedOpacity: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
});
