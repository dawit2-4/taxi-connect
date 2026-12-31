import React, { useEffect, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { Colors, Pressed, Radius, Shadows, Spacing, Typography } from "../theme";
import { GlassPanel } from "./GlassPanel";

/**
 * Interactive onboarding tour: a dim overlay with a highlight ring around
 * the real UI target and a short tooltip card. Targets are measured in
 * App (measureInWindow) with fixed anchor fallbacks, so the tour never
 * blocks on a failed measurement. Step state lives in App so the Android
 * hardware back button can step back / skip from the topmost layer.
 */

export type TourTargetKey = "search" | "report" | "account" | "terminals";

export interface TourTargetRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const TOUR_STEPS: readonly {
  key: TourTargetKey;
  title: string;
  body: string;
}[] = [
  { key: "search", title: "Plan a trip", body: "Tap here to plan your trip" },
  {
    key: "report",
    title: "Report the queue",
    body: "Tap here to report the queue",
  },
  {
    key: "account",
    title: "Your profile",
    body: "Your profile and trust score are here",
  },
  {
    key: "terminals",
    title: "Nearby terminals",
    body: "See terminals near you",
  },
];

interface OnboardingTourProps {
  visible: boolean;
  step: number;
  onStepChange: (step: number) => void;
  /** Measured (or fallback anchor) rect per target, in window coords. */
  targets: Partial<Record<TourTargetKey, TourTargetRect>>;
  /** Called on Skip and on Finish (last step). */
  onClose: () => void;
}

const RING_PAD = 6;
const TOOLTIP_GAP = Spacing.md;

export function OnboardingTour({
  visible,
  step,
  onStepChange,
  targets,
  onClose,
}: OnboardingTourProps) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [reduceMotion, setReduceMotion] = useState(false);
  const [pulse] = useState(() => new Animated.Value(1));

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReduceMotion(enabled);
      })
      .catch(() => {});
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      (enabled) => setReduceMotion(enabled),
    );
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  // Gentle ring pulse; fully static under reduce-motion.
  useEffect(() => {
    if (!visible || reduceMotion) {
      pulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.45,
          duration: 700,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 1,
          duration: 700,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [visible, reduceMotion, pulse]);

  if (!visible) return null;

  const clampedStep = Math.min(Math.max(step, 0), TOUR_STEPS.length - 1);
  const current = TOUR_STEPS[clampedStep];
  const isLast = clampedStep === TOUR_STEPS.length - 1;
  const rect = targets[current.key];

  // Tooltip sits below a top-half target, above a bottom-half one, and is
  // clamped inside the window horizontally.
  const tooltipWidth = Math.min(windowWidth - Spacing.md * 2, 360);
  const tooltipLeft = rect
    ? Math.min(
        Math.max(rect.x + rect.width / 2 - tooltipWidth / 2, Spacing.md),
        windowWidth - tooltipWidth - Spacing.md,
      )
    : (windowWidth - tooltipWidth) / 2;
  const belowTarget = rect ? rect.y + rect.height / 2 < windowHeight / 2 : true;
  const tooltipPosition = rect
    ? belowTarget
      ? { top: rect.y + rect.height + RING_PAD + TOOLTIP_GAP }
      : {
          bottom:
            windowHeight - rect.y + RING_PAD + TOOLTIP_GAP,
        }
    : { top: windowHeight / 3 };

  return (
    <View style={styles.overlay} testID="onboarding-tour">
      {rect && (
        <Animated.View
          pointerEvents="none"
          testID="tour-highlight"
          style={[
            styles.ring,
            {
              left: rect.x - RING_PAD,
              top: rect.y - RING_PAD,
              width: rect.width + RING_PAD * 2,
              height: rect.height + RING_PAD * 2,
              opacity: pulse,
            },
          ]}
        />
      )}

      <GlassPanel
        borderRadius={Radius.sheet}
        style={[
          styles.tooltip,
          { width: tooltipWidth, left: tooltipLeft },
          tooltipPosition,
        ]}
      >
        <Text style={styles.stepCount}>
          {clampedStep + 1} of {TOUR_STEPS.length}
        </Text>
        <Text style={styles.title}>{current.title}</Text>
        <Text style={styles.body} testID="tour-step-body">
          {current.body}
        </Text>

        <View style={styles.progressDots}>
          {TOUR_STEPS.map((tourStep, index) => (
            <View
              key={tourStep.key}
              testID={`tour-dot-${index}`}
              style={[
                styles.progressDot,
                index === clampedStep && styles.progressDotActive,
              ]}
            />
          ))}
        </View>

        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            testID="tour-skip-button"
            onPress={onClose}
            style={({ pressed }) => [styles.skipButton, pressed && Pressed]}
          >
            <Text style={styles.skipText}>Skip</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            testID="tour-back-button"
            disabled={clampedStep === 0}
            onPress={() => onStepChange(clampedStep - 1)}
            style={({ pressed }) => [
              styles.backButton,
              clampedStep === 0 && styles.buttonDisabled,
              pressed && Pressed,
            ]}
          >
            <Text style={styles.backText}>Back</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            testID="tour-next-button"
            onPress={() =>
              isLast ? onClose() : onStepChange(clampedStep + 1)
            }
            style={({ pressed }) => [styles.nextButton, pressed && Pressed]}
          >
            <Text style={styles.nextText}>{isLast ? "Finish" : "Next"}</Text>
          </Pressable>
        </View>
      </GlassPanel>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Colors.scrim,
    zIndex: 50,
    elevation: 50,
  },
  ring: {
    position: "absolute",
    borderWidth: 3,
    borderColor: Colors.accent,
    borderRadius: Radius.md,
  },
  tooltip: {
    position: "absolute",
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.lg,
    ...Shadows.sheet,
  },
  stepCount: {
    ...Typography.caption,
    color: Colors.mutedText,
    letterSpacing: 0.8,
  },
  title: {
    ...Typography.h1,
    color: Colors.primaryText,
    marginTop: Spacing.xs,
  },
  body: {
    ...Typography.body,
    fontSize: 15,
    lineHeight: 22,
    color: Colors.secondaryText,
    marginTop: Spacing.xs,
  },
  progressDots: {
    flexDirection: "row",
    gap: Spacing.sm,
    marginVertical: Spacing.md,
  },
  progressDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  progressDotActive: {
    backgroundColor: Colors.accent,
    borderColor: Colors.accent,
    width: 22,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  skipButton: {
    minHeight: 48,
    minWidth: 64,
    borderRadius: Radius.pill,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.md,
  },
  skipText: {
    ...Typography.subtitle,
    color: Colors.secondaryText,
  },
  backButton: {
    minHeight: 48,
    minWidth: 72,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    backgroundColor: Colors.surfaceSubtle,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.md,
  },
  backText: {
    ...Typography.subtitle,
    color: Colors.primaryText,
  },
  buttonDisabled: {
    opacity: 0.4,
  },
  nextButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: Radius.pill,
    backgroundColor: Colors.accent,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.md,
  },
  nextText: {
    ...Typography.subtitle,
    color: Colors.onAccent,
    fontWeight: "700",
  },
});
