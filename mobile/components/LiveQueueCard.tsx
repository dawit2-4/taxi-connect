import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { CrowdLevel, QueueEstimate } from "../services/queueService";
import { Colors, Radius, Shadows, Spacing } from "../theme";
import { GlassPanel } from "./GlassPanel";
import { QueueCorridor } from "./QueueEstimateCard";

interface LiveQueueCardProps {
  corridor: QueueCorridor | null;
  estimate: QueueEstimate | null;
  /** True while the live queue-updates socket is connected. */
  live: boolean;
}

const CROWD_LABELS: Record<CrowdLevel, string> = {
  low: "Low",
  moderate: "Moderate",
  busy: "Busy",
  very_busy: "Very busy",
};

/**
 * Floating live-queue card over the map (redesign v2). Honesty gate: it
 * renders ONLY while the socket is live AND the server estimate is
 * "supported" (verified) — early/insufficient/no-data estimates and a
 * disconnected socket render nothing, so unverified data can never look
 * like a live verified wait. REST estimate is the source of truth; the
 * socket only triggers its refetch (Task 5).
 */
export function LiveQueueCard({ corridor, estimate, live }: LiveQueueCardProps) {
  if (!live || !corridor || !estimate || estimate.status !== "supported") {
    return null;
  }

  const confidencePercent = Math.round(estimate.confidence_score * 100);
  const verifiedText = `verified by ${estimate.distinct_reporters} rider${
    estimate.distinct_reporters === 1 ? "" : "s"
  }`;
  const crowdText = estimate.dominant_crowd_level
    ? `${CROWD_LABELS[estimate.dominant_crowd_level]} crowd · ${verifiedText}`
    : `Verified by ${estimate.distinct_reporters} rider${
        estimate.distinct_reporters === 1 ? "" : "s"
      }`;

  return (
    <View style={styles.container} pointerEvents="none">
      <GlassPanel borderRadius={28} style={styles.card} testID="live-queue-card">
        <View style={styles.headerRow}>
          <View style={styles.liveDot} />
          <Text style={styles.headerText} accessibilityLabel="Live updates on">
            Live queue
          </Text>
        </View>
        <View style={styles.waitRow}>
          <Text style={styles.waitNumber}>{`~${estimate.current_wait_time}`}</Text>
          <Text style={styles.waitUnit}>min wait</Text>
        </View>
        <Text style={styles.corridorText} numberOfLines={1}>
          {`${corridor.fromName} → ${corridor.toName}`}
        </Text>
        <Text style={styles.metaText} numberOfLines={2}>
          {crowdText}
        </Text>
        <View style={styles.confidenceTrack}>
          <View
            style={[
              styles.confidenceFill,
              { width: `${Math.max(0, Math.min(100, confidencePercent))}%` },
            ]}
          />
        </View>
        <Text style={styles.confidenceText}>
          {`Queue confidence ${confidencePercent}%`}
        </Text>
      </GlassPanel>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    left: Spacing.lg,
    top: 196,
    width: 216,
    zIndex: 21,
    borderRadius: 28,
    ...Shadows.card,
  },
  card: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.accent,
  },
  headerText: {
    fontSize: 13,
    fontWeight: "700",
    color: Colors.primaryText,
  },
  waitRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 7,
    marginTop: 6,
  },
  waitNumber: {
    fontSize: 40,
    fontWeight: "300",
    letterSpacing: -0.5,
    color: Colors.primaryText,
  },
  waitUnit: {
    fontSize: 14,
    color: Colors.secondaryText,
  },
  corridorText: {
    fontSize: 13,
    fontWeight: "600",
    color: Colors.primaryText,
    marginTop: 2,
  },
  metaText: {
    fontSize: 12.5,
    color: Colors.secondaryText,
    marginTop: 2,
    lineHeight: 17,
  },
  confidenceTrack: {
    height: 5,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceSubtle,
    marginTop: Spacing.md,
    overflow: "hidden",
  },
  confidenceFill: {
    height: "100%",
    borderRadius: Radius.pill,
    backgroundColor: Colors.accent,
  },
  confidenceText: {
    fontSize: 11.5,
    color: Colors.mutedText,
    marginTop: 6,
  },
});
