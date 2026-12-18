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
import { Colors, Radius, Spacing, Typography } from "../theme";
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
            style={styles.primaryAction}
          >
            <Text style={styles.primaryActionText}>Edit locations</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onRetry}
            style={styles.secondaryAction}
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
            style={styles.primaryAction}
          >
            <Text style={styles.primaryActionText}>Modify trip</Text>
          </Pressable>
          {!isSameTerminal && (
            <Pressable
              accessibilityRole="button"
              onPress={onRetry}
              style={styles.secondaryAction}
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
            style={styles.primaryAction}
          >
            <Text style={styles.primaryActionText}>Retry</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onEditTrip}
            style={styles.secondaryAction}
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
            style={styles.primaryAction}
          >
            <Text style={styles.primaryActionText}>Retry</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onEditTrip}
            style={styles.secondaryAction}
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
          Try modifying your origin or destination to search again.
        </Text>
        <View style={styles.stateActions}>
          <Pressable
            accessibilityRole="button"
            onPress={onEditTrip}
            style={styles.primaryAction}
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

            <View style={styles.sequenceRow}>
              {timeline.stops.map((stop, stopIdx) => (
                <React.Fragment key={`${item.route_id}-${stop.terminalId}-${stopIdx}`}>
                  {stopIdx > 0 && <Text style={styles.sequenceArrow}>→</Text>}
                  <View
                    style={[
                      styles.stopChip,
                      stop.role === "transfer" && styles.stopChipTransfer,
                    ]}
                  >
                    <Text style={styles.stopChipText} numberOfLines={1}>
                      {stop.name}
                    </Text>
                  </View>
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
    gap: Spacing.sm,
  },
  headerStack: {
    gap: Spacing.sm,
  },
  disclaimerBanner: {
    backgroundColor: Colors.warningSoft,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  disclaimerText: {
    ...Typography.caption,
    color: Colors.warning,
    lineHeight: 17,
  },
  routeCard: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  routeCardSelected: {
    backgroundColor: Colors.primaryTint,
    borderColor: Colors.primary,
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
    flexDirection: "row",
    alignItems: "baseline",
    gap: Spacing.xs,
    flexShrink: 1,
  },
  totalTimeValue: {
    fontSize: 22,
    fontWeight: "800",
    color: Colors.primaryText,
    letterSpacing: -0.3,
  },
  totalTimeValueSelected: {
    color: Colors.primaryDark,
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
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
  },
  rankBadgeSelected: {
    backgroundColor: Colors.primary,
  },
  rankBadgeText: {
    ...Typography.caption,
    fontWeight: "700",
    color: Colors.secondaryText,
  },
  rankBadgeTextSelected: {
    color: Colors.onPrimary,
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
    color: Colors.primaryText,
    fontSize: 13,
  },
  metricDot: {
    color: Colors.mutedText,
    fontWeight: "700",
  },
  sequenceRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 5,
  },
  stopChip: {
    backgroundColor: Colors.surfaceSubtle,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  stopChipTransfer: {
    backgroundColor: Colors.surface,
    borderColor: Colors.primary,
  },
  stopChipText: {
    ...Typography.caption,
    color: Colors.primaryText,
    fontWeight: "600",
    maxWidth: 140,
  },
  sequenceArrow: {
    ...Typography.caption,
    color: Colors.primary,
    fontWeight: "800",
  },
  walkAndQueueRow: {
    gap: 4,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  walkSummaryText: {
    ...Typography.caption,
    color: Colors.secondaryText,
  },
  confidencePill: {
    alignSelf: "flex-start",
    backgroundColor: Colors.primarySoft,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
    marginTop: 2,
  },
  confidenceText: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.primaryDark,
  },
  confidenceUnavailableText: {
    fontSize: 11,
    color: Colors.mutedText,
  },
  stateBox: {
    alignItems: "center",
    justifyContent: "center",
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
    color: Colors.primaryDark,
    fontWeight: "600",
    textAlign: "center",
  },
  stateActions: {
    flexDirection: "row",
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  primaryAction: {
    backgroundColor: Colors.primary,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 10,
    borderRadius: Radius.md,
  },
  primaryActionText: {
    ...Typography.caption,
    color: Colors.onPrimary,
    fontWeight: "700",
    fontSize: 13,
  },
  secondaryAction: {
    backgroundColor: Colors.surfaceSubtle,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 10,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  secondaryActionText: {
    ...Typography.caption,
    color: Colors.primaryText,
    fontWeight: "700",
    fontSize: 13,
  },
});
