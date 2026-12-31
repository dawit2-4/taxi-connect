import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  Camera,
  type CameraRef,
  GeoJSONSource,
  Layer,
  Map as MapView,
  Marker,
} from "@maplibre/maplibre-react-native";
import { NearbyTerminal } from "../hooks/useNearbyTerminals";
import { SelectedLocation } from "../services/terminalService";
import { Colors, Radius, Shadows, Spacing, Typography, Pressed } from "../theme";
import { Coordinates, computeRegionBounds } from "../utils/geo";
import { RouteMapGeometry } from "../utils/routeVisualization";

const MAP_STYLE = "https://tiles.openfreemap.org/styles/dark";
// Initial camera framing over Addis Ababa before real GPS coordinates resolve.
const ADDIS_INITIAL_CENTER: [number, number] = [38.7578, 9.0054];

interface TerminalMapProps {
  userLocation: Coordinates | null;
  terminals: NearbyTerminal[];
  selectedTerminal: NearbyTerminal | null;
  origin: SelectedLocation | null;
  destination: SelectedLocation | null;
  routeGeometry?: RouteMapGeometry | null;
  selectedRouteId?: string | null;
  onSelectTerminal: (terminal: NearbyTerminal) => void;
  onRecenter: () => void;
  collapsedSheetHeight: number;
  focusTrigger: number;
}

