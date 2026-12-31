import React from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  RoutePlanningErrorCode,
  RoutePlanningStatus,
} from "../hooks/useRoutePlanning";
import {
  AlternativeRoute,
  ResolvedTerminalEndpoint,
  RouteSearchPayload,
  Terminal,
} from "../services/terminalService";
import { QueueEstimate } from "../services/queueService";
import { Colors, Radius, Spacing, Typography, Pressed } from "../theme";
import { QueueCorridor, QueueEstimateCard } from "./QueueEstimateCard";
import { formatDistance } from "../utils/geo";
import { extractRouteTimeline } from "../utils/routeVisualization";

interface RouteResultsPanelProps {
  trip: RouteSearchPayload;
  status: RoutePlanningStatus;
  error: string | null;
  errorCode: RoutePlanningErrorCode | null;
  resolvedOrigin: ResolvedTerminalEndpoint | null;
  resolvedDestination: ResolvedTerminalEndpoint | null;
  alternatives: AlternativeRoute[];
  selectedRouteId: string | null;
  terminalMap: Map<string, Terminal>;
  onSelectRoute: (routeId: string) => void;
  onRetry: () => void;
  onEditTrip: () => void;
  /** First-leg corridor of the selected route; null hides the queue card. */
  queueCorridor?: QueueCorridor | null;
  queueEstimate?: QueueEstimate | null;
  queueEstimateLoading?: boolean;
  queueEstimateError?: string | null;
  onRetryQueueEstimate?: () => void;
  onReportQueue?: () => void;
  /** True while the live queue-updates socket is connected. */
  queueLive?: boolean;
}

function formatWalkSummary(
  endpoint: ResolvedTerminalEndpoint | null,
  role: "board" | "alight",
): string {
  if (!endpoint) return role === "board" ? "0 m" : "0 m";
  if (endpoint.walkingDistanceMeters < 15) {
    return "0 m (at terminal)";
  }
  return `${formatDistance(endpoint.walkingDistanceMeters)} walk`;
}

function formatTransferSummary(hopCount: number): string {
  const transfers = Math.max(0, hopCount - 1);
  if (transfers === 0) {
    return "Direct · 1 leg";
  }
  return `${transfers} transfer${transfers === 1 ? "" : "s"} · ${hopCount} legs`;
}

