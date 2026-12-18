import React from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { CrowdLevel, QueueEstimate } from "../services/queueService";
import { Colors, Radius, Spacing, Typography } from "../theme";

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
 * Queue estimate for the selected route's first leg. Rendering is driven
 * strictly by the server's status / distinct_reporters / confidence_score —
 * never by current_wait_time alone — so anonymous-only or early data can
 * never look verified. Only "supported" estimates feed route ranking
 * (backend side); this card just labels what the server returned.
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
            style={styles.retryButton}
          >
            <Text style={styles.retryButtonText}>Retry</Text>
          </Pressable>
        </View>
      ) : estimate ? (
        <EstimateBody estimate={estimate} />
      ) : (
        <Text style={styles.bodyText}>Queue estimate unavailable.</Text>
      )}
    </View>
  );
}

function EstimateBody({ estimate }: { estimate: QueueEstimate }) {
  const confidencePercent = Math.round(estimate.confidence_score * 100);
  const crowdText = estimate.dominant_crowd_level
    ? `Crowd: ${CROWD_LABELS[estimate.dominant_crowd_level]}`
    : null;
  const averageQueueText =
    estimate.average_queue_length !== undefined
      ? `Avg queue ~${estimate.average_queue_length} people`
      : null;
  const metaParts = [crowdText, averageQueueText, sampleSizeText(estimate)]
    .filter(Boolean)
    .join(" · ");

  switch (estimate.status) {
    case "supported":
      return (
        <View style={styles.body}>
          <Text style={styles.statusText} testID="queue-estimate-status">
            {`Verified by ${estimate.distinct_reporters} riders · confidence ${confidencePercent}%`}
          </Text>
          <Text style={styles.waitText}>
            {`~${estimate.current_wait_time} min wait`}
          </Text>
          <Text style={styles.metaText}>{metaParts}</Text>
        </View>
      );
    case "low_confidence":
      return (
        <View style={styles.body}>
          <Text style={styles.statusText} testID="queue-estimate-status">
            Early reports — not verified yet
          </Text>
          <Text style={styles.waitText}>
            {`~${estimate.current_wait_time} min wait`} (approximate)
          </Text>
          <Text style={styles.metaText}>
            {`Confidence ${confidencePercent}% · ${metaParts}`}
          </Text>
        </View>
      );
    case "insufficient":
      return (
        <View style={styles.body}>
          <Text style={styles.statusText} testID="queue-estimate-status">
            Too few verified reports — not used for ranking
          </Text>
          {estimate.wait_report_count > 0 && (
            <Text style={styles.waitText}>
              {`Unconfirmed hint: ~${estimate.current_wait_time} min wait`}
            </Text>
          )}
          <Text style={styles.metaText}>{metaParts}</Text>
        </View>
      );
    case "no_data":
    default:
      return (
        <View style={styles.body}>
          <Text style={styles.statusText} testID="queue-estimate-status">
            No recent reports — be the first to report
          </Text>
          <Text style={styles.metaText}>{sampleSizeText(estimate)}</Text>
        </View>
      );
  }
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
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
    backgroundColor: Colors.primary,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
  },
  reportButtonText: {
    ...Typography.caption,
    color: Colors.onPrimary,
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
  },
  body: {
    gap: 4,
  },
  statusText: {
    ...Typography.body,
    color: Colors.primaryDark,
    fontWeight: "700",
  },
  waitText: {
    fontSize: 18,
    fontWeight: "800",
    color: Colors.primaryText,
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
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
  },
  retryButtonText: {
    ...Typography.caption,
    color: Colors.primaryText,
    fontWeight: "700",
  },
});