export function TerminalMap({
  userLocation,
  terminals,
  selectedTerminal,
  origin,
  destination,
  routeGeometry = null,
  selectedRouteId = null,
  onSelectTerminal,
  onRecenter,
  collapsedSheetHeight,
  focusTrigger,
}: TerminalMapProps) {
  const cameraRef = useRef<CameraRef | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [tileError, setTileError] = useState(false);
  const [styleRevision, setStyleRevision] = useState(0);
  const lastFittedKeyRef = useRef<string | null>(null);

  // Frame selected route geometry (or origin & destination) when trip locations are chosen; otherwise frame nearby terminals.
  useEffect(() => {
    if (!mapReady) return;

    if (origin && destination) {
      const routePoints =
        routeGeometry && routeGeometry.routeCoordinates.length >= 2
          ? routeGeometry.routeCoordinates
          : [origin, destination];
      const bounds = computeRegionBounds(routePoints);
      if (!bounds) return;
      const tripKey = selectedRouteId
        ? `route:${selectedRouteId}:${origin.id}:${destination.id}:${routePoints.length}`
        : `trip:${origin.id}:${destination.id}`;
      if (lastFittedKeyRef.current === tripKey) return;
      lastFittedKeyRef.current = tripKey;
      try {
        cameraRef.current?.fitBounds(bounds, {
          padding: {
            top: 150,
            left: 52,
            right: 52,
            bottom: collapsedSheetHeight + 60,
          },
          duration: 650,
          easing: "ease",
        });
      } catch {
        // Camera ref may not be attached in non-native environments.
      }
      return;
    }

    if (origin || destination) {
      const single = origin ?? destination;
      if (!single) return;
      const singleKey = `single:${single.type}:${single.id}`;
      if (lastFittedKeyRef.current === singleKey) return;
      lastFittedKeyRef.current = singleKey;
      try {
        cameraRef.current?.easeTo({
          center: [single.longitude, single.latitude],
          zoom: 14.5,
          padding: {
            top: 140,
            left: 32,
            right: 32,
            bottom: collapsedSheetHeight + 32,
          },
          duration: 550,
        });
      } catch {
        // Safe no-op if native view not ready.
      }
      return;
    }

    if (!userLocation || selectedTerminal) return;
    const fitKey = terminals.map((t) => t.id).join(",");
    if (lastFittedKeyRef.current === fitKey && terminals.length > 0) return;

    const points: Coordinates[] = [
      userLocation,
      ...terminals.map((t) => ({
        latitude: t.latitude,
        longitude: t.longitude,
      })),
    ];
    const bounds = computeRegionBounds(points);
    if (!bounds) return;

    lastFittedKeyRef.current = fitKey;
    try {
      cameraRef.current?.fitBounds(bounds, {
        padding: {
          top: 136,
          left: 44,
          right: 44,
          bottom: collapsedSheetHeight + 48,
        },
        duration: 650,
        easing: "ease",
      });
    } catch {
      // Camera ref may not be attached in non-native environments.
    }
  }, [
    mapReady,
    userLocation,
    terminals,
    selectedTerminal,
    origin,
    destination,
    routeGeometry,
    selectedRouteId,
    collapsedSheetHeight,
  ]);

  // Move camera smoothly toward a selected nearby terminal when tapped in list or on map.
  useEffect(() => {
    if (!mapReady || !selectedTerminal) return;
    try {
      cameraRef.current?.easeTo({
        center: [selectedTerminal.longitude, selectedTerminal.latitude],
        zoom: 15,
        padding: {
          top: 110,
          left: 24,
          right: 24,
          bottom: collapsedSheetHeight + 24,
        },
        duration: 500,
      });
    } catch {
      // Safe no-op if native view not ready.
    }
  }, [mapReady, selectedTerminal, focusTrigger, collapsedSheetHeight]);

  const handleRecenterPress = () => {
    if (userLocation && mapReady) {
      try {
        cameraRef.current?.easeTo({
          center: [userLocation.longitude, userLocation.latitude],
          zoom: 14.5,
          padding: {
            top: 110,
            left: 24,
            right: 24,
            bottom: collapsedSheetHeight + 24,
          },
          duration: 550,
        });
      } catch {
        // Ignore if native view not ready.
      }
    }
    onRecenter();
  };

  const hasActiveRouteGeometry =
    Boolean(selectedRouteId) &&
    Boolean(routeGeometry) &&
    ((routeGeometry?.minibusFeatureCollection.features.length ?? 0) > 0 ||
      (routeGeometry?.walkingFeatureCollection.features.length ?? 0) > 0);

  const routeTerminalIds = new Set<string>();
  if (hasActiveRouteGeometry && routeGeometry) {
    if (routeGeometry.boardingTerminal) {
      routeTerminalIds.add(routeGeometry.boardingTerminal.id);
    }
    if (routeGeometry.alightingTerminal) {
      routeTerminalIds.add(routeGeometry.alightingTerminal.id);
    }
    for (const stop of routeGeometry.transferStops) {
      routeTerminalIds.add(stop.terminal.id);
    }
  }

  return (
    <View style={styles.container}>
      <MapView
        key={styleRevision}
        style={styles.map}
        mapStyle={MAP_STYLE}
        androidView="texture"
        attribution
        attributionPosition={{ left: 12, bottom: collapsedSheetHeight + 12 }}
        logo
        logoPosition={{ left: 12, bottom: collapsedSheetHeight + 40 }}
        compass={false}
        scaleBar={false}
        onDidFinishLoadingMap={() => {
          setMapReady(true);
          setTileError(false);
        }}
        onDidFailLoadingMap={() => {
          setTileError(true);
        }}
      >
        <Camera
          ref={cameraRef}
          initialViewState={{
            center: userLocation
              ? [userLocation.longitude, userLocation.latitude]
              : ADDIS_INITIAL_CENTER,
            zoom: userLocation ? 14 : 12,
          }}
        />

        {hasActiveRouteGeometry &&
          routeGeometry &&
          routeGeometry.walkingFeatureCollection.features.length > 0 && (
            <GeoJSONSource
              id="route-walking-source"
              data={routeGeometry.walkingFeatureCollection}
            >
              <Layer
                id="route-walking-line"
                type="line"
                source="route-walking-source"
                paint={{
                  "line-color": Colors.secondaryText,
                  "line-width": 2.5,
                  "line-dasharray": [1, 1.5],
                  "line-opacity": 0.85,
                }}
                layout={{
                  "line-cap": "round",
                  "line-join": "round",
                }}
              />
            </GeoJSONSource>
          )}

        {hasActiveRouteGeometry &&
          routeGeometry &&
          routeGeometry.minibusFeatureCollection.features.length > 0 && (
            <GeoJSONSource
              id="route-minibus-source"
              data={routeGeometry.minibusFeatureCollection}
            >
              <Layer
                id="route-minibus-line"
                type="line"
                source="route-minibus-source"
                paint={{
                  "line-color": Colors.primary,
                  "line-width": 4,
                  "line-dasharray": [2, 1.5],
                  "line-opacity": 0.92,
                }}
                layout={{
                  "line-cap": "round",
                  "line-join": "round",
                }}
              />
            </GeoJSONSource>
          )}

        {userLocation && (
          <Marker
            id="user-location"
            lngLat={[userLocation.longitude, userLocation.latitude]}
          >
            <View style={styles.userHalo} testID="user-location-marker">
              <View style={styles.userDot} />
            </View>
          </Marker>
        )}

        {terminals.map((terminal) => {
          const isOriginTerminal =
            origin?.type === "terminal" && origin.id === terminal.id;
          const isDestTerminal =
            destination?.type === "terminal" && destination.id === terminal.id;
          if (
            isOriginTerminal ||
            isDestTerminal ||
            routeTerminalIds.has(terminal.id)
          ) {
            return null;
          }

          const isSelected = selectedTerminal?.id === terminal.id;
          return (
            <Marker
              key={terminal.id}
              id={`terminal-${terminal.id}`}
              lngLat={[terminal.longitude, terminal.latitude]}
              anchor="bottom"
              onPress={() => onSelectTerminal(terminal)}
            >
              <View style={styles.markerWrapper}>
                {isSelected && (
                  <View style={styles.markerCallout}>
                    <Text style={styles.markerCalloutText} numberOfLines={1}>
                      {terminal.name}
                    </Text>
                  </View>
                )}
                <View
                  style={[
                    styles.terminalPin,
                    isSelected && styles.terminalPinSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.terminalPinLetter,
                      isSelected && styles.terminalPinLetterSelected,
                    ]}
                  >
                    T
                  </Text>
                </View>
                <View
                  style={[
                    styles.terminalStem,
                    isSelected && styles.terminalStemSelected,
                  ]}
                />
              </View>
            </Marker>
          );
        })}

        {hasActiveRouteGeometry && routeGeometry?.boardingTerminal && (
          <Marker
            id="route-boarding-marker"
            lngLat={[
              routeGeometry.boardingTerminal.longitude,
              routeGeometry.boardingTerminal.latitude,
            ]}
            anchor="bottom"
          >
            <View style={styles.markerWrapper}>
              <View style={[styles.markerCallout, styles.hubCallout]}>
                <Text style={styles.markerCalloutText} numberOfLines={1}>
                  Board: {routeGeometry.boardingTerminal.name}
                </Text>
              </View>
              <View style={styles.hubPin}>
                <Text style={styles.hubPinLetter}>T1</Text>
              </View>
              <View style={styles.hubStem} />
            </View>
          </Marker>
        )}

        {hasActiveRouteGeometry &&
          routeGeometry?.transferStops.map((stop) => (
            <Marker
              key={`transfer-${stop.terminal.id}-${stop.sequenceNumber}`}
              id={`route-transfer-marker-${stop.terminal.id}`}
              lngLat={[stop.terminal.longitude, stop.terminal.latitude]}
              anchor="bottom"
            >
              <View style={styles.markerWrapper}>
                <View style={[styles.markerCallout, styles.transferCallout]}>
                  <Text style={styles.markerCalloutText} numberOfLines={1}>
                    Transfer: {stop.terminal.name}
                  </Text>
                </View>
                <View style={styles.transferPin}>
                  <Text style={styles.transferPinLetter}>
                    {stop.sequenceNumber}
                  </Text>
                </View>
                <View style={styles.transferStem} />
              </View>
            </Marker>
          ))}

        {hasActiveRouteGeometry && routeGeometry?.alightingTerminal && (
          <Marker
            id="route-alighting-marker"
            lngLat={[
              routeGeometry.alightingTerminal.longitude,
              routeGeometry.alightingTerminal.latitude,
            ]}
            anchor="bottom"
          >
            <View style={styles.markerWrapper}>
              <View style={[styles.markerCallout, styles.hubCallout]}>
                <Text style={styles.markerCalloutText} numberOfLines={1}>
                  Alight: {routeGeometry.alightingTerminal.name}
                </Text>
              </View>
              <View style={styles.hubPin}>
                <Text style={styles.hubPinLetter}>T2</Text>
              </View>
              <View style={styles.hubStem} />
            </View>
          </Marker>
        )}

        {origin && (
          <Marker
            id="route-origin-marker"
            lngLat={[origin.longitude, origin.latitude]}
            anchor="bottom"
          >
            <View style={styles.markerWrapper}>
              <View style={[styles.markerCallout, styles.originCallout]}>
                <Text style={styles.markerCalloutText} numberOfLines={1}>
                  From: {origin.name}
                </Text>
              </View>
              <View style={styles.originPin}>
                <Text style={styles.tripPinLetter}>A</Text>
              </View>
              <View style={styles.originStem} />
            </View>
          </Marker>
        )}

        {destination && (
          <Marker
            id="route-destination-marker"
            lngLat={[destination.longitude, destination.latitude]}
            anchor="bottom"
          >
            <View style={styles.markerWrapper}>
              <View style={[styles.markerCallout, styles.destinationCallout]}>
                <Text style={styles.markerCalloutText} numberOfLines={1}>
                  To: {destination.name}
                </Text>
              </View>
              <View style={styles.destinationPin}>
                <Text style={styles.tripPinLetter}>B</Text>
              </View>
              <View style={styles.destinationStem} />
            </View>
          </Marker>
        )}
      </MapView>

      {tileError && (
        <View
          style={[
            styles.tileErrorBanner,
            { bottom: collapsedSheetHeight + 70 },
          ]}
        >
          <Text style={styles.tileErrorText}>
            Map tiles could not load. Check your internet connection.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setTileError(false);
              setStyleRevision((r) => r + 1);
            }}
            style={({ pressed }) => [styles.tileRetryButton, pressed && Pressed]}
          >
            <Text style={styles.tileRetryText}>Reload</Text>
          </Pressable>
        </View>
      )}

      {hasActiveRouteGeometry && (
        <View
          testID="route-map-legend"
          style={[styles.routeLegend, { bottom: collapsedSheetHeight + 16 }]}
        >
          <View style={styles.legendRow}>
            <View style={styles.legendDashTeal} />
            <Text style={styles.legendLabel}>
              Route lines follow roads where available
            </Text>
          </View>
        </View>
      )}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Recenter map on my location"
        onPress={handleRecenterPress}
        style={({ pressed }) => [
          styles.recenterButton,
          { bottom: collapsedSheetHeight + 16 },
          pressed && styles.recenterPressed,
        ]}
      >
        <Text style={styles.recenterIcon}>◎</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Colors.surfaceSubtle,
  },
  map: {
    flex: 1,
  },
  userHalo: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: Colors.userLocationHalo,
    alignItems: "center",
    justifyContent: "center",
  },
  userDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: Colors.userLocation,
    borderWidth: 2.5,
    borderColor: Colors.surface,
  },
  markerWrapper: {
    alignItems: "center",
  },
  markerCallout: {
    backgroundColor: Colors.primaryText,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    marginBottom: 4,
    maxWidth: 170,
    ...Shadows.card,
  },
  originCallout: {
    backgroundColor: Colors.primaryDark,
  },
  destinationCallout: {
    backgroundColor: Colors.terminalWarning,
  },
  markerCalloutText: {
    color: Colors.surface,
    fontSize: 11,
    fontWeight: "700",
  },
  terminalPin: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.surface,
    borderWidth: 2,
    borderColor: Colors.primary,
    alignItems: "center",
    justifyContent: "center",
    ...Shadows.card,
  },
  terminalPinSelected: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.primary,
    borderWidth: 3,
    borderColor: Colors.surface,
  },
  terminalPinLetter: {
    color: Colors.primary,
    fontSize: 14,
    fontWeight: "800",
  },
  terminalPinLetterSelected: {
    color: Colors.onPrimary,
    fontSize: 16,
  },
  terminalStem: {
    width: 3,
    height: 6,
    backgroundColor: Colors.primary,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  terminalStemSelected: {
    height: 8,
    backgroundColor: Colors.primaryDark,
  },
  originPin: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.primary,
    borderWidth: 3,
    borderColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
    ...Shadows.card,
  },
  originStem: {
    width: 3,
    height: 8,
    backgroundColor: Colors.primaryDark,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  destinationPin: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: Colors.terminalWarning,
    borderWidth: 3,
    borderColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
    ...Shadows.card,
  },
  destinationStem: {
    width: 3,
    height: 8,
    backgroundColor: Colors.terminalWarning,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  tripPinLetter: {
    color: Colors.onPrimary,
    fontSize: 14,
    fontWeight: "800",
  },
  hubCallout: {
    backgroundColor: Colors.primary,
  },
  hubPin: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: Colors.primarySoft,
    borderWidth: 2.5,
    borderColor: Colors.primaryDark,
    alignItems: "center",
    justifyContent: "center",
    ...Shadows.card,
  },
  hubPinLetter: {
    color: Colors.primaryDark,
    fontSize: 11,
    fontWeight: "800",
  },
  hubStem: {
    width: 3,
    height: 6,
    backgroundColor: Colors.primaryDark,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  transferCallout: {
    backgroundColor: Colors.primaryText,
  },
  transferPin: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: Colors.surface,
    borderWidth: 2.5,
    borderColor: Colors.primaryText,
    alignItems: "center",
    justifyContent: "center",
    ...Shadows.card,
  },
  transferPinLetter: {
    color: Colors.primaryText,
    fontSize: 12,
    fontWeight: "800",
  },
  transferStem: {
    width: 2.5,
    height: 6,
    backgroundColor: Colors.primaryText,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  routeLegend: {
    position: "absolute",
    left: Spacing.lg,
    right: 76,
    backgroundColor: Colors.glass,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 7,
    zIndex: 14,
    ...Shadows.card,
  },
  legendRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  legendDashTeal: {
    width: 18,
    height: 0,
    borderTopWidth: 3,
    borderStyle: "dashed",
    borderColor: Colors.primary,
  },
  legendLabel: {
    flex: 1,
    fontSize: 11,
    fontWeight: "600",
    color: Colors.secondaryText,
  },
  recenterButton: {
    position: "absolute",
    right: Spacing.lg,
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 15,
    ...Shadows.card,
  },
  recenterPressed: {
    backgroundColor: Colors.surfaceSubtle,
  },
  recenterIcon: {
    fontSize: 22,
    color: Colors.primary,
    fontWeight: "700",
  },
  tileErrorBanner: {
    position: "absolute",
    left: Spacing.lg,
    right: Spacing.lg,
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.sm,
    zIndex: 16,
    ...Shadows.card,
  },
  tileErrorText: {
    flex: 1,
    ...Typography.caption,
    color: Colors.secondaryText,
  },
  tileRetryButton: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 5,
    borderRadius: Radius.sm,
    backgroundColor: Colors.primarySoft,
  },
  tileRetryText: {
    ...Typography.caption,
    color: Colors.primaryDark,
    fontWeight: "700",
  },
});
