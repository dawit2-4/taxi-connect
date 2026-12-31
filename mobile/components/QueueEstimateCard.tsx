import React, { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { CrowdLevel, QueueEstimate } from "../services/queueService";
import { Colors, Radius, Spacing, Typography, Pressed } from "../theme";

export interface QueueCorridor {
  fromTerminalId: string;
  toTerminalId: string;
  fromName: string;
  toName: string;
}

interface QueueEstimateCardProps {
  corridor: QueueCorridor;
  estimate: QueueEstimate | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onReportQueue: () => void;
  /** True while live queue updates are connected (Task 5). */
  live?: boolean;
}

const CROWD_LABELS: Record<CrowdLevel, string> = {
  low: "Low",
  moderate: "Moderate",
  busy: "Busy",
  very_busy: "Very busy",
};

function sampleSizeText(estimate: QueueEstimate): string {
  const reports = `${estimate.reported_count} report${estimate.reported_count === 1 ? "" : "s"}`;
  const riders = `${estimate.distinct_reporters} rider${estimate.distinct_reporters === 1 ? "" : "s"}`;
  return `${reports} from ${riders}`;
}

/**
 * Queue estimate for the selected route's first leg, as a compact strip
 * that expands to full details. Rendering is driven strictly by the
 * server's status / distinct_reporters / confidence_score — never by
 * current_wait_time alone — so anonymous-only or early data can never look
 * verified. The honest status label and the Report queue action are always
 * visible in the strip; only the stat trio, confidence bar and meta line
 * sit behind the details toggle. Only "supported" estimates feed route
 * ranking (backend side); this card just labels what the server returned.
 */
export function QueueEstimateCard({
  corridor,
  estimate,
  loading,
  error,
  onRetry,
  onReportQueue,
  live = false,
}: QueueEstimateCardProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <View style={styles.card} testID="queue-estimate-card">
      <View style={styles.headerRow}>
        <Text style={styles.title} numberOfLines={2}>
          {`Queue · ${corridor.fromName} → ${corridor.toName}`}
        </Text>
        <View style={styles.headerActions}>
          {live && (
            <Text
              style={styles.liveText}
              accessibilityLabel="Live updates on"
              testID="queue-live-indicator"
            >
              ● Live
            </Text>
          )}
          <Pressable
            accessibilityRole="button"
            testID="queue-report-button"
            onPress={onReportQueue}
            style={({ pressed }) => [
              styles.reportButton,
              pressed && styles.pressedOpacity,
            ]}
          >
            <Text style={styles.reportButtonText}>Report queue</Text>
          </Pressable>
        </View>
      </View>

      {loading && !estimate ? (
        <View style={styles.inlineState} testID="queue-estimate-loading">
          <ActivityIndicator color={Colors.primary} size="small" />
          <Text style={styles.bodyText}>Loading queue estimate…</Text>
        </View>
      ) : error && !estimate ? (
        <View style={styles.inlineState} testID="queue-estimate-error">
          <Text style={styles.bodyText}>{error}</Text>
          <Pressable
            accessibilityRole="button"
            testID="queue-estimate-retry"
            onPress={onRetry}
            style={({ pressed }) => [styles.retryButton, pressed && Pressed]}
          >
            <Text style={styles.retryButtonText}>Retry</Text>
          </Pressable>
        </View>
      ) : estimate ? (
        <>
          <EstimateStrip estimate={estimate} />
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            accessibilityLabel={
              expanded ? "Hide queue details" : "Show queue details"
            }
            testID="queue-details-toggle"
            onPress={() => setExpanded((value) => !value)}
            style={({ pressed }) => [
              styles.detailsToggle,
              pressed && styles.pressedOpacity,
            ]}
          >
            <Text style={styles.detailsToggleText}>
              {expanded ? "Hide details ⌃" : "Details ⌄"}
            </Text>
          </Pressable>
          {expanded && <EstimateDetails estimate={estimate} />}
        </>
      ) : (
        <Text style={styles.bodyText}>Queue estimate unavailable.</Text>
      )}
    </View>
  );
}

function crowdText(estimate: QueueEstimate): string | null {
  return estimate.dominant_crowd_level
    ? `Crowd: ${CROWD_LABELS[estimate.dominant_crowd_level]}`
    : null;
}

/** Always-visible strip: honest status label, big light wait, crowd. */
function EstimateStrip({ estimate }: { estimate: QueueEstimate }) {
  const confidencePercent = Math.round(estimate.confidence_score * 100);
  const crowd = crowdText(estimate);

  switch (estimate.status) {
    case "supported":
      return (
        <View style={styles.body}>
          <Text style={styles.statusText} testID="queue-estimate-status">
            {`Verified by ${estimate.distinct_reporters} riders · confidence ${confidencePercent}%`}
          </Text>
          <View style={styles.waitRow}>
            <Text style={styles.waitText}>
              {`~${estimate.current_wait_time} min wait`}
            </Text>
            {crowd && <Text style={styles.crowdText}>{crowd}</Text>}
          </View>
        </View>
      );
    case "low_confidence":
      return (
        <View style={styles.body}>
          <Text style={styles.statusText} testID="queue-estimate-status">
            Early reports — not verified yet
          </Text>
          <View style={styles.waitRow}>
            <Text style={styles.waitText}>
              {`~${estimate.current_wait_time} min wait`} (approximate)
            </Text>
            {crowd && <Text style={styles.crowdText}>{crowd}</Text>}
          </View>
        </View>
      );
    case "insufficient":
      return (
        <View style={styles.body}>
          <Text style={styles.statusText} testID="queue-estimate-status">
            Too few verified reports — not used for ranking
          </Text>
          {estimate.wait_report_count > 0 && (
            <View style={styles.waitRow}>
              <Text style={styles.waitText}>
                {`Unconfirmed hint: ~${estimate.current_wait_time} min wait`}
              </Text>
              {crowd && <Text style={styles.crowdText}>{crowd}</Text>}
            </View>
          )}
        </View>
      );
    case "no_data":
    default:
      return (
        <View style={styles.body}>
          <Text style={styles.statusText} testID="queue-estimate-status">
            No recent reports — be the first to report
          </Text>
        </View>
      );
  }
}

