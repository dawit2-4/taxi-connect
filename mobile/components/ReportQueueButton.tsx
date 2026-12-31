import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Colors, Pressed, Radius, Shadows, Spacing, Typography } from "../theme";

/**
 * Always-visible dedicated Report action: a lime floating pill above the
 * bottom sheet. The parent decides what a tap does — open the report
 * sheet when a first-leg corridor is selected, otherwise guide the rider
 * to plan a trip first (never an invented corridor).
 */
export function ReportQueueButton({
  bottom,
  onPress,
  targetRef,
}: {
  /** Distance from the screen bottom, clearing the collapsed sheet. */
  bottom: number;
  onPress: () => void;
  /** Tour highlight target (measured in App). */
  targetRef?: React.RefObject<View | null>;
}) {
  return (
    <Pressable
      ref={targetRef}
      accessibilityRole="button"
      accessibilityLabel="Report queue"
      testID="report-queue-button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { bottom },
        pressed && Pressed,
      ]}
    >
      <Text style={styles.text}>Report queue</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    position: "absolute",
    right: Spacing.lg,
    minHeight: 52,
    minWidth: 48,
    paddingHorizontal: Spacing.xl,
    borderRadius: Radius.pill,
    backgroundColor: Colors.accent,
    alignItems: "center",
    justifyContent: "center",
    ...Shadows.card,
    zIndex: 30,
    elevation: 30,
  },
  text: {
    ...Typography.subtitle,
    color: Colors.onAccent,
    fontWeight: "700",
  },
});
