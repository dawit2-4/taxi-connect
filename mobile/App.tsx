import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  Pressable,
  Linking,
  Platform,
} from "react-native";
import { Map, Camera, Marker, GeoJSONSource, Layer } from "@maplibre/maplibre-react-native";
import * as Location from "expo-location";

import {
  fetchNearbyTerminals,
  fetchRouteAlternatives,
  Terminal,
  AlternativeRoute,
  RouteSegment,
} from "./services/terminalService";
import { Colors, Spacing, Radius, Typography } from "./theme";

const MAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";

const DEFAULT_LOCATION = {
  latitude: 9.03,
  longitude: 38.74,
};

const RADII = [2000, 5000, 10000];

export default function App() {
  const [location, setLocation] = useState(DEFAULT_LOCATION);
  const [terminals, setTerminals] = useState<Terminal[]>([]);

  const [selectedOrigin, setSelectedOrigin] = useState<string | null>(null);
  const [selectedDestination, setSelectedDestination] = useState<string | null>(null);

  const [routeAlternatives, setRouteAlternatives] = useState<AlternativeRoute[] | null>(null);
  const [selectedRoute, setSelectedRoute] = useState<AlternativeRoute | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deniedPermission, setDeniedPermission] = useState(false);
  const [servicesDisabled, setServicesDisabled] = useState(false);
  const [searchRadius, setSearchRadius] = useState(2000);

  const cameraRef = useRef<any>(null);

  const terminalCoords = useMemo(() => {
    const map: Record<string, [number, number]> = {};
    terminals.forEach((t) => {
      map[t.id] = [t.longitude, t.latitude];
    });
    return map;
  }, [terminals]);

  const routeCoordinates = useMemo(() => {
    if (!selectedRoute || selectedRoute.segments.length === 0) return [];
    const coords: [number, number][] = [];
    const firstFrom = terminalCoords[selectedRoute.segments[0].from_terminal_id];
    if (firstFrom) coords.push(firstFrom);
    for (const seg of selectedRoute.segments) {
      const to = terminalCoords[seg.to_terminal_id];
      if (to) coords.push(to);
    }
    return coords;
  }, [selectedRoute, terminalCoords]);

  const loadMapData = useCallback(async (radiusToSearch = 2000) => {
    // Yield to the microtask queue so state updates triggered from effects
    // are not synchronous within the effect body.
    await Promise.resolve();

    setLoading(true);
    setErrorMsg(null);
    setDeniedPermission(false);
    setServicesDisabled(false);

    try {
      let activeCoords = DEFAULT_LOCATION;

      const permission = await Location.requestForegroundPermissionsAsync();

      // Location is optional: keep the Addis Ababa fallback if permission
      // is denied so users can still access the map and other features.
      if (permission.status !== "granted") {
        setDeniedPermission(true);
      } else {
        const enabled = await Location.hasServicesEnabledAsync();

        if (!enabled) {
          setServicesDisabled(true);
        } else {
          try {
            if (Platform.OS === "android") {
              await Location.enableNetworkProviderAsync().catch(() => {});
            }

            const lastLocation = await Location.getLastKnownPositionAsync();

            if (lastLocation) {
              activeCoords = {
                latitude: lastLocation.coords.latitude,
                longitude: lastLocation.coords.longitude,
              };
            }

            try {
              const currentLocation = await Location.getCurrentPositionAsync({
                accuracy: Location.Accuracy.Balanced,
              });

              activeCoords = {
                latitude: currentLocation.coords.latitude,
                longitude: currentLocation.coords.longitude,
              };
            } catch (locationError) {
              console.warn(
                "Could not obtain a fresh location; using the available fallback.",
                locationError,
              );
            }
          } catch (locationError) {
            console.warn("Location lookup failed:", locationError);
          }
        }
      }

      setLocation(activeCoords);
      setSearchRadius(radiusToSearch);

      const nearbyTerminals = await fetchNearbyTerminals(
        activeCoords.latitude,
        activeCoords.longitude,
        radiusToSearch,
      );

      setTerminals(nearbyTerminals ?? []);
    } catch (error) {
      console.error("Failed to load map data:", error);
      setErrorMsg(
        "Unable to load nearby taxi terminals. Check your connection and try again.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await loadMapData(2000);
    })();
  }, [loadMapData]);

  const originName = terminals.find((t) => t.id === selectedOrigin)?.name ?? "";
  const destinationName =
    terminals.find((t) => t.id === selectedDestination)?.name ?? "";

  // Fetch route alternatives when both origin and destination are selected
  useEffect(() => {
    if (!selectedOrigin || !selectedDestination) {
      return;
    }

    let cancelled = false;

    void (async () => {
      try {
        const alternatives = await fetchRouteAlternatives(
          selectedOrigin,
          selectedDestination,
        );
        if (cancelled) return;
        setRouteAlternatives(alternatives);
        if (alternatives.length > 0) {
          setSelectedRoute(alternatives[0]);
        }
      } catch (error) {
        if (cancelled) return;
        setRouteError(error instanceof Error ? error.message : "Failed to load routes");
        setRouteAlternatives(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedOrigin, selectedDestination]);

  const handleSelectTerminal = useCallback((terminalId: string) => {
    if (!selectedOrigin) {
      // First selection: origin
      setSelectedOrigin(terminalId);
      setSelectedDestination(null);
      setRouteAlternatives(null);
      setSelectedRoute(null);
      setRouteError(null);
    } else if (!selectedDestination) {
      // Second selection: destination (cannot be the same terminal)
      if (terminalId === selectedOrigin) return;
      setSelectedDestination(terminalId);
    } else {
      // Both set: reset with the new terminal as origin
      setSelectedOrigin(terminalId);
      setSelectedDestination(null);
      setRouteAlternatives(null);
      setSelectedRoute(null);
      setRouteError(null);
    }
  }, [selectedOrigin, selectedDestination]);

  const handleRadiusChange = (radius: number) => {
    void loadMapData(radius);
  };

  const openSettings = () => {
    void Linking.openSettings();
  };

  const formatRadius = (radius: number) => {
    return `${radius / 1000} km`;
  };

  const renderActionButton = (label: string, onPress: () => void) => (
    <Pressable style={styles.actionButton} onPress={onPress}>
      <Text style={styles.actionButtonText}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={styles.container}>
      {/* Map */}
      <Map style={styles.map} mapStyle={MAP_STYLE} attribution logo>
        <Camera
          ref={cameraRef}
          initialViewState={{
            center: [location.longitude, location.latitude],
            zoom: 12,
          }}
        />

        {/* User's current location: blue dot */}
        <Marker
          id="user-location"
          lngLat={[location.longitude, location.latitude]}
        >
          <View style={styles.userLocationOuter}>
            <View style={styles.userLocationInner} />
          </View>
        </Marker>

        {/* Nearby taxi terminals */}
        {terminals.map((terminal) => (
          <Marker
            key={terminal.id}
            id={terminal.id}
            lngLat={[terminal.longitude, terminal.latitude]}
            onPress={() => handleSelectTerminal(terminal.id)}
          >
            <Pressable
              onPress={() => handleSelectTerminal(terminal.id)}
              style={[
                styles.markerContainer,
                terminal.id === selectedOrigin && styles.originMarker,
                terminal.id === selectedDestination && styles.destinationMarker,
              ]}
            >
              <View style={styles.marker}>
                <Text style={styles.markerText}>🚕</Text>
              </View>

              <View style={styles.markerLabel}>
                <Text style={styles.markerLabelText} numberOfLines={1}>
                  {terminal.name}
                </Text>
              </View>
            </Pressable>
          </Marker>
        ))}

        {/* Selected route line drawn on the map */}
        {selectedRoute && routeCoordinates.length > 0 && (
          <>
            <GeoJSONSource
              id="route-source"
              data={{
                type: "FeatureCollection",
                features: [
                  {
                    type: "Feature",
                    properties: {},
                    geometry: {
                      type: "LineString",
                      coordinates: routeCoordinates,
                    },
                  },
                ],
              }}
            />
            <Layer
              type="line"
              id="route-line"
              source="route-source"
              paint={{
                "line-color": Colors.primary,
                "line-width": 4,
              }}
              layout={{
                "line-cap": "round",
                "line-join": "round",
              }}
            />
          </>
        )}
      </Map>

      {/* Top information panel */}
      <View style={styles.topPanel}>
        <View style={styles.headerRow}>
          <View style={styles.headerTextContainer}>
            <Text style={styles.appTitle}>Taxi Connect</Text>
            <Text style={styles.subtitle}>Find nearby taxi terminals</Text>
          </View>

          <Pressable
            style={styles.refreshButton}
            onPress={() => void loadMapData(searchRadius)}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator size="small" color={Colors.primary} />
            ) : (
              <Text style={styles.refreshText}>↻ Refresh</Text>
            )}
          </Pressable>
        </View>

        <View style={styles.terminalCountContainer}>
          <Text style={styles.terminalCount}>{terminals.length}</Text>
          <Text style={styles.terminalCountLabel}>
            {terminals.length === 1 ? "terminal found" : "terminals found"}
          </Text>
        </View>

        <Text style={styles.radiusTitle}>Search radius</Text>

        <View style={styles.radiusRow}>
          {RADII.map((radius) => {
            const isSelected = searchRadius === radius;

            return (
              <Pressable
                key={radius}
                style={[
                  styles.radiusButton,
                  isSelected && styles.radiusButtonSelected,
                ]}
                onPress={() => handleRadiusChange(radius)}
                disabled={loading}
              >
                <Text
                  style={[
                    styles.radiusButtonText,
                    isSelected && styles.radiusButtonTextSelected,
                  ]}
                >
                  {formatRadius(radius)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Terminal selector: pick origin and destination */}
      <View style={styles.terminalSelector}>
        {terminals.map((terminal) => (
          <Pressable
            key={terminal.id}
            style={[
              styles.selectorItem,
              terminal.id === selectedOrigin && styles.selectedOriginChip,
              terminal.id === selectedDestination && styles.selectedDestinationChip,
            ]}
            onPress={() => handleSelectTerminal(terminal.id)}
          >
            <Text style={styles.selectorItemText}>
              {terminal.name}
              {terminal.id === selectedOrigin && " (origin)"}
              {terminal.id === selectedDestination && " (destination)"}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* Route selection: chosen origin and destination */}
      {(selectedOrigin || selectedDestination) && (
        <View style={styles.routePanel}>
          <Text style={styles.routeLabel}>Route</Text>
          <View style={styles.routeRow}>
            <Text style={styles.routeStop}>{originName}</Text>
            <Text style={styles.routeArrow}>&#8594;</Text>
            <Text style={styles.routeStop}>{destinationName}</Text>
          </View>
        </View>
      )}

      {/* Route error */}
      {routeError && (
        <View style={styles.routeError}>
          <Text style={styles.routeErrorText}>{routeError}</Text>
        </View>
      )}

      {/* Route alternatives: list of routes with segments and queue estimates */}
      {selectedOrigin && selectedDestination && routeAlternatives && (
        <View style={styles.routeAlternativesList}>
          <Text style={styles.alternativeHeader}>
            {routeAlternatives.length} route{routeAlternatives.length !== 1 ? "s" : ""} available
          </Text>
          {routeAlternatives.map((route) => (
            <Pressable
              key={route.route_id}
              style={[
                styles.alternativeItem,
                selectedRoute?.route_id === route.route_id && styles.selectedAlternative,
              ]}
              onPress={() => setSelectedRoute(route)}
            >
              <Text style={styles.alternativeTitle}>
                Route {route.hop_count} hop{route.hop_count !== 1 ? "s" : ""}
              </Text>
              <View style={styles.routeStats}>
                <View style={styles.statItem}>
                  <Text style={styles.statLabel}>Total time</Text>
                  <Text style={styles.statValue}>{route.total_time_minutes} min</Text>
                </View>
                <View style={styles.statItem}>
                  <Text style={styles.statLabel}>Travel</Text>
                  <Text style={styles.statValue}>{route.total_travel_time_minutes} min</Text>
                </View>
                <View style={styles.statItem}>
                  <Text style={styles.statLabel}>Wait</Text>
                  <Text style={styles.statValue}>{route.total_estimated_wait_minutes} min</Text>
                </View>
              </View>
              <View style={styles.segmentList}>
                {route.segments.map((seg: RouteSegment, i: number) => (
                  <View key={i} style={styles.segmentItem}>
                    <Text style={styles.segmentTime}>
                      {i + 1}. {seg.travel_time_minutes} min travel
                      {seg.estimated_wait_minutes != null &&
                        ` • ${seg.estimated_wait_minutes} min wait`}
                    </Text>
                  </View>
                ))}
              </View>
            </Pressable>
          ))}
          {routeAlternatives.length === 0 && (
            <Text style={styles.emptyText}>
              No routes found between these terminals.
            </Text>
          )}
        </View>
      )}

      {/* Loading indicator */}
      {loading && (
        <View style={styles.loadingPanel}>
          <ActivityIndicator size="small" color={Colors.primary} />
          <Text style={styles.loadingText}>Finding nearby terminals...</Text>
        </View>
      )}

      {/* Error and permission messages */}
      {!loading && errorMsg && (
        <View style={styles.errorPanel}>
          <Text style={styles.errorTitle}>
            {deniedPermission
              ? "Location permission needed"
              : servicesDisabled
                ? "Location is turned off"
                : "Something went wrong"}
          </Text>

          <Text style={styles.errorText}>{errorMsg}</Text>

          {deniedPermission || servicesDisabled
            ? renderActionButton("Open Settings", openSettings)
            : renderActionButton(
                "Try Again",
                () => void loadMapData(searchRadius),
              )}
        </View>
      )}

      {/* Empty results */}
      {!loading && !errorMsg && terminals.length === 0 && (
        <View style={styles.emptyPanel}>
          <Text style={styles.emptyTitle}>No terminals found</Text>
          <Text style={styles.emptyText}>
            Try increasing the search radius to find terminals farther away.
          </Text>
        </View>
      )}

      {/* Current location button */}
      <Pressable
        style={styles.myLocationButton}
        onPress={() => {
          cameraRef.current?.setStop?.({
            center: [location.longitude, location.latitude],
            zoom: 14,
            animationDuration: 800,
          });
        }}
      >
        <Text style={styles.myLocationIcon}>◎</Text>
        <Text style={styles.myLocationText}>My location</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },

  map: {
    flex: 1,
  },

  topPanel: {
    position: "absolute",
    top: 48,
    left: Spacing.md,
    right: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    elevation: 5,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 5,
  },

  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },

  headerTextContainer: {
    flex: 1,
  },

  appTitle: {
    ...Typography.h1,
    color: Colors.primaryText,
    fontWeight: "700",
    fontSize: 22,
  },

  subtitle: {
    ...Typography.body,
    color: Colors.secondaryText,
    marginTop: 3,
  },

  refreshButton: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.md,
    backgroundColor: Colors.background,
  },

  refreshText: {
    color: Colors.primary,
    fontWeight: "600",
  },

  terminalCountContainer: {
    flexDirection: "row",
    alignItems: "baseline",
    marginTop: Spacing.md,
    gap: 6,
  },

  terminalCount: {
    fontSize: 24,
    fontWeight: "700",
    color: Colors.primary,
  },

  terminalCountLabel: {
    ...Typography.body,
    color: Colors.secondaryText,
  },

  radiusTitle: {
    ...Typography.body,
    color: Colors.primaryText,
    fontWeight: "600",
    marginTop: Spacing.md,
    marginBottom: Spacing.sm,
  },

  radiusRow: {
    flexDirection: "row",
    gap: Spacing.sm,
  },

  radiusButton: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.background,
  },

  radiusButtonSelected: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },

  radiusButtonText: {
    fontSize: 13,
    color: Colors.primaryText,
    fontWeight: "600",
  },

  radiusButtonTextSelected: {
    color: "#FFFFFF",
  },

  // Blue dot representing the user's current location
  userLocationOuter: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "rgba(66, 133, 244, 0.20)",
    alignItems: "center",
    justifyContent: "center",
  },

  userLocationInner: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: "#4285F4",
    borderWidth: 3,
    borderColor: "#FFFFFF",
    elevation: 5,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 3,
  },

  // Taxi terminal markers
  markerContainer: {
    alignItems: "center",
  },

  originMarker: {
    borderColor: Colors.primary,
    borderWidth: 3,
  },

  destinationMarker: {
    borderColor: "#FF6B6B",
    borderWidth: 3,
  },

  marker: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: Colors.primary,
    elevation: 4,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 3,
  },

  markerText: {
    fontSize: 20,
  },

  markerLabel: {
    maxWidth: 130,
    marginTop: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    backgroundColor: Colors.surface,
    borderRadius: Radius.sm,
    elevation: 2,
  },

  markerLabelText: {
    fontSize: 11,
    fontWeight: "600",
    color: Colors.primaryText,
  },

  // Terminal selector chips
  terminalSelector: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    marginVertical: Spacing.sm,
  },

  selectorItem: {
    padding: 12,
    borderRadius: 8,
    margin: 4,
    backgroundColor: Colors.surface,
    elevation: 2,
  },

  selectedOriginChip: {
    borderColor: Colors.primary,
    borderWidth: 2,
  },

  selectedDestinationChip: {
    borderColor: "#FF6B6B",
    borderWidth: 2,
  },

  selectorItemText: {
    ...Typography.body,
    color: Colors.primaryText,
    fontWeight: "600",
  },

  routePanel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: Spacing.md,
    marginTop: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    alignSelf: "center",
    width: "85%",
  },

  routeLabel: {
    ...Typography.caption,
    color: Colors.secondaryText,
  },

  routeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
    flexWrap: "wrap",
  },

  routeStop: {
    ...Typography.body,
    color: Colors.primaryText,
    fontWeight: "600",
  },

  routeArrow: {
    color: Colors.primary,
    fontWeight: "700",
  },

  routeError: {
    padding: Spacing.md,
    backgroundColor: "#FEE2E2",
    borderRadius: Radius.md,
    marginHorizontal: Spacing.md,
    marginVertical: Spacing.sm,
    alignSelf: "center",
    width: "85%",
    elevation: 2,
  },

  routeErrorText: {
    ...Typography.body,
    color: Colors.error,
  },

  routeAlternativesList: {
    paddingHorizontal: Spacing.md,
    marginVertical: Spacing.sm,
  },

  alternativeHeader: {
    ...Typography.body,
    color: Colors.primaryText,
    fontWeight: "600",
    marginBottom: Spacing.sm,
  },

  alternativeItem: {
    padding: 12,
    borderRadius: 8,
    backgroundColor: Colors.background,
    marginVertical: 4,
    elevation: 2,
    borderWidth: 1,
    borderColor: Colors.border,
  },

  selectedAlternative: {
    borderColor: Colors.primary,
    borderWidth: 2,
    backgroundColor: "#F0FFF0",
  },

  alternativeTitle: {
    ...Typography.body,
    color: Colors.primaryText,
    fontWeight: "600",
    marginBottom: Spacing.xs,
  },

  routeStats: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: Spacing.sm,
  },

  statItem: {
    alignItems: "center",
    padding: 6,
    borderRadius: 6,
    backgroundColor: Colors.surface,
  },

  statLabel: {
    ...Typography.caption,
    color: Colors.secondaryText,
    marginBottom: 2,
  },

  statValue: {
    ...Typography.body,
    color: Colors.primaryText,
    fontWeight: "600",
  },

  segmentList: {
    marginTop: Spacing.sm,
  },

  segmentItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    paddingVertical: 3,
  },

  segmentTime: {
    ...Typography.caption,
    color: Colors.secondaryText,
  },

  loadingPanel: {
    position: "absolute",
    bottom: 100,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.lg,
    elevation: 4,
  },

  loadingText: {
    ...Typography.body,
    color: Colors.primaryText,
  },

  errorPanel: {
    position: "absolute",
    bottom: 100,
    left: Spacing.md,
    right: Spacing.md,
    padding: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    elevation: 4,
  },

  errorTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: Colors.primaryText,
    marginBottom: Spacing.xs,
  },

  errorText: {
    ...Typography.body,
    color: Colors.secondaryText,
    marginBottom: Spacing.md,
  },

  actionButton: {
    alignSelf: "flex-start",
    backgroundColor: Colors.primary,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.md,
  },

  actionButtonText: {
    color: "#FFFFFF",
    fontWeight: "600",
  },

  emptyPanel: {
    position: "absolute",
    bottom: 100,
    left: Spacing.md,
    right: Spacing.md,
    padding: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    elevation: 4,
  },

  emptyTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: Colors.primaryText,
    marginBottom: Spacing.xs,
  },

  emptyText: {
    ...Typography.body,
    color: Colors.secondaryText,
  },

  myLocationButton: {
    position: "absolute",
    right: Spacing.md,
    bottom: 32,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.lg,
    backgroundColor: Colors.surface,
    elevation: 5,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
  },

  myLocationIcon: {
    fontSize: 24,
    color: "#4285F4",
    fontWeight: "700",
  },

  myLocationText: {
    color: Colors.primaryText,
    fontWeight: "600",
  },

  emptyPanelDup: {
    position: "absolute",
    bottom: 100,
    left: Spacing.md,
    right: Spacing.md,
    padding: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    elevation: 4,
  },

  emptyTitleDup: {
    fontSize: 16,
    fontWeight: "700",
    color: Colors.primaryText,
    marginBottom: Spacing.xs,
  },

  emptyTextDup: {
    ...Typography.body,
    color: Colors.secondaryText,
  },
});