/**
 * Expanded details: stat trio, confidence bar and the meta line. Values are
 * exactly what the server returned — an absent average queue length shows
 * "—", never an invented number.
 */
function EstimateDetails({ estimate }: { estimate: QueueEstimate }) {
  const confidencePercent = Math.round(estimate.confidence_score * 100);
  const averageQueueText =
    estimate.average_queue_length !== undefined
      ? `Avg queue ~${estimate.average_queue_length} people`
      : null;
  const metaParts = [
    estimate.status === "low_confidence"
      ? `Confidence ${confidencePercent}%`
      : null,
    crowdText(estimate),
    averageQueueText,
    sampleSizeText(estimate),
  ]
    .filter(Boolean)
    .join(" · ");

  const stats: { value: string; label: string }[] = [
    {
      value:
        estimate.average_queue_length !== undefined
          ? `~${estimate.average_queue_length}`
          : "—",
      label: "people in queue",
    },
    { value: `${estimate.reported_count}`, label: "reports" },
    { value: `${confidencePercent}%`, label: "confidence" },
  ];

  return (
    <View style={styles.details} testID="queue-estimate-details">
      <View style={styles.statRow}>
        {stats.map((stat) => (
          <View key={stat.label} style={styles.statCard}>
            <Text style={styles.statValue}>{stat.value}</Text>
            <Text style={styles.statLabel}>{stat.label}</Text>
          </View>
        ))}
      </View>
      <View
        style={styles.confidenceTrack}
        accessibilityRole="progressbar"
        accessibilityLabel={`Queue confidence ${confidencePercent}%`}
        accessibilityValue={{ min: 0, max: 100, now: confidencePercent }}
        testID="queue-confidence-bar"
      >
        <View
          style={[
            styles.confidenceFill,
            { width: `${Math.min(100, Math.max(0, confidencePercent))}%` },
          ]}
        />
      </View>
      <Text style={styles.metaText}>{metaParts}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.primaryTint,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.primarySoft,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.sm,
  },
  title: {
    ...Typography.subtitle,
    color: Colors.primaryText,
    flexShrink: 1,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  liveText: {
    ...Typography.caption,
    color: Colors.success,
    fontWeight: "700",
    fontSize: 13,
  },
  reportButton: {
    backgroundColor: Colors.accent,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  reportButtonText: {
    ...Typography.caption,
    color: Colors.onAccent,
    fontWeight: "700",
    fontSize: 13,
  },
  pressedOpacity: {
    opacity: 0.88,
  },
  inlineState: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    minHeight: 44,
  },
  body: {
    gap: 4,
  },
  statusText: {
    ...Typography.body,
    color: Colors.accent,
    fontWeight: "700",
  },
  waitRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    gap: Spacing.sm,
  },
  waitText: {
    ...Typography.mediumNumber,
    color: Colors.primaryText,
  },
  crowdText: {
    ...Typography.body,
    color: Colors.secondaryText,
    fontWeight: "600",
  },
  detailsToggle: {
    alignSelf: "flex-start",
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: Spacing.sm,
    marginLeft: -Spacing.sm,
  },
  detailsToggleText: {
    ...Typography.caption,
    color: Colors.accent,
    fontWeight: "700",
    fontSize: 13,
  },
  details: {
    gap: Spacing.md,
  },
  statRow: {
    flexDirection: "row",
    gap: Spacing.sm,
  },
  statCard: {
    flex: 1,
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    borderRadius: Radius.lg,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.sm,
    alignItems: "center",
    gap: 2,
  },
  statValue: {
    ...Typography.mediumNumber,
    color: Colors.primaryText,
  },
  statLabel: {
    ...Typography.caption,
    color: Colors.secondaryText,
    textAlign: "center",
  },
  confidenceTrack: {
    height: 6,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceSubtle,
    overflow: "hidden",
  },
  confidenceFill: {
    height: "100%",
    borderRadius: Radius.pill,
    backgroundColor: Colors.accent,
  },
  metaText: {
    ...Typography.caption,
    color: Colors.secondaryText,
  },
  bodyText: {
    ...Typography.body,
    color: Colors.secondaryText,
    flexShrink: 1,
  },
  retryButton: {
    backgroundColor: Colors.surfaceSubtle,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  retryButtonText: {
    ...Typography.caption,
    color: Colors.primaryText,
    fontWeight: "700",
  },
});
