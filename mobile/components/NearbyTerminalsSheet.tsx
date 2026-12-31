import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  FlatList,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { NearbyTerminal } from "../hooks/useNearbyTerminals";
import {
  RoutePlanningErrorCode,
  RoutePlanningStatus,
} from "../hooks/useRoutePlanning";
import { LocationStatus } from "../hooks/useUserLocation";
import {
  AlternativeRoute,
  LocationKind,
  ResolvedTerminalEndpoint,
  RouteSearchPayload,
  Terminal,
} from "../services/terminalService";
import { QueueEstimate } from "../services/queueService";
import { Colors, Radius, Shadows, Spacing, Typography, Pressed } from "../theme";
import { QueueCorridor } from "./QueueEstimateCard";
import { formatDistance } from "../utils/geo";
import { GlassPanel } from "./GlassPanel";
import { MinibusIcon } from "./MinibusIcon";
import { RouteResultsPanel } from "./RouteResultsPanel";
import { TerminalDetailCard } from "./TerminalDetailCard";

const RADII = [1000, 2000, 5000];

function locationKindLabel(kind: LocationKind): string {
  switch (kind) {
    case "current_location":
      return "Current location";
    case "terminal":
      return "Terminal";
    case "place":
      return "Place";
  }
}

interface NearbyTerminalsSheetProps {
  collapsedHeight: number;
  expandedHeight: number;
  locationStatus: LocationStatus;
  locationError: string | null;
  terminals: NearbyTerminal[];
  terminalsLoading: boolean;
  terminalsError: string | null;
  hasFetched: boolean;
  radiusMeters: number;
  selectedTerminal: NearbyTerminal | null;
  confirmedTrip: RouteSearchPayload | null;
  routeStatus?: RoutePlanningStatus;
  routeError?: string | null;
  routeErrorCode?: RoutePlanningErrorCode | null;
  resolvedOrigin?: ResolvedTerminalEndpoint | null;
  resolvedDestination?: ResolvedTerminalEndpoint | null;
  alternatives?: AlternativeRoute[];
  selectedRouteId?: string | null;
  terminalMap?: Map<string, Terminal>;
  onSelectRoute?: (routeId: string) => void;
  onRetryRoutes?: () => void;
  queueCorridor?: QueueCorridor | null;
  queueEstimate?: QueueEstimate | null;
  queueEstimateLoading?: boolean;
  queueEstimateError?: string | null;
  onRetryQueueEstimate?: () => void;
  onReportQueue?: () => void;
  /** True while the live queue-updates socket is connected. */
  queueLive?: boolean;
  onEditTrip: () => void;
  onClearTrip: () => void;
  onChangeRadius: (radius: number) => void;
  onSelectTerminal: (terminal: NearbyTerminal) => void;
  onFocusTerminal: (terminal: NearbyTerminal) => void;
  onClearSelection: () => void;
  /** Tour highlight target (measured in App), on the sheet header. */
  headerTargetRef?: React.RefObject<View | null>;
  onRetryLocation: () => void;
  onOpenSettings: () => void;
  onRetryTerminals: () => void;
}

