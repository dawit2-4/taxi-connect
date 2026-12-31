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
import { AvatarArt } from "./Avatar";
import { GlassPanel } from "./GlassPanel";
import { MinibusIcon } from "./MinibusIcon";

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
  /** Signed-in user's avatar id; shown as a small disc in the account pill. */
  avatarId?: string | null;
  /** Tour highlight targets (measured in App). */
  searchTargetRef?: React.RefObject<View | null>;
  accountTargetRef?: React.RefObject<View | null>;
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
  avatarId = null,
  searchTargetRef,
  accountTargetRef,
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
        style={({ pressed }) => [styles.cardShadow, pressed && styles.pressed]}
      >
        <GlassPanel borderRadius={32} style={styles.card}>
          <View style={styles.topRow}>
            <View style={styles.brandRow}>
              <MinibusIcon size={34} />
              <Text style={styles.brandText}>TAXI CONNECT</Text>
            </View>
            <View style={styles.topRightRow}>
              <View style={styles.cityChip}>
                <Text style={styles.cityChipText}>
                  {hasLocation ? `${terminalCount} nearby` : "Addis Ababa"}
                </Text>
              </View>
              <Pressable
                ref={accountTargetRef}
                accessibilityRole="button"
                accessibilityLabel={
                  authLabel.includes("@")
                    ? `Account, ${authLabel}`
                    : "Account"
                }
                testID="auth-button"
                onPress={onAuthPress}
                style={({ pressed }) => [
                  styles.authPill,
                  pressed && styles.pressed,
                ]}
              >
                {avatarId && (
                  <AvatarArt
                    avatarId={avatarId}
                    size={28}
                    initial={
                      authLabel.includes("@")
                        ? authLabel.trim().charAt(0).toUpperCase()
                        : undefined
                    }
                    testID="auth-pill-avatar"
                  />
                )}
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

          <View style={styles.searchRow} ref={searchTargetRef}>
            <View style={styles.searchIconCircle}>
              <View style={styles.magnifierLens} />
              <View style={styles.magnifierHandle} />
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
                style={({ pressed }) => [
                  styles.clearTripPill,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.clearTripText}>Clear</Text>
              </Pressable>
            ) : (
              <View style={styles.entryBadge}>
                <Text style={styles.entryBadgeText}>Plan</Text>
              </View>
            )}
          </View>
        </GlassPanel>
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
    left: Spacing.md,
    right: Spacing.md,
    zIndex: 20,
  },
  cardShadow: {
    borderRadius: 32,
    ...Shadows.card,
  },
  pressed: {
    opacity: 0.92,
  },
  card: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.md,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: Spacing.sm,
    gap: Spacing.sm,
  },
  topRightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    flexShrink: 1,
  },
  brandRow: {
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  brandText: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.2,
    color: Colors.accent,
  },
  cityChip: {
    backgroundColor: Colors.surfaceSubtle,
    paddingHorizontal: Spacing.md,
    minHeight: 44,
    justifyContent: "center",
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
  },
  cityChipText: {
    ...Typography.caption,
    color: Colors.secondaryText,
    fontSize: 11,
    fontWeight: "600",
  },
  authPill: {
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: Spacing.sm,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    justifyContent: "center",
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.primarySoft,
    maxWidth: 178,
    flexShrink: 1,
  },
  authPillText: {
    flexShrink: 1,
    ...Typography.caption,
    color: Colors.accent,
    fontSize: 12,
    fontWeight: "700",
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.surfaceSubtle,
    borderRadius: Radius.pill,
    paddingLeft: Spacing.sm,
    paddingRight: Spacing.sm,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    gap: Spacing.sm,
    minHeight: 56,
  },
  searchIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  magnifierLens: {
    width: 13,
    height: 13,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: Colors.accent,
    marginRight: 3,
    marginBottom: 3,
  },
  magnifierHandle: {
    position: "absolute",
    width: 7,
    height: 2,
    borderRadius: 1,
    backgroundColor: Colors.accent,
    left: 20,
    top: 22,
    transform: [{ rotate: "45deg" }],
  },
  placeholderText: {
    flex: 1,
    fontSize: 16,
    color: Colors.secondaryText,
    fontWeight: "500",
  },
  selectedSummaryText: {
    color: Colors.primaryText,
    fontWeight: "700",
  },
  entryBadge: {
    backgroundColor: Colors.accent,
    paddingHorizontal: 14,
    minHeight: 44,
    justifyContent: "center",
    borderRadius: Radius.pill,
  },
  entryBadgeText: {
    fontSize: 12,
    fontWeight: "800",
    color: Colors.onAccent,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  clearTripPill: {
    backgroundColor: Colors.surfaceSubtle,
    paddingHorizontal: 14,
    minHeight: 44,
    justifyContent: "center",
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
  },
  clearTripText: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.secondaryText,
  },
});
