import React, { useCallback, useEffect, useMemo, useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { StatusBar } from "expo-status-bar";
import { AuthSheet } from "./components/AuthSheet";
import { FloatingSearchBar } from "./components/FloatingSearchBar";
import { NearbyTerminalsSheet } from "./components/NearbyTerminalsSheet";
import { RouteSearchSheet } from "./components/RouteSearchSheet";
import { TerminalMap } from "./components/TerminalMap";
import { AuthProvider, useAuth } from "./hooks/useAuth";
import {
  NearbyTerminal,
  useNearbyTerminals,
} from "./hooks/useNearbyTerminals";
import { useRoutePlanning } from "./hooks/useRoutePlanning";
import { useUserLocation } from "./hooks/useUserLocation";
import {
  RouteSearchPayload,
  SelectedLocation,
  Terminal,
  fetchAllTerminals,
} from "./services/terminalService";
import { Colors } from "./theme";
import {
  buildRouteMapGeometry,
  buildTerminalMap,
} from "./utils/routeVisualization";

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}

function AppContent() {
  const { height: windowHeight } = useWindowDimensions();
  const collapsedHeight = useMemo(
    () => Math.round(Math.max(240, Math.min(340, windowHeight * 0.32))),
    [windowHeight],
  );
  const expandedHeight = useMemo(
    () => Math.round(Math.max(380, windowHeight * 0.66)),
    [windowHeight],
  );

  const [radiusMeters, setRadiusMeters] = useState(2000);
  const [selectedTerminalId, setSelectedTerminalId] = useState<string | null>(
    null,
  );
  const [focusTrigger, setFocusTrigger] = useState(0);

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const { user, sessionExpired, dismissSessionExpired } = useAuth();

  // An expired stored session reopens the login sheet with the notice.
  useEffect(() => {
    if (sessionExpired) {
      setIsAuthOpen(true);
    }
  }, [sessionExpired]);

  const handleCloseAuth = useCallback(() => {
    setIsAuthOpen(false);
    dismissSessionExpired();
  }, [dismissSessionExpired]);
  const [origin, setOrigin] = useState<SelectedLocation | null>(null);
  const [destination, setDestination] = useState<SelectedLocation | null>(null);
  const [confirmedTrip, setConfirmedTrip] = useState<RouteSearchPayload | null>(
    null,
  );
  const [directoryTerminals, setDirectoryTerminals] = useState<Terminal[]>([]);

  const {
    location: userLocation,
    status: locationStatus,
    errorMessage: locationError,
    refreshLocation,
    openLocationSettings,
  } = useUserLocation();

  const {
    terminals,
    loading: terminalsLoading,
    hasFetched,
    error: terminalsError,
    refreshTerminals,
  } = useNearbyTerminals(userLocation, radiusMeters);

  const {
    status: routeStatus,
    error: routeError,
    errorCode: routeErrorCode,
    resolvedOrigin,
    resolvedDestination,
    alternatives,
    selectedRouteId,
    planRoute,
    selectRoute,
    clearPlan,
    retryPlan,
  } = useRoutePlanning();

  const terminalMap = useMemo(
    () =>
      buildTerminalMap({
        directoryTerminals,
        nearbyTerminals: terminals,
        resolvedOrigin,
        resolvedDestination,
      }),
    [directoryTerminals, terminals, resolvedOrigin, resolvedDestination],
  );

  // If alternatives reference intermediate hubs not yet in terminalMap, lazily hydrate full directory.
  useEffect(() => {
    if (alternatives.length === 0) return;
    const hasMissingTerminal = alternatives.some((alt) =>
      alt.segments.some(
        (seg) =>
          !terminalMap.has(seg.from_terminal_id) ||
          !terminalMap.has(seg.to_terminal_id),
      ),
    );
    if (!hasMissingTerminal) return;

    const controller = new AbortController();
    let cancelled = false;

    void (async () => {
      try {
        const list = await fetchAllTerminals(controller.signal);
        if (!cancelled && list.length > 0) {
          setDirectoryTerminals(list);
        }
      } catch {
        // Fallback labels/endpoints remain functional if directory refresh fails.
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [alternatives, terminalMap]);

  const selectedRoute = useMemo(
    () =>
      alternatives.find((route) => route.route_id === selectedRouteId) ?? null,
    [alternatives, selectedRouteId],
  );

  const routeGeometry = useMemo(() => {
    if (!confirmedTrip) return null;
    return buildRouteMapGeometry({
      origin: confirmedTrip.origin,
      destination: confirmedTrip.destination,
      resolvedOrigin,
      resolvedDestination,
      selectedRoute,
      terminalMap,
    });
  }, [
    confirmedTrip,
    resolvedOrigin,
    resolvedDestination,
    selectedRoute,
    terminalMap,
  ]);

  const selectedTerminal = useMemo(
    () => terminals.find((t) => t.id === selectedTerminalId) ?? null,
    [terminals, selectedTerminalId],
  );

  const handleSelectTerminal = useCallback((terminal: NearbyTerminal) => {
    setSelectedTerminalId(terminal.id);
    setFocusTrigger((n) => n + 1);
  }, []);

  const handleFocusTerminal = useCallback((terminal: NearbyTerminal) => {
    setSelectedTerminalId(terminal.id);
    setFocusTrigger((n) => n + 1);
  }, []);

  const handleRecenter = useCallback(() => {
    if (!userLocation || locationStatus !== "ready") {
      void refreshLocation({ allowSystemDialog: true });
    }
  }, [userLocation, locationStatus, refreshLocation]);

  const handleChangeOrigin = useCallback(
    (loc: SelectedLocation | null) => {
      setOrigin(loc);
      setConfirmedTrip(null);
      clearPlan();
    },
    [clearPlan],
  );

  const handleChangeDestination = useCallback(
    (loc: SelectedLocation | null) => {
      setDestination(loc);
      setConfirmedTrip(null);
      clearPlan();
    },
    [clearPlan],
  );

  const handleSwapLocations = useCallback(() => {
    setOrigin(destination);
    setDestination(origin);
    setConfirmedTrip(null);
    clearPlan();
  }, [origin, destination, clearPlan]);

  const handleClearTrip = useCallback(() => {
    setOrigin(null);
    setDestination(null);
    setConfirmedTrip(null);
    clearPlan();
  }, [clearPlan]);

  const handleFindRoutes = useCallback(
    (payload: RouteSearchPayload) => {
      setOrigin(payload.origin);
      setDestination(payload.destination);
      setConfirmedTrip(payload);
      setSelectedTerminalId(null);
      setIsSearchOpen(false);
      void planRoute(payload);
    },
    [planRoute],
  );

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />

      <TerminalMap
        userLocation={userLocation}
        terminals={terminals}
        selectedTerminal={selectedTerminal}
        origin={origin}
        destination={destination}
        routeGeometry={routeGeometry}
        selectedRouteId={selectedRouteId}
        onSelectTerminal={handleSelectTerminal}
        onRecenter={handleRecenter}
        collapsedSheetHeight={collapsedHeight}
        focusTrigger={focusTrigger}
      />

      <FloatingSearchBar
        terminalCount={terminals.length}
        hasLocation={userLocation !== null}
        origin={origin}
        destination={destination}
        authLabel={user ? user.email : "Log in"}
        onPress={() => setIsSearchOpen(true)}
        onClearTrip={handleClearTrip}
        onAuthPress={() => setIsAuthOpen(true)}
      />

      <NearbyTerminalsSheet
        collapsedHeight={collapsedHeight}
        expandedHeight={expandedHeight}
        locationStatus={locationStatus}
        locationError={locationError}
        terminals={terminals}
        terminalsLoading={terminalsLoading}
        terminalsError={terminalsError}
        hasFetched={hasFetched}
        radiusMeters={radiusMeters}
        selectedTerminal={selectedTerminal}
        confirmedTrip={confirmedTrip}
        routeStatus={routeStatus}
        routeError={routeError}
        routeErrorCode={routeErrorCode}
        resolvedOrigin={resolvedOrigin}
        resolvedDestination={resolvedDestination}
        alternatives={alternatives}
        selectedRouteId={selectedRouteId}
        terminalMap={terminalMap}
        onSelectRoute={selectRoute}
        onRetryRoutes={() => void retryPlan()}
        onEditTrip={() => setIsSearchOpen(true)}
        onClearTrip={handleClearTrip}
        onChangeRadius={setRadiusMeters}
        onSelectTerminal={handleSelectTerminal}
        onFocusTerminal={handleFocusTerminal}
        onClearSelection={() => setSelectedTerminalId(null)}
        onRetryLocation={() => void refreshLocation({ allowSystemDialog: true })}
        onOpenSettings={() => void openLocationSettings()}
        onRetryTerminals={refreshTerminals}
      />

      {isSearchOpen && (
        <RouteSearchSheet
          visible={isSearchOpen}
          origin={origin}
          destination={destination}
          userLocation={userLocation}
          locationStatus={locationStatus}
          locationError={locationError}
          nearbyTerminals={terminals}
          onDirectoryLoaded={setDirectoryTerminals}
          onChangeOrigin={handleChangeOrigin}
          onChangeDestination={handleChangeDestination}
          onSwapLocations={handleSwapLocations}
          onRequestLocation={() =>
            void refreshLocation({ allowSystemDialog: true })
          }
          onClose={() => setIsSearchOpen(false)}
          onFindRoutes={handleFindRoutes}
        />
      )}

      <AuthSheet
        visible={isAuthOpen}
        sessionExpired={sessionExpired}
        onClose={handleCloseAuth}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
});
