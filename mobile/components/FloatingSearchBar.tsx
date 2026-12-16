import React from "react";
import {
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SelectedLocation } from "../services/terminalService";
import { Colors, Radius, Shadows, Spacing, Typography } from "../theme";

interface FloatingSearchBarProps {
  terminalCount: number;
  hasLocation: boolean;
  origin: SelectedLocation | null;
  destination: SelectedLocation | null;
  /** Label for the account button: "Log in" or the signed-in user's email. */
  authLabel: string;
  onPress: () => void;
  onClearTrip: () => void;
  onAuthPress: () => void;
}

export function FloatingSearchBar({
  terminalCount,
  hasLocation,
  origin,
  destination,
  authLabel,
  onPress,
  onClearTrip,
  onAuthPress,
}: FloatingSearchBarProps) {
  const hasSelection = origin !== null || destination !== null;

  const summaryText = hasSelection
    ? `${origin?.name ?? "Choose origin"} → ${destination?.name ?? "Choose destination"}`
    : "Where are you going?";

  return (
    <View style={styles.container} pointerEvents="box-none">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open route search"
        testID="floating-search-bar"
        onPress={onPress}
        style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      >
        <View style={styles.topRow}>
          <View style={styles.brandRow}>
            <View style={styles.brandDot} />
            <Text style={styles.brandText}>TAXI CONNECT</Text>
          </View>
          <View style={styles.topRightRow}>
            <View style={styles.cityChip}>
              <Text style={styles.cityChipText}>
                {hasLocation ? `${terminalCount} nearby` : "Addis Ababa"}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Account"
              testID="auth-button"
              onPress={onAuthPress}
              style={({ pressed }) => [
                styles.authPill,
                pressed && styles.cardPressed,
              ]}
            >
              <Text
                style={styles.authPillText}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {authLabel}
              </Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.searchRow}>
          <View style={styles.searchIconCircle}>
            <Text style={styles.searchIconText}>⌕</Text>
          </View>
          <Text
            style={[
              styles.placeholderText,
              hasSelection && styles.selectedSummaryText,
            ]}
            numberOfLines={1}
          >
            {summaryText}
          </Text>
          {hasSelection ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear selected trip"
              testID="clear-trip-button"
              onPress={(e) => {
                e.stopPropagation();
                onClearTrip();
              }}
              style={styles.clearTripPill}
            >
              <Text style={styles.clearTripText}>Clear</Text>
            </Pressable>
          ) : (
            <View style={styles.entryBadge}>
              <Text style={styles.entryBadgeText}>Plan</Text>
            </View>
          )}
        </View>
      </Pressable>
    </View>
  );
}

const topInset = Platform.select({
  ios: 54,
  android: (StatusBar.currentHeight ?? 24) + 12,
  default: 20,
});

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    top: topInset,
    left: Spacing.lg,
    right: Spacing.lg,
    zIndex: 20,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.border,
    ...Shadows.card,
  },
  cardPressed: {
    opacity: 0.96,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: Spacing.sm,
  },
  topRightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    flexShrink: 1,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  brandDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.primary,
  },
  brandText: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.2,
    color: Colors.primary,
  },
  cityChip: {
    backgroundColor: Colors.surfaceSubtle,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  cityChipText: {
    ...Typography.caption,
    color: Colors.secondaryText,
    fontSize: 11,
    fontWeight: "600",
  },
  authPill: {
    backgroundColor: Colors.primaryTint,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.primarySoft,
    maxWidth: 150,
  },
  authPillText: {
    ...Typography.caption,
    color: Colors.primaryDark,
    fontSize: 11,
    fontWeight: "700",
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.background,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: Spacing.sm,
  },
  searchIconCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  searchIconText: {
    color: Colors.primaryDark,
    fontSize: 15,
    fontWeight: "700",
    lineHeight: 18,
  },
  placeholderText: {
    flex: 1,
    ...Typography.subtitle,
    color: Colors.secondaryText,
    fontWeight: "500",
  },
  selectedSummaryText: {
    color: Colors.primaryText,
    fontWeight: "700",
  },
  entryBadge: {
    backgroundColor: Colors.primaryTint,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.primarySoft,
  },
  entryBadgeText: {
    fontSize: 10,
    fontWeight: "800",
    color: Colors.primaryDark,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  clearTripPill: {
    backgroundColor: Colors.surface,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  clearTripText: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.secondaryText,
  },
});
