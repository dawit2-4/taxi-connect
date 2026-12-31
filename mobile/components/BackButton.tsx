import React from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import { Colors, Pressed, Radius } from "../theme";

/**
 * The one back affordance for every sheet/screen: round glass, chevron,
 * 44pt target, accessibility label "Back". Callers keep their existing
 * testIDs and decide what "back" means (close the sheet, previous step).
 */
export function BackButton({
  onPress,
  testID,
}: {
  onPress: () => void;
  testID?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Back"
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && Pressed]}
    >
      <Text style={styles.chevron}>‹</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    backgroundColor: Colors.glass,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  chevron: {
    fontSize: 28,
    lineHeight: 30,
    color: Colors.primaryText,
    fontWeight: "600",
    marginTop: -2,
  },
});
