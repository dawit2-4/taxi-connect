import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Keyboard,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { AuthSheet } from "./components/AuthSheet";
import { FloatingSearchBar } from "./components/FloatingSearchBar";
import { LiveQueueCard } from "./components/LiveQueueCard";
import { MinibusIcon } from "./components/MinibusIcon";
import { NearbyTerminalsSheet } from "./components/NearbyTerminalsSheet";
import { QueueCorridor } from "./components/QueueEstimateCard";
import { QueueReportSheet } from "./components/QueueReportSheet";
import { RouteSearchSheet } from "./components/RouteSearchSheet";
import { SplashAnimation } from "./components/SplashAnimation";
import { TerminalMap } from "./components/TerminalMap";
import { WalkthroughSheet } from "./components/WalkthroughSheet";
import { GlassBlurTarget } from "./components/GlassPanel";
import { AuthProvider, useAuth } from "./hooks/useAuth";
import {
  NearbyTerminal,
  useNearbyTerminals,
} from "./hooks/useNearbyTerminals";
import { useQueueEstimate } from "./hooks/useQueueEstimate";
import { useQueueSocket } from "./hooks/useQueueSocket";
import { useRoutePlanning } from "./hooks/useRoutePlanning";
import { useUserLocation } from "./hooks/useUserLocation";
import {
  RouteSearchPayload,
  SelectedLocation,
  Terminal,
  fetchAllTerminals,
} from "./services/terminalService";
import {
  hasSeenWalkthrough,
  markWalkthroughSeen,
} from "./services/walkthroughStorage";
import { Colors } from "./theme";
import {
  buildRouteMapGeometry,
  buildTerminalMap,
} from "./utils/routeVisualization";

export type TopmostSheet =
  | "walkthrough"
  | "queueReport"
  | "auth"
  | "search"
  | "terminal";

/**
 * Which open sheet the Android hardware back button should close first,
 * in visual z-order (walkthrough renders on top of everything, then the
 * report sheet, auth, route search, then the selected-terminal detail in
 * the nearby sheet). Returns null when nothing is open so the OS default
 * (exit) applies.
 */
export function getTopmostSheet(state: {
  walkthroughOpen: boolean;
  queueReportOpen: boolean;
  authOpen: boolean;
  searchOpen: boolean;
  terminalSelected: boolean;
}): TopmostSheet | null {
  if (state.walkthroughOpen) return "walkthrough";
  if (state.queueReportOpen) return "queueReport";
  if (state.authOpen) return "auth";
  if (state.searchOpen) return "search";
  if (state.terminalSelected) return "terminal";
  return null;
}

/**
 * Coming back after at least this long replays the opening animation. The
 * short floor stops system prompts and quick app switches from replaying it.
 */