export function NearbyTerminalsSheet({
  collapsedHeight,
  expandedHeight,
  locationStatus,
  locationError,
  terminals,
  terminalsLoading,
  terminalsError,
  hasFetched,
  radiusMeters,
  selectedTerminal,
  confirmedTrip,
  routeStatus = "idle",
  routeError = null,
  routeErrorCode = null,
  resolvedOrigin = null,
  resolvedDestination = null,
  alternatives = [],
  selectedRouteId = null,
  terminalMap,
  onSelectRoute,
  onRetryRoutes,
  queueCorridor = null,
  queueEstimate = null,
  queueEstimateLoading = false,
  queueEstimateError = null,
  onRetryQueueEstimate,
  onReportQueue,
  queueLive = false,
  onEditTrip,
  onClearTrip,
  onChangeRadius,
  onSelectTerminal,
  onFocusTerminal,
  onClearSelection,
  headerTargetRef,
  onRetryLocation,
  onOpenSettings,
  onRetryTerminals,
}: NearbyTerminalsSheetProps) {
  const [sheetHeight] = useState(() => new Animated.Value(collapsedHeight));
  const currentHeightRef = useRef(collapsedHeight);
  const dragStartHeightRef = useRef(collapsedHeight);
  const boundsRef = useRef({ collapsedHeight, expandedHeight });
  const listRef = useRef<FlatList<NearbyTerminal>>(null);
  const reduceMotionRef = useRef(false);

  // Respect the system reduce-motion setting: snap instantly instead of
  // springing. Dragging itself stays 1:1 with the finger either way.
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) reduceMotionRef.current = enabled;
      })
      .catch(() => {});
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      (enabled) => {
        reduceMotionRef.current = enabled;
      },
    );
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    boundsRef.current = { collapsedHeight, expandedHeight };
  }, [collapsedHeight, expandedHeight]);

  useEffect(() => {
    const listenerId = sheetHeight.addListener(({ value }) => {
      currentHeightRef.current = value;
    });
    return () => {
      sheetHeight.removeListener(listenerId);
    };
  }, [sheetHeight]);

  const snapTo = useCallback(
    (target: number) => {
      if (reduceMotionRef.current) {
        sheetHeight.setValue(target);
        return;
      }
      Animated.spring(sheetHeight, {
        toValue: target,
        useNativeDriver: false,
        damping: 24,
        stiffness: 220,
      }).start();
    },
    [sheetHeight],
  );

  const [panResponder, setPanResponder] = useState<ReturnType<
    typeof PanResponder.create
  > | null>(null);

  useEffect(() => {
    setPanResponder(
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 4,
        onPanResponderGrant: () => {
          dragStartHeightRef.current = currentHeightRef.current;
        },
        onPanResponderMove: (_, gesture) => {
          const { collapsedHeight: minH, expandedHeight: maxH } =
            boundsRef.current;
          const next = Math.max(
            minH,
            Math.min(maxH, dragStartHeightRef.current - gesture.dy),
          );
          sheetHeight.setValue(next);
        },
        onPanResponderRelease: (_, gesture) => {
          const { collapsedHeight: minH, expandedHeight: maxH } =
            boundsRef.current;
          const mid = (minH + maxH) / 2;
          const projected = currentHeightRef.current - gesture.vy * 80;
          snapTo(projected >= mid ? maxH : minH);
        },
      }),
    );
  }, [sheetHeight, snapTo]);

  // Keep selected terminal visible in the list when selected via a map marker.
  useEffect(() => {
    if (!selectedTerminal || terminals.length === 0) return;
    const index = terminals.findIndex((t) => t.id === selectedTerminal.id);
    if (index >= 0) {
      listRef.current?.scrollToIndex({
        index,
        animated: true,
        viewPosition: 0.2,
      });
    }
  }, [selectedTerminal, terminals]);

  const hasConfirmedTrip = confirmedTrip !== null;
  useEffect(() => {
    snapTo(hasConfirmedTrip ? expandedHeight : collapsedHeight);
  }, [hasConfirmedTrip, expandedHeight, collapsedHeight, snapTo]);

  const toggleExpand = () => {
    const mid = (collapsedHeight + expandedHeight) / 2;
    snapTo(
      currentHeightRef.current >= mid ? collapsedHeight : expandedHeight,
    );
  };

  const isLocationPending =
    locationStatus === "not_requested" ||
    locationStatus === "requesting_permission" ||
    locationStatus === "permission_granted" ||
    locationStatus === "enabling_services" ||
    locationStatus === "locating";

  const hasLocationProblem =
    locationStatus === "permission_denied" ||
    locationStatus === "permanently_denied" ||
    locationStatus === "services_disabled" ||
    locationStatus === "services_prompt_declined" ||
    locationStatus === "error";

  const isRouteLoading =
    confirmedTrip !== null &&
    (routeStatus === "resolving" || routeStatus === "loading_routes");

  const countLabel = (() => {
    if (confirmedTrip) {
      if (routeStatus === "resolving") return "Finding nearest terminals…";
      if (routeStatus === "loading_routes") return "Calculating routes…";
      if (routeStatus === "ready") {
        return `${alternatives.length} option${alternatives.length === 1 ? "" : "s"} found`;
      }
      if (routeStatus === "no_routes") return "No route found";
      if (routeStatus === "error") return "Route unavailable";
      return "Calculating routes…";
    }
    if (isLocationPending && terminals.length === 0) {
      if (locationStatus === "enabling_services") {
        return "Enabling location…";
      }
      return "Locating you…";
    }
    if (hasLocationProblem && terminals.length === 0) {
      return "Location needed";
    }
    if (terminalsLoading && terminals.length === 0) {
      return "Searching nearby…";
    }
    return `${terminals.length} terminal${terminals.length === 1 ? "" : "s"} found`;
  })();

  const renderLocationPending = () => {
    let title = "Finding your current location…";
    let body =
      "Using device GPS to discover the closest taxi terminals around you.";

    if (
      locationStatus === "not_requested" ||
      locationStatus === "requesting_permission"
    ) {
      title = "Requesting location permission…";
      body =
        "Allow location access so Taxi Connect can find nearby taxi terminals.";
    } else if (
      locationStatus === "permission_granted" ||
      locationStatus === "enabling_services"
    ) {
      title = "Turn on location services";
      body =
        "Confirm the system prompt to enable location and show nearby terminals.";
    }

    return (
      <View style={styles.stateBox}>
        <ActivityIndicator color={Colors.primary} size="small" />
        <Text style={styles.stateTitle}>{title}</Text>
        <Text style={styles.stateBody}>{body}</Text>
      </View>
    );
  };

  const renderLocationProblem = () => {
    if (locationStatus === "permanently_denied") {
      return (
        <View style={styles.stateBox}>
          <Text style={styles.stateTitle}>Location permission is off</Text>
          <Text style={styles.stateBody}>
            {locationError ??
              "Location access is blocked. Enable it in Settings to find nearby terminals."}
          </Text>
          <View style={styles.stateActions}>
            <Pressable
              accessibilityRole="button"
              onPress={onOpenSettings}
              style={({ pressed }) => [
                styles.primaryAction,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.primaryActionText}>Open settings</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={onRetryLocation}
              style={({ pressed }) => [
                styles.secondaryAction,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.secondaryActionText}>Check again</Text>
            </Pressable>
          </View>
        </View>
      );
    }

    if (locationStatus === "permission_denied") {
      return (
        <View style={styles.stateBox}>
          <Text style={styles.stateTitle}>Location permission needed</Text>
          <Text style={styles.stateBody}>
            {locationError ??
              "Allow location access to find taxi terminals near you."}
          </Text>
          <View style={styles.stateActions}>
            <Pressable
              accessibilityRole="button"
              onPress={onRetryLocation}
              style={({ pressed }) => [
                styles.primaryAction,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.primaryActionText}>Allow location</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={onOpenSettings}
              style={({ pressed }) => [
                styles.secondaryAction,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.secondaryActionText}>Open settings</Text>
            </Pressable>
          </View>
        </View>
      );
    }

    if (
      locationStatus === "services_prompt_declined" ||
      locationStatus === "services_disabled"
    ) {
      const title =
        locationStatus === "services_prompt_declined"
          ? "Location services needed"
          : "Turn on device location";
      return (
        <View style={styles.stateBox}>
          <Text style={styles.stateTitle}>{title}</Text>
          <Text style={styles.stateBody}>
            {locationError ??
              "Turn on location services so we can show your position and nearby taxi terminals."}
          </Text>
          <View style={styles.stateActions}>
            <Pressable
              accessibilityRole="button"
              onPress={onRetryLocation}
              style={({ pressed }) => [
                styles.primaryAction,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.primaryActionText}>Turn on location</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={onOpenSettings}
              style={({ pressed }) => [
                styles.secondaryAction,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.secondaryActionText}>Open settings</Text>
            </Pressable>
          </View>
        </View>
      );
    }

    return (
      <View style={styles.stateBox}>
        <Text style={styles.stateTitle}>Could not get your location</Text>
        <Text style={styles.stateBody}>
          {locationError ??
            "Unable to obtain GPS coordinates right now. Move to an open area or try again."}
        </Text>
        <View style={styles.stateActions}>
          <Pressable
            accessibilityRole="button"
            onPress={onRetryLocation}
            style={({ pressed }) => [
                styles.primaryAction,
                pressed && styles.pressed,
              ]}
          >
            <Text style={styles.primaryActionText}>Try again</Text>
          </Pressable>
        </View>
      </View>
    );
  };

  const renderContent = () => {
    if (isLocationPending && terminals.length === 0) {
      return renderLocationPending();
    }

    if (hasLocationProblem && terminals.length === 0) {
      return renderLocationProblem();
    }

    if (terminalsLoading && terminals.length === 0) {
      return (
        <View style={styles.stateBox}>
          <ActivityIndicator color={Colors.primary} size="small" />
          <Text style={styles.stateTitle}>Loading nearby terminals…</Text>
          <Text style={styles.stateBody}>
            Checking terminals within {radiusMeters / 1000} km of your position.
          </Text>
        </View>
      );
    }

    if (terminalsError && terminals.length === 0) {
      return (
        <View style={styles.stateBox}>
          <Text style={styles.stateTitle}>Could not load terminals</Text>
          <Text style={styles.stateBody}>{terminalsError}</Text>
          <View style={styles.stateActions}>
            <Pressable
              accessibilityRole="button"
              onPress={onRetryTerminals}
              style={({ pressed }) => [
                styles.primaryAction,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.primaryActionText}>Retry</Text>
            </Pressable>
          </View>
        </View>
      );
    }

    if (hasFetched && !terminalsLoading && terminals.length === 0) {
      return (
        <View style={styles.stateBox}>
          <MinibusIcon size={64} />
          <Text style={styles.stateTitle}>No nearby terminals found</Text>
          <Text style={styles.stateBody}>
            No taxi terminals were found within {radiusMeters / 1000} km of your
            location.
          </Text>
          <View style={styles.stateActions}>
            {radiusMeters < 5000 && (
              <Pressable
                accessibilityRole="button"
                onPress={() => onChangeRadius(5000)}
                style={({ pressed }) => [
                styles.primaryAction,
                pressed && styles.pressed,
              ]}
              >
                <Text style={styles.primaryActionText}>Search 5 km</Text>
              </Pressable>
            )}
            <Pressable
              accessibilityRole="button"
              onPress={onRetryTerminals}
              style={({ pressed }) => [
                styles.secondaryAction,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.secondaryActionText}>Retry</Text>
            </Pressable>
          </View>
        </View>
      );
    }

    return (
      <FlatList
        ref={listRef}
        data={terminals}
        keyExtractor={(item) => item.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        onScrollToIndexFailed={() => {}}
        ListHeaderComponent={
          <>
            {terminalsError && (
              <View style={styles.inlineWarning}>
                <Text style={styles.inlineWarningText}>{terminalsError}</Text>
                <Pressable onPress={onRetryTerminals}>
                  <Text style={styles.inlineRetryText}>Retry</Text>
                </Pressable>
              </View>
            )}
            {selectedTerminal && (
              <TerminalDetailCard
                terminal={selectedTerminal}
                onFocusTerminal={onFocusTerminal}
                onClose={onClearSelection}
              />
            )}
          </>
        }
        renderItem={({ item }) => {
          const isSelected = selectedTerminal?.id === item.id;
          return (
            <Pressable
              accessibilityRole="button"
              onPress={() => onSelectTerminal(item)}
              style={({ pressed }) => [
                styles.terminalRow,
                isSelected && styles.terminalRowSelected,
                pressed && styles.terminalRowPressed,
              ]}
            >
              <View
                style={[
                  styles.rowIcon,
                  isSelected && styles.rowIconSelected,
                ]}
              >
                <MinibusIcon size={34} />
              </View>
              <View style={styles.rowTextWrap}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={styles.rowSubtitle}>Taxi terminal</Text>
              </View>
              <View style={styles.distancePill}>
                <Text style={styles.distanceText}>
                  {formatDistance(item.distanceMeters)}
                </Text>
              </View>
            </Pressable>
          );
        }}
      />
    );
  };

  return (
    <Animated.View style={[styles.sheet, { height: sheetHeight }]}>
      <GlassPanel borderRadius={Radius.sheet} style={styles.sheetGlass}>
      <View {...(panResponder?.panHandlers ?? {})} style={styles.dragArea}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Toggle nearby terminals sheet"
          onPress={toggleExpand}
          style={({ pressed }) => [styles.handleHitbox, pressed && Pressed]}
        >
          <View style={styles.handle} />
        </Pressable>

        <View style={styles.headerRow} ref={headerTargetRef}>
          <View style={styles.headingWrap}>
            <Text style={styles.heading}>
              {confirmedTrip ? "Route options" : "Nearby terminals"}
            </Text>
            <View style={styles.countRow}>
              <Text style={styles.countText}>{countLabel}</Text>
              {(confirmedTrip
                ? isRouteLoading
                : terminalsLoading && terminals.length > 0) && (
                <ActivityIndicator color={Colors.primary} size="small" />
              )}
            </View>
          </View>

          {!confirmedTrip && (
            <View style={styles.radiusGroup}>
              {RADII.map((radius) => {
                const active = radiusMeters === radius;
                return (
                  <Pressable
                    key={radius}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => onChangeRadius(radius)}
                    style={({ pressed }) => [
                      styles.radiusPill,
                      active && styles.radiusPillActive,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.radiusText,
                        active && styles.radiusTextActive,
                      ]}
                    >
                      {radius / 1000} km
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
      </View>

      <View style={styles.body}>
        {confirmedTrip && (
          <View style={styles.tripCard} testID="confirmed-trip-card">
            <View style={styles.tripCardHeader}>
              <Text style={styles.tripCardEyebrow}>SELECTED TRIP</Text>
              <View style={styles.tripCardActions}>
                <Pressable
                  accessibilityRole="button"
                  testID="edit-trip-button"
                  onPress={onEditTrip}
                  style={({ pressed }) => [styles.tripEditButton, pressed && Pressed]}
                >
                  <Text style={styles.tripEditText}>Modify</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  testID="trip-clear-button"
                  onPress={onClearTrip}
                  style={({ pressed }) => [styles.tripClearButton, pressed && Pressed]}
                >
                  <Text style={styles.tripClearText}>Clear</Text>
                </Pressable>
              </View>
            </View>
            <Text style={styles.tripRouteTitle} numberOfLines={2}>
              {confirmedTrip.origin.name} → {confirmedTrip.destination.name}
            </Text>
            {resolvedOrigin && resolvedDestination ? (
              <Text style={styles.tripRouteMeta} testID="resolved-terminals-summary">
                Board {resolvedOrigin.terminal.name}
                {resolvedOrigin.walkingDistanceMeters >= 15
                  ? ` (${formatDistance(resolvedOrigin.walkingDistanceMeters)} walk)`
                  : ""}
                {" → "}
                Alight {resolvedDestination.terminal.name}
                {resolvedDestination.walkingDistanceMeters >= 15
                  ? ` (${formatDistance(resolvedDestination.walkingDistanceMeters)} walk)`
                  : ""}
              </Text>
            ) : (
              <Text style={styles.tripRouteMeta}>
                {locationKindLabel(confirmedTrip.origin.type)} to{" "}
                {locationKindLabel(confirmedTrip.destination.type)}
              </Text>
            )}
          </View>
        )}
        {confirmedTrip ? (
          <RouteResultsPanel
            trip={confirmedTrip}
            status={routeStatus}
            error={routeError}
            errorCode={routeErrorCode}
            resolvedOrigin={resolvedOrigin}
            resolvedDestination={resolvedDestination}
            alternatives={alternatives}
            selectedRouteId={selectedRouteId}
            terminalMap={terminalMap ?? new Map()}
            onSelectRoute={onSelectRoute ?? (() => {})}
            onRetry={onRetryRoutes ?? (() => {})}
            onEditTrip={onEditTrip}
            queueCorridor={queueCorridor}
            queueEstimate={queueEstimate}
            queueEstimateLoading={queueEstimateLoading}
            queueEstimateError={queueEstimateError}
            onRetryQueueEstimate={onRetryQueueEstimate}
            onReportQueue={onReportQueue}
            queueLive={queueLive}
          />
        ) : (
          renderContent()
        )}
      </View>
      </GlassPanel>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: "absolute",
    left: Spacing.md,
    right: Spacing.md,
    bottom: Spacing.md,
    borderRadius: Radius.sheet,
    zIndex: 25,
    ...Shadows.sheet,
  },
  sheetGlass: {
    flex: 1,
  },
  dragArea: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  handleHitbox: {
    alignItems: "center",
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
    minHeight: 44,
    justifyContent: "center",
  },
  handle: {
    width: 48,
    height: 5,
    borderRadius: Radius.pill,
    backgroundColor: Colors.handle,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.sm,
  },
  headingWrap: {
    flex: 1,
  },
  heading: {
    fontSize: 17,
    fontWeight: "600",
    color: Colors.primaryText,
  },
  countRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 2,
  },
  countText: {
    ...Typography.caption,
    color: Colors.secondaryText,
  },
  radiusGroup: {
    flexDirection: "row",
    gap: 6,
  },
  radiusPill: {
    paddingHorizontal: 10,
    minHeight: 44,
    justifyContent: "center",
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
  },
  radiusPillActive: {
    backgroundColor: Colors.accent,
    borderColor: Colors.accent,
  },
  radiusText: {
    fontSize: 13,
    fontWeight: "700",
    color: Colors.secondaryText,
  },
  radiusTextActive: {
    color: Colors.onAccent,
  },
  body: {
    flex: 1,
    paddingHorizontal: Spacing.lg,
  },
  listContent: {
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  terminalRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.surfaceSubtle,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    minHeight: 72,
    marginBottom: 10,
    gap: Spacing.md,
  },
  terminalRowSelected: {
    borderColor: Colors.accent,
    backgroundColor: Colors.primaryTint,
  },
  terminalRowPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.98 }],
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.97 }],
  },
  distancePill: {
    backgroundColor: Colors.primarySoft,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
  },
  rowIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  rowIconSelected: {
    backgroundColor: Colors.primarySoft,
    borderColor: Colors.accent,
  },
  rowTextWrap: {
    flex: 1,
  },
  rowTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: Colors.primaryText,
  },
  rowSubtitle: {
    ...Typography.caption,
    color: Colors.secondaryText,
    marginTop: 2,
  },
  distanceText: {
    fontSize: 13,
    fontWeight: "700",
    color: Colors.accent,
  },
  stateBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.xl,
    gap: Spacing.sm,
  },
  stateTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: Colors.primaryText,
    textAlign: "center",
  },
  stateBody: {
    ...Typography.body,
    color: Colors.secondaryText,
    textAlign: "center",
    lineHeight: 20,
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
    minHeight: 48,
    justifyContent: "center",
    borderRadius: Radius.pill,
  },
  primaryActionText: {
    color: Colors.onAccent,
    fontWeight: "700",
    fontSize: 14,
  },
  secondaryAction: {
    backgroundColor: Colors.surfaceSubtle,
    paddingHorizontal: Spacing.xl,
    minHeight: 48,
    justifyContent: "center",
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
  },
  secondaryActionText: {
    color: Colors.primaryText,
    fontWeight: "700",
    fontSize: 14,
  },
  inlineWarning: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: Colors.errorSoft,
    borderRadius: 24,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    marginBottom: 10,
    gap: Spacing.sm,
  },
  inlineWarningText: {
    flex: 1,
    ...Typography.caption,
    color: Colors.error,
  },
  inlineRetryText: {
    ...Typography.caption,
    color: Colors.error,
    fontWeight: "800",
    paddingVertical: 10,
  },
  tripCard: {
    marginTop: Spacing.md,
    backgroundColor: Colors.primaryTint,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: Colors.accent,
    padding: Spacing.lg,
    gap: 4,
  },
  tripCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  tripCardEyebrow: {
    fontSize: 10,
    fontWeight: "800",
    color: Colors.accent,
    letterSpacing: 0.8,
  },
  tripCardActions: {
    flexDirection: "row",
    gap: Spacing.sm,
  },
  tripEditButton: {
    backgroundColor: Colors.accent,
    paddingHorizontal: Spacing.lg,
    minHeight: 44,
    justifyContent: "center",
    borderRadius: Radius.pill,
  },
  tripEditText: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.onAccent,
  },
  tripClearButton: {
    backgroundColor: Colors.surfaceSubtle,
    paddingHorizontal: Spacing.lg,
    minHeight: 44,
    justifyContent: "center",
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
  },
  tripClearText: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.secondaryText,
  },
  tripRouteTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: Colors.primaryText,
  },
  tripRouteMeta: {
    ...Typography.caption,
    color: Colors.secondaryText,
    lineHeight: 17,
  },
});