export function RouteResultsPanel({
  trip,
  status,
  error,
  errorCode,
  resolvedOrigin,
  resolvedDestination,
  alternatives,
  selectedRouteId,
  terminalMap,
  onSelectRoute,
  onRetry,
  onEditTrip,
  queueCorridor = null,
  queueEstimate = null,
  queueEstimateLoading = false,
  queueEstimateError = null,
  onRetryQueueEstimate,
  onReportQueue,
  queueLive = false,
}: RouteResultsPanelProps) {
  if (status === "resolving" || status === "loading_routes") {
    const title =
      status === "resolving"
        ? "Finding nearest taxi terminals…"
        : "Calculating minibus routes…";
    const detail =
      status === "resolving"
        ? `Matching ${trip.origin.name} and ${trip.destination.name} to nearby terminals.`
        : "Checking available minibus alternatives and provisional travel times.";

    return (
      <View style={styles.stateBox} testID="route-loading-state">
        <ActivityIndicator color={Colors.primary} size="small" />
        <Text style={styles.stateTitle}>{title}</Text>
        <Text style={styles.stateBody}>{detail}</Text>
      </View>
    );
  }

  if (status === "error" && errorCode === "NO_NEARBY_TERMINAL") {
    return (
      <View style={styles.stateBox} testID="route-no-nearby-terminal-state">
        <Text style={styles.stateTitle}>No nearby taxi terminal</Text>
        <Text style={styles.stateBody}>
          {error ??
            "No taxi terminal was found within 3 km of one of your chosen locations."}
        </Text>
        <View style={styles.stateActions}>
          <Pressable
            accessibilityRole="button"
            onPress={onEditTrip}
            style={({ pressed }) => [styles.primaryAction, pressed && Pressed]}
          >
            <Text style={styles.primaryActionText}>Edit locations</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onRetry}
            style={({ pressed }) => [styles.secondaryAction, pressed && Pressed]}
          >
            <Text style={styles.secondaryActionText}>Retry</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (status === "no_routes") {
    const isSameTerminal = errorCode === "SAME_TERMINAL";
    return (
      <View style={styles.stateBox} testID="route-no-routes-state">
        <Text style={styles.stateTitle}>
          {isSameTerminal
            ? "Origin and destination share a terminal"
            : "No minibus route available"}
        </Text>
        <Text style={styles.stateBody}>
          {error ??
            "No connected minibus routes were found between the resolved terminals."}
        </Text>
        {resolvedOrigin && resolvedDestination && !isSameTerminal && (
          <Text style={styles.resolvedHint}>
            Resolved: {resolvedOrigin.terminal.name} →{" "}
            {resolvedDestination.terminal.name}
          </Text>
        )}
        <View style={styles.stateActions}>
          <Pressable
            accessibilityRole="button"
            onPress={onEditTrip}
            style={({ pressed }) => [styles.primaryAction, pressed && Pressed]}
          >
            <Text style={styles.primaryActionText}>Modify trip</Text>
          </Pressable>
          {!isSameTerminal && (
            <Pressable
              accessibilityRole="button"
              onPress={onRetry}
              style={({ pressed }) => [styles.secondaryAction, pressed && Pressed]}
            >
              <Text style={styles.secondaryActionText}>Retry</Text>
            </Pressable>
          )}
        </View>
      </View>
    );
  }

  if (status === "error" && errorCode === "INVALID_RESPONSE") {
    return (
      <View style={styles.stateBox} testID="route-invalid-response-state">
        <Text style={styles.stateTitle}>Unexpected server response</Text>
        <Text style={styles.stateBody}>
          {error ??
            "The route service returned an invalid payload. Please try again."}
        </Text>
        <View style={styles.stateActions}>
          <Pressable
            accessibilityRole="button"
            onPress={onRetry}
            style={({ pressed }) => [styles.primaryAction, pressed && Pressed]}
          >
            <Text style={styles.primaryActionText}>Retry</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onEditTrip}
            style={({ pressed }) => [styles.secondaryAction, pressed && Pressed]}
          >
            <Text style={styles.secondaryActionText}>Modify</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (status === "error") {
    return (
      <View style={styles.stateBox} testID="route-error-state">
        <Text style={styles.stateTitle}>Could not calculate routes</Text>
        <Text style={styles.stateBody}>
          {error ??
            "Check your network connection or backend availability and try again."}
        </Text>
        <View style={styles.stateActions}>
          <Pressable
            accessibilityRole="button"
            onPress={onRetry}
            style={({ pressed }) => [styles.primaryAction, pressed && Pressed]}
          >
            <Text style={styles.primaryActionText}>Retry</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onEditTrip}
            style={({ pressed }) => [styles.secondaryAction, pressed && Pressed]}
          >
            <Text style={styles.secondaryActionText}>Modify</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (status !== "ready" || alternatives.length === 0) {
    return (
      <View style={styles.stateBox} testID="route-empty-state">
        <Text style={styles.stateTitle}>No route alternatives to show</Text>
        <Text style={styles.stateBody}>
          Try another place.
        </Text>
        <View style={styles.stateActions}>
          <Pressable
            accessibilityRole="button"
            onPress={onEditTrip}
            style={({ pressed }) => [styles.primaryAction, pressed && Pressed]}
          >
            <Text style={styles.primaryActionText}>Modify trip</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const originWalkLabel = formatWalkSummary(resolvedOrigin, "board");
  const destWalkLabel = formatWalkSummary(resolvedDestination, "alight");

  return (
    <FlatList
      testID="route-results-list"
      data={alternatives}
      keyExtractor={(item) => item.route_id}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.listContent}
      ListHeaderComponent={
        <View style={styles.headerStack}>
          {queueCorridor && (
            <QueueEstimateCard
              corridor={queueCorridor}
              estimate={queueEstimate}
              loading={queueEstimateLoading}
              error={queueEstimateError}
              onRetry={onRetryQueueEstimate ?? (() => {})}
              onReportQueue={onReportQueue ?? (() => {})}
              live={queueLive}
            />
          )}
          <View style={styles.disclaimerBanner}>
          <Text style={styles.disclaimerText}>
            Provisional travel & wait estimates (simulated schedule data, not
            live GPS-measured times).
          </Text>
          </View>
        </View>
      }
      renderItem={({ item, index }) => {
        const isSelected = item.route_id === selectedRouteId;
        const timeline = extractRouteTimeline(
          item,
          terminalMap,
          resolvedOrigin,
          resolvedDestination,
        );

        const queueBadgeText = timeline.queueConfidence
          ? `Queue confidence ${Math.round(timeline.queueConfidence.average * 100)}%`
          : null;

        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            testID={`route-option-${item.route_id}`}
            onPress={() => onSelectRoute(item.route_id)}
            style={({ pressed }) => [
              styles.routeCard,
              isSelected && styles.routeCardSelected,
              pressed && styles.routeCardPressed,
            ]}
          >
            <View style={styles.cardTopRow}>
              <View style={styles.timeHeadlineWrap}>
                <Text
                  style={[
                    styles.totalTimeValue,
                    isSelected && styles.totalTimeValueSelected,
                  ]}
                >
                  ~{item.total_time_minutes} min
                </Text>
                <Text style={styles.totalTimeCaption}>
                  est. total (provisional)
                </Text>
              </View>

              <View style={styles.topBadges}>
                <View
                  style={[
                    styles.rankBadge,
                    isSelected && styles.rankBadgeSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.rankBadgeText,
                      isSelected && styles.rankBadgeTextSelected,
                    ]}
                  >
                    {isSelected
                      ? "Selected"
                      : index === 0
                        ? "Fastest"
                        : `Option ${index + 1}`}
                  </Text>
                </View>
              </View>
            </View>

            <View style={styles.metricsRow}>
              <Text style={styles.metricText}>
                {item.total_travel_time_minutes} min ride
              </Text>
              <Text style={styles.metricDot}>·</Text>
              <Text style={styles.metricText}>
                ~{item.total_estimated_wait_minutes} min wait
              </Text>
              <Text style={styles.metricDot}>·</Text>
              <Text style={styles.metricText}>
                {formatTransferSummary(item.hop_count)}
              </Text>
            </View>

            <View style={styles.sequenceRow} testID={`route-timeline-${item.route_id}`}>
              {timeline.stops.map((stop, stopIdx) => (
                <React.Fragment key={`${item.route_id}-${stop.terminalId}-${stopIdx}`}>
                  {stopIdx > 0 && (
                    <View style={styles.timelineConnector}>
                      <View style={styles.timelineDot} />
                    </View>
                  )}
                  <Text
                    style={[
                      styles.stopName,
                      stop.role === "transfer" && styles.stopNameTransfer,
                    ]}
                    numberOfLines={2}
                  >
                    {stop.name}
                  </Text>
                </React.Fragment>
              ))}
            </View>

            <View style={styles.walkAndQueueRow}>
              <Text style={styles.walkSummaryText}>
                Walk: {originWalkLabel} to board · {destWalkLabel} after alight
              </Text>
              {queueBadgeText ? (
                <View style={styles.confidencePill}>
                  <Text style={styles.confidenceText}>{queueBadgeText}</Text>
                </View>
              ) : (
                <Text style={styles.confidenceUnavailableText}>
                  Live queue confidence unavailable
                </Text>
              )}
            </View>
          </Pressable>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  listContent: {
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xl,
    gap: Spacing.md,
  },
  headerStack: {
    gap: Spacing.md,
  },
  disclaimerBanner: {
    backgroundColor: Colors.warningSoft,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.warning,
  },
  disclaimerText: {
    ...Typography.caption,
    color: Colors.warning,
    lineHeight: 17,
  },
  routeCard: {
    backgroundColor: Colors.surfaceSubtle,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  routeCardSelected: {
    backgroundColor: Colors.primaryTint,
    borderColor: Colors.accent,
    borderWidth: 1.5,
  },
  routeCardPressed: {
    opacity: 0.92,
  },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: Spacing.sm,
  },
  timeHeadlineWrap: {
    flexShrink: 1,
  },
  totalTimeValue: {
    ...Typography.displayNumber,
    color: Colors.primaryText,
  },
  totalTimeValueSelected: {
    color: Colors.accent,
  },
  totalTimeCaption: {
    ...Typography.caption,
    color: Colors.secondaryText,
  },
  topBadges: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
  },
  rankBadge: {
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
  },
  rankBadgeSelected: {
    backgroundColor: Colors.accent,
    borderColor: Colors.accent,
  },
  rankBadgeText: {
    ...Typography.caption,
    fontWeight: "700",
    color: Colors.secondaryText,
  },
  rankBadgeTextSelected: {
    color: Colors.onAccent,
  },
  metricsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  metricText: {
    ...Typography.body,
    fontWeight: "600",
    color: Colors.secondaryText,
    fontSize: 13,
  },
  metricDot: {
    color: Colors.mutedText,
    fontWeight: "700",
  },
  // Dotted journey timeline: terminal names joined by dotted connectors.
  // Names shrink/wrap (never clip) so long names fit a 360px sheet.
  sequenceRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    rowGap: 6,
    marginTop: Spacing.xs,
  },
  stopName: {
    ...Typography.body,
    color: Colors.primaryText,
    fontWeight: "600",
    flexShrink: 1,
  },
  stopNameTransfer: {
    color: Colors.accent,
  },
  timelineConnector: {
    flexGrow: 1,
    flexBasis: 24,
    minWidth: 18,
    marginHorizontal: Spacing.sm,
    borderTopWidth: 2,
    borderStyle: "dotted",
    borderColor: Colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  timelineDot: {
    width: 7,
    height: 7,
    borderRadius: Radius.pill,
    backgroundColor: Colors.accent,
    marginTop: -4.5,
  },
  walkAndQueueRow: {
    gap: 6,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.glassBorder,
  },
  walkSummaryText: {
    ...Typography.caption,
    color: Colors.secondaryText,
  },
  confidencePill: {
    alignSelf: "flex-start",
    backgroundColor: Colors.primarySoft,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md,
    paddingVertical: 4,
  },
  confidenceText: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.accent,
  },
  confidenceUnavailableText: {
    fontSize: 11,
    color: Colors.mutedText,
  },
  stateBox: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    borderRadius: Radius.xl,
    paddingVertical: Spacing.xl,
    paddingHorizontal: Spacing.lg,
    gap: Spacing.sm,
  },
  stateTitle: {
    ...Typography.subtitle,
    color: Colors.primaryText,
    textAlign: "center",
  },
  stateBody: {
    ...Typography.body,
    color: Colors.secondaryText,
    textAlign: "center",
    lineHeight: 20,
  },
  resolvedHint: {
    ...Typography.caption,
    color: Colors.accent,
    fontWeight: "600",
    textAlign: "center",
  },
  stateActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  primaryAction: {
    backgroundColor: Colors.accent,
    paddingHorizontal: Spacing.xl,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.pill,
  },
  primaryActionText: {
    ...Typography.caption,
    color: Colors.onAccent,
    fontWeight: "700",
    fontSize: 13,
  },
  secondaryAction: {
    backgroundColor: Colors.surfaceSubtle,
    paddingHorizontal: Spacing.xl,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
  },
  secondaryActionText: {
    ...Typography.caption,
    color: Colors.primaryText,
    fontWeight: "700",
    fontSize: 13,
  },
});