export const SPLASH_REPLAY_AFTER_MS = 5000;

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
  const [isQueueReportOpen, setIsQueueReportOpen] = useState(false);
  // Opening splash overlays the app briefly on cold open; the app renders
  // and loads underneath it, so it never delays data.
  const [isSplashVisible, setIsSplashVisible] = useState(true);
  // 0 is the cold start (full animation); each reopen increments it.
  const [splashRun, setSplashRun] = useState(0);
  const [isWalkthroughOpen, setIsWalkthroughOpen] = useState(false);
  const [pendingQueueReport, setPendingQueueReport] = useState(false);
  const { status: authStatus, token, user, sessionExpired, dismissSessionExpired } =
    useAuth();

  // Mandatory auth gate (Dawit's instruction): a logged-out user must log
  // in or sign up before using the app — no guest browsing. The gate is
  // opaque and has no dismiss; while the stored session is still being
  // restored we show a loading overlay instead, so neither the gate nor
  // the app ever flashes to the wrong user. The splash covers both until
  // it finishes.
  const isAuthGateVisible = authStatus === "unauthenticated";
  const isRestoringSession = authStatus === "loading";

  // Replay the (brief) opening animation when the app is reopened. Nothing
  // underneath unmounts, so the user returns to exactly where they were.
  useEffect(() => {
    let backgroundedAt: number | null = null;
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "background") {
        backgroundedAt = Date.now();
        return;
      }
      if (next !== "active" || backgroundedAt === null) return;
      const awayMs = Date.now() - backgroundedAt;
      backgroundedAt = null;
      if (awayMs < SPLASH_REPLAY_AFTER_MS) return;
      Keyboard.dismiss();
      setSplashRun((run) => run + 1);
      setIsSplashVisible(true);
    });
    return () => subscription?.remove();
  }, []);

  // After re-login following a 401 mid-report, return to the report form.
  useEffect(() => {
    if (pendingQueueReport && authStatus === "authenticated") {
      setPendingQueueReport(false);
      setIsQueueReportOpen(true);
    }
  }, [pendingQueueReport, authStatus]);

  const handleCloseAuth = useCallback(() => {
    setIsAuthOpen(false);
    dismissSessionExpired();
  }, [dismissSessionExpired]);

  const handleCloseWalkthrough = useCallback(() => {
    setIsWalkthroughOpen(false);
    void markWalkthroughSeen();
  }, []);

  // First-time walkthrough: show once after the first successful login or
  // registration in this session (unauthenticated -> authenticated). A
  // restored session on cold open (loading -> authenticated) does not
  // trigger it, and neither does a login that was started from
  // "Report queue" — that user is mid-task and returns to the form; the
  // walkthrough stays unseen for their next login, and is always
  // replayable from the account view.
  const prevAuthStatusRef = useRef(authStatus);
  useEffect(() => {
    const prev = prevAuthStatusRef.current;
    prevAuthStatusRef.current = authStatus;
    if (
      prev !== "unauthenticated" ||
      authStatus !== "authenticated" ||
      pendingQueueReport
    ) {
      return;
    }
    let cancelled = false;
    void hasSeenWalkthrough().then((seen) => {
      if (!cancelled && !seen) {
        setIsWalkthroughOpen(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [authStatus, pendingQueueReport]);

  // Android hardware back closes the topmost open sheet instead of
  // exiting the app; with nothing open the OS default applies.
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        // The splash and the mandatory auth gate cannot be bypassed with
        // the back button.
        if (isSplashVisible || isAuthGateVisible || isRestoringSession) {
          return true;
        }
        const topmost = getTopmostSheet({
          walkthroughOpen: isWalkthroughOpen,
          queueReportOpen: isQueueReportOpen,
          authOpen: isAuthOpen,
          searchOpen: isSearchOpen,
          terminalSelected: selectedTerminalId !== null,
        });
        switch (topmost) {
          case "walkthrough":
            handleCloseWalkthrough();
            return true;
          case "queueReport":
            setIsQueueReportOpen(false);
            return true;
          case "auth":
            handleCloseAuth();
            return true;
          case "search":
            setIsSearchOpen(false);
            return true;
          case "terminal":
            setSelectedTerminalId(null);
            return true;
          default:
            return false;
        }
      },
    );
    return () => subscription.remove();
  }, [
    isSplashVisible,
    isAuthGateVisible,
    isRestoringSession,
    isWalkthroughOpen,
    isQueueReportOpen,
    isAuthOpen,
    isSearchOpen,
    selectedTerminalId,
    handleCloseAuth,
    handleCloseWalkthrough,
  ]);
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

  // Queue estimate/reporting target the FIRST leg of the selected route
  // (boarding terminal -> next terminal; a direct route is origin ->
  // destination). The UI names this corridor explicitly.
  const queueCorridor = useMemo<QueueCorridor | null>(() => {
    const firstSegment = selectedRoute?.segments[0];
    if (!firstSegment) return null;
    const nameFor = (terminalId: string) =>
      terminalMap.get(terminalId)?.name ??
      (resolvedOrigin?.terminal.id === terminalId
        ? resolvedOrigin.terminal.name
        : resolvedDestination?.terminal.id === terminalId
          ? resolvedDestination.terminal.name
          : "Terminal");
    return {
      fromTerminalId: firstSegment.from_terminal_id,
      toTerminalId: firstSegment.to_terminal_id,
      fromName: nameFor(firstSegment.from_terminal_id),
      toName: nameFor(firstSegment.to_terminal_id),
    };
  }, [selectedRoute, terminalMap, resolvedOrigin, resolvedDestination]);

  const {
    estimate: queueEstimate,
    loading: queueEstimateLoading,
    error: queueEstimateError,
    refresh: refreshQueueEstimate,
  } = useQueueEstimate(
    queueCorridor?.fromTerminalId ?? null,
    queueCorridor?.toTerminalId ?? null,
  );

  // Live queue updates (Task 5): the socket only signals "a new report
  // landed"; the estimate itself is re-fetched over REST. Logged-out users
  // stay REST-only because the feed requires auth.
  const { status: queueSocketStatus } = useQueueSocket(
    queueCorridor,
    authStatus === "authenticated" ? token : null,
    refreshQueueEstimate,
  );

  const handleReportQueue = useCallback(() => {
    if (!queueCorridor) return;
    if (authStatus === "authenticated" && token) {
      setIsQueueReportOpen(true);
    } else {
      setPendingQueueReport(true);
      setIsAuthOpen(true);
    }
  }, [queueCorridor, authStatus, token]);

  const handleQueueSessionExpired = useCallback(() => {
    // handleUnauthorized (in the sheet) reopens the login sheet via the
    // sessionExpired effect; queue a return to the form after re-login.
    setIsQueueReportOpen(false);
    setPendingQueueReport(true);
  }, []);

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
      <StatusBar style="light" />

      <GlassBlurTarget style={styles.mapBlurTarget}>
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
      </GlassBlurTarget>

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

      <LiveQueueCard
        corridor={queueCorridor}
        estimate={queueEstimate}
        live={queueSocketStatus === "live"}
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
        queueCorridor={queueCorridor}
        queueEstimate={queueEstimate}
        queueEstimateLoading={queueEstimateLoading}
        queueEstimateError={queueEstimateError}
        onRetryQueueEstimate={refreshQueueEstimate}
        onReportQueue={handleReportQueue}
        queueLive={queueSocketStatus === "live"}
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
        onShowWalkthrough={() => setIsWalkthroughOpen(true)}
      />

      {queueCorridor && (
        <QueueReportSheet
          visible={isQueueReportOpen}
          corridor={queueCorridor}
          onClose={() => setIsQueueReportOpen(false)}
          onSubmitted={refreshQueueEstimate}
          onSessionExpired={handleQueueSessionExpired}
        />
      )}

      <WalkthroughSheet
        visible={isWalkthroughOpen}
        onClose={handleCloseWalkthrough}
      />

      {isAuthGateVisible && (
        <AuthSheet
          gate
          visible
          sessionExpired={sessionExpired}
          onClose={() => undefined}
        />
      )}

      {isRestoringSession && !isSplashVisible && (
        <View style={styles.restoringOverlay} testID="auth-restoring">
          <MinibusIcon size={96} />
          <Text style={styles.restoringText}>
            Taxi <Text style={styles.restoringAccent}>Connect</Text>
          </Text>
          <ActivityIndicator color={Colors.accent} />
        </View>
      )}

      {isSplashVisible && (
        <SplashAnimation
          key={splashRun}
          brief={splashRun > 0}
          onFinish={() => setIsSplashVisible(false)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  mapBlurTarget: {
    ...StyleSheet.absoluteFill,
  },
  restoringOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Colors.background,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
    zIndex: 50,
    elevation: 50,
  },
  restoringAccent: {
    color: Colors.accent,
  },
  restoringText: {
    fontSize: 28,
    fontWeight: "700",
    color: Colors.primaryText,
  },
});
