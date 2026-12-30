import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Colors, Radius, Shadows, Spacing, Typography } from "../theme";
import { GlassPanel } from "./GlassPanel";
import { MinibusIcon } from "./MinibusIcon";

/**
 * First-time walkthrough / user manual (Stage 5). Shown once after the
 * first successful login or registration, and replayable any time from
 * the account view ("How to use Taxi Connect"). Four short steps, plain
 * language, Skip always available. Wording is Dawit's to approve/tweak.
 */

interface WalkthroughSheetProps {
  visible: boolean;
  /** Called on Skip, on Start (last step), and on hardware back (via App). */
  onClose: () => void;
}

const STEPS = [
  {
    title: "Find nearby terminals",
    body: "See the taxi terminals around you and how far each one is.",
  },
  {
    title: "Plan your trip",
    body: "Pick where you start and where you go. We show route options and times.",
  },
  {
    title: "Check the live queue",
    body: "Riders report wait times, so you know the queue before you leave.",
  },
  {
    title: "Report the queue",
    body: "Log in and report the queue to help other riders.",
  },
] as const;

export function WalkthroughSheet({ visible, onClose }: WalkthroughSheetProps) {
  const [step, setStep] = useState(0);
  const reduceMotionRef = useRef(false);
  const [slide] = useState(() => new Animated.Value(0));
  const [fade] = useState(() => new Animated.Value(1));

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) reduceMotionRef.current = enabled;
      })
      .catch(() => {});
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      (enabled) => {
        reduceMotionRef.current = enabled;
      },
    );
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  // Restart from step 1 every time the walkthrough opens (render-phase
  // state adjustment, the React-endorsed alternative to an effect).
  const [prevVisible, setPrevVisible] = useState(visible);
  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setStep(0);
      slide.setValue(0);
      fade.setValue(1);
    }
  }

  if (!visible) return null;

  const isLast = step === STEPS.length - 1;
  const current = STEPS[step];

  const goNext = () => {
    if (isLast) {
      onClose();
      return;
    }
    const advance = () => setStep((value) => value + 1);
    if (reduceMotionRef.current) {
      advance();
      return;
    }
    Animated.parallel([
      Animated.timing(fade, {
        toValue: 0,
        duration: 120,
        useNativeDriver: true,
      }),
      Animated.timing(slide, {
        toValue: -18,
        duration: 120,
        useNativeDriver: true,
      }),
    ]).start(() => {
      advance();
      slide.setValue(18);
      Animated.parallel([
        Animated.timing(fade, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.timing(slide, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start();
    });
  };

  return (
    <View style={styles.overlay} testID="walkthrough-sheet">
      <GlassPanel borderRadius={Radius.sheet} style={styles.sheet}>
        <View style={styles.artWrap}>
          <MinibusIcon size={120} />
          <View style={styles.routeDots}>
            <View style={styles.routeDot} />
            <View style={styles.routeDash} />
            <View style={styles.routeDot} />
          </View>
        </View>

        <Animated.View
          style={[
            styles.stepBody,
            { opacity: fade, transform: [{ translateX: slide }] },
          ]}
        >
          <Text style={styles.stepCount}>
            {step + 1} of {STEPS.length}
          </Text>
          <Text style={styles.title}>{current.title}</Text>
          <Text style={styles.body}>{current.body}</Text>
        </Animated.View>

        <View style={styles.progressDots}>
          {STEPS.map((_, index) => (
            <View
              key={index}
              testID={`walkthrough-dot-${index}`}
              style={[
                styles.progressDot,
                index === step && styles.progressDotActive,
              ]}
            />
          ))}
        </View>

        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            testID="walkthrough-skip-button"
            onPress={onClose}
            style={({ pressed }) => [
              styles.skipButton,
              pressed && styles.pressedOpacity,
            ]}
          >
            <Text style={styles.skipButtonText}>Skip</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            testID="walkthrough-next-button"
            onPress={goNext}
            style={({ pressed }) => [
              styles.nextButton,
              pressed && styles.pressedOpacity,
            ]}
          >
            <Text style={styles.nextButtonText}>
              {isLast ? "Start" : "Next"}
            </Text>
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
    justifyContent: "flex-end",
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
    zIndex: 50,
    elevation: 50,
  },
  sheet: {
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.lg,
    ...Shadows.sheet,
  },
  artWrap: {
    alignItems: "center",
    paddingVertical: Spacing.md,
  },
  routeDots: {
    flexDirection: "row",
    alignItems: "center",
    width: 150,
    marginTop: Spacing.sm,
  },
  routeDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: Colors.accent,
  },
  routeDash: {
    flex: 1,
    borderTopWidth: 3,
    borderStyle: "dashed",
    borderColor: Colors.accent,
    marginHorizontal: Spacing.sm,
    opacity: 0.85,
  },
  stepBody: {
    alignItems: "center",
    minHeight: 132,
  },
  stepCount: {
    ...Typography.caption,
    color: Colors.mutedText,
    letterSpacing: 0.8,
  },
  title: {
    ...Typography.h1,
    color: Colors.primaryText,
    textAlign: "center",
    marginTop: Spacing.sm,
  },
  body: {
    ...Typography.body,
    fontSize: 15,
    lineHeight: 22,
    color: Colors.secondaryText,
    textAlign: "center",
    marginTop: Spacing.sm,
  },
  progressDots: {
    flexDirection: "row",
    justifyContent: "center",
    gap: Spacing.sm,
    marginVertical: Spacing.lg,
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
    gap: Spacing.md,
  },
  skipButton: {
    minHeight: 52,
    minWidth: 88,
    borderRadius: Radius.pill,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.lg,
  },
  skipButtonText: {
    ...Typography.subtitle,
    color: Colors.secondaryText,
  },
  nextButton: {
    flex: 1,
    minHeight: 52,
    borderRadius: Radius.pill,
    backgroundColor: Colors.accent,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.lg,
  },
  nextButtonText: {
    ...Typography.subtitle,
    color: Colors.onAccent,
    fontWeight: "700",
  },
  pressedOpacity: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
});
