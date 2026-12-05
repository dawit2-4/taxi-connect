import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { NearbyTerminal } from "../hooks/useNearbyTerminals";
import { Colors, Radius, Spacing, Typography } from "../theme";
import { formatDistance } from "../utils/geo";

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
          style={styles.closeButton}
        >
          <Text style={styles.closeText}>×</Text>
        </Pressable>
      </View>

      <View style={styles.metaRow}>
        <View style={styles.metaPill}>
          <Text style={styles.metaLabel}>Distance</Text>
          <Text style={styles.metaValue}>
            {formatDistance(terminal.distanceMeters)} away
          </Text>
        </View>
        <View style={styles.metaPill}>
          <Text style={styles.metaLabel}>Coordinates</Text>
          <Text style={styles.metaValue}>
            {terminal.latitude.toFixed(4)}, {terminal.longitude.toFixed(4)}
          </Text>
        </View>
      </View>

      <View style={styles.actionsRow}>
        <Pressable
          accessibilityRole="button"
          onPress={() => onFocusTerminal(terminal)}
          style={styles.focusButton}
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
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.primary,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: Spacing.sm,
  },
  titleBlock: {
    flex: 1,
  },
  badge: {
    alignSelf: "flex-start",
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
    borderRadius: Radius.pill,
    marginBottom: 6,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.primaryDark,
  },
  name: {
    ...Typography.h2,
    color: Colors.primaryText,
  },
  closeButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Colors.border,
  },
  closeText: {
    fontSize: 18,
    lineHeight: 20,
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
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  metaLabel: {
    fontSize: 10,
    fontWeight: "700",
    color: Colors.mutedText,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  metaValue: {
    ...Typography.caption,
    color: Colors.primaryText,
    fontWeight: "700",
    marginTop: 2,
  },
  actionsRow: {
    marginTop: Spacing.md,
    flexDirection: "row",
  },
  focusButton: {
    backgroundColor: Colors.primary,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    borderRadius: Radius.md,
  },
  focusButtonText: {
    ...Typography.caption,
    color: Colors.onPrimary,
    fontWeight: "700",
  },
});
