import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { NearbyTerminal } from "../hooks/useNearbyTerminals";
import { Colors, Radius, Spacing, Typography } from "../theme";
import { formatDistance } from "../utils/geo";
import { MinibusIcon } from "./MinibusIcon";

interface TerminalDetailCardProps {
  terminal: NearbyTerminal;
  onFocusTerminal: (terminal: NearbyTerminal) => void;
  onClose: () => void;
}

export function TerminalDetailCard({
  terminal,
  onFocusTerminal,
  onClose,
}: TerminalDetailCardProps) {
  return (
    <View style={styles.card} testID="terminal-detail-card">
      <View style={styles.headerRow}>
        <View style={styles.iconCircle}>
          <MinibusIcon size={32} />
        </View>
        <View style={styles.titleBlock}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>Selected terminal</Text>
          </View>
          <Text style={styles.name} numberOfLines={2}>
            {terminal.name}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close terminal details"
          onPress={onClose}
          style={({ pressed }) => [
            styles.closeButton,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.closeText}>×</Text>
        </Pressable>
      </View>

      <View style={styles.metaRow}>
        <View style={styles.metaPill}>
          <Text style={styles.metaValue}>
            {formatDistance(terminal.distanceMeters)} away
          </Text>
        </View>
      </View>

      <View style={styles.actionsRow}>
        <Pressable
          accessibilityRole="button"
          onPress={() => onFocusTerminal(terminal)}
          style={({ pressed }) => [
            styles.focusButton,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.focusButtonText}>Center on map</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.primaryTint,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.accent,
    padding: Spacing.lg,
    marginBottom: Spacing.md,
  },
  pressed: {
    opacity: 0.9,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
  },
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  titleBlock: {
    flex: 1,
  },
  badge: {
    alignSelf: "flex-start",
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: Spacing.md,
    paddingVertical: 4,
    borderRadius: Radius.pill,
    marginBottom: 6,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.accent,
  },
  name: {
    ...Typography.h2,
    color: Colors.primaryText,
  },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.surfaceSubtle,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Colors.glassBorder,
  },
  closeText: {
    fontSize: 20,
    lineHeight: 22,
    color: Colors.secondaryText,
    fontWeight: "600",
  },
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.sm,
    marginTop: Spacing.md,
  },
  metaPill: {
    backgroundColor: Colors.surfaceSubtle,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.lg,
    minHeight: 44,
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Colors.glassBorder,
  },
  metaValue: {
    fontSize: 14,
    color: Colors.accent,
    fontWeight: "700",
  },
  actionsRow: {
    marginTop: Spacing.md,
    flexDirection: "row",
  },
  focusButton: {
    backgroundColor: Colors.accent,
    paddingHorizontal: Spacing.xl,
    minHeight: 48,
    justifyContent: "center",
    borderRadius: Radius.pill,
  },
  focusButtonText: {
    fontSize: 14,
    color: Colors.onAccent,
    fontWeight: "700",
  },
});
