import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlternativeRoute,
  InvalidRouteResponseError,
  NoRouteFoundError,
  ResolvedTerminalEndpoint,
  RouteSearchPayload,
  TerminalResolutionError,
  fetchRouteAlternatives,
  isValidCoordinate,
  resolveLocationToTerminal,
  validateRouteSelection,
} from "../services/terminalService";

export type RoutePlanningStatus =
  | "idle"
  | "resolving"
  | "loading_routes"
  | "ready"
  | "no_routes"
  | "error";

export type RoutePlanningErrorCode =
  | "INVALID_COORDINATES"
  | "NO_NEARBY_TERMINAL"
  | "SAME_TERMINAL"
  | "INVALID_RESPONSE"
  | "REQUEST_FAILED";

export interface UseRoutePlanningResult {
  status: RoutePlanningStatus;
  loading: boolean;
  error: string | null;
  errorCode: RoutePlanningErrorCode | null;
  activeTrip: RouteSearchPayload | null;
  resolvedOrigin: ResolvedTerminalEndpoint | null;
  resolvedDestination: ResolvedTerminalEndpoint | null;
  alternatives: AlternativeRoute[];
  selectedRouteId: string | null;
  planRoute: (
    payload: RouteSearchPayload,
    options?: { force?: boolean },
  ) => Promise<void>;
  selectRoute: (routeId: string) => void;
  clearPlan: () => void;
  retryPlan: () => Promise<void>;
}

function buildTripSignature(payload: RouteSearchPayload): string {
  const { origin, destination } = payload;
  return [
    origin.type,
    origin.id,
    origin.latitude.toFixed(6),
    origin.longitude.toFixed(6),
    destination.type,
    destination.id,
    destination.latitude.toFixed(6),
    destination.longitude.toFixed(6),
  ].join("|");
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

export function useRoutePlanning(): UseRoutePlanningResult {
  const [status, setStatus] = useState<RoutePlanningStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<RoutePlanningErrorCode | null>(
    null,
  );
  const [activeTrip, setActiveTrip] = useState<RouteSearchPayload | null>(null);
  const [resolvedOrigin, setResolvedOrigin] =
    useState<ResolvedTerminalEndpoint | null>(null);
  const [resolvedDestination, setResolvedDestination] =
    useState<ResolvedTerminalEndpoint | null>(null);
  const [alternatives, setAlternatives] = useState<AlternativeRoute[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const inFlightSignatureRef = useRef<string | null>(null);
  const lastTripRef = useRef<RouteSearchPayload | null>(null);

  const clearPlan = useCallback(() => {
    requestSeqRef.current += 1;
    inFlightSignatureRef.current = null;
    lastTripRef.current = null;
    abortRef.current?.abort();
    abortRef.current = null;

    setStatus("idle");
    setError(null);
    setErrorCode(null);
    setActiveTrip(null);
    setResolvedOrigin(null);
    setResolvedDestination(null);
    setAlternatives([]);
    setSelectedRouteId(null);
  }, []);

  const planRoute = useCallback(
    async (
      payload: RouteSearchPayload,
      options: { force?: boolean } = {},
    ): Promise<void> => {
      const { force = false } = options;
      const signature = buildTripSignature(payload);

      // Prevent duplicate concurrent requests from repeated Find Routes taps.
      if (!force && inFlightSignatureRef.current === signature) {
        return;
      }

      if (
        !isValidCoordinate(payload.origin.latitude, payload.origin.longitude) ||
        !isValidCoordinate(
          payload.destination.latitude,
          payload.destination.longitude,
        )
      ) {
        requestSeqRef.current += 1;
        inFlightSignatureRef.current = null;
        abortRef.current?.abort();
        abortRef.current = null;

        setActiveTrip(payload);
        setResolvedOrigin(null);
        setResolvedDestination(null);
        setAlternatives([]);
        setSelectedRouteId(null);
        setStatus("error");
        setErrorCode("INVALID_COORDINATES");
        setError("Origin or destination has invalid coordinates.");
        return;
      }

      const validation = validateRouteSelection(
        payload.origin,
        payload.destination,
      );
      if (!validation.valid) {
        requestSeqRef.current += 1;
        inFlightSignatureRef.current = null;
        abortRef.current?.abort();
        abortRef.current = null;

        setActiveTrip(payload);
        setResolvedOrigin(null);
        setResolvedDestination(null);
        setAlternatives([]);
        setSelectedRouteId(null);
        setStatus("error");
        setErrorCode("SAME_TERMINAL");
        setError(validation.error ?? "Invalid origin and destination.");
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const seq = requestSeqRef.current + 1;
      requestSeqRef.current = seq;
      inFlightSignatureRef.current = signature;
      lastTripRef.current = payload;

      setActiveTrip(payload);
      setResolvedOrigin(null);
      setResolvedDestination(null);
      setAlternatives([]);
      setSelectedRouteId(null);
      setError(null);
      setErrorCode(null);
      setStatus("resolving");

      const isStale = () =>
        !mountedRef.current ||
        controller.signal.aborted ||
        requestSeqRef.current !== seq;

      try {
        const [originEndpoint, destinationEndpoint] = await Promise.all([
          resolveLocationToTerminal(payload.origin, {
            signal: controller.signal,
          }),
          resolveLocationToTerminal(payload.destination, {
            signal: controller.signal,
          }),
        ]);

        if (isStale()) return;

        setResolvedOrigin(originEndpoint);
        setResolvedDestination(destinationEndpoint);

        if (originEndpoint.terminal.id === destinationEndpoint.terminal.id) {
          setStatus("no_routes");
          setErrorCode("SAME_TERMINAL");
          setError(
            `Both "${payload.origin.name}" and "${payload.destination.name}" resolve to the ${originEndpoint.terminal.name} terminal.`,
          );
          return;
        }

        setStatus("loading_routes");

        const routes = await fetchRouteAlternatives(
          originEndpoint.terminal.id,
          destinationEndpoint.terminal.id,
          controller.signal,
        );

        if (isStale()) return;

        if (routes.length === 0) {
          setAlternatives([]);
          setSelectedRouteId(null);
          setStatus("no_routes");
          setError(
            `No taxi routes found from ${originEndpoint.terminal.name} to ${destinationEndpoint.terminal.name}.`,
          );
          return;
        }

        setAlternatives(routes);
        setSelectedRouteId(routes[0].route_id);
        setStatus("ready");
      } catch (err) {
        if (isStale() || isAbortError(err)) return;

        // Raw error text (exception names, URLs, server bodies) must never
        // reach the UI. Typed errors map to fixed friendly strings;
        // TerminalResolutionError messages are already user-facing
        // (place names + guidance), so those pass through.
        if (err instanceof NoRouteFoundError) {
          setAlternatives([]);
          setSelectedRouteId(null);
          setStatus("no_routes");
          setError("No route found between these terminals.");
          return;
        }

        if (err instanceof InvalidRouteResponseError) {
          setAlternatives([]);
          setSelectedRouteId(null);
          setStatus("error");
          setErrorCode("INVALID_RESPONSE");
          setError(
            "Could not calculate routes. Please try again in a moment.",
          );
          return;
        }

        if (err instanceof TerminalResolutionError) {
          setStatus("error");
          setErrorCode(
            err.code === "INVALID_TERMINAL"
              ? "INVALID_COORDINATES"
              : err.code,
          );
          setError(err.message);
          return;
        }

        setStatus("error");
        setErrorCode("REQUEST_FAILED");
        // fetch() rejects with a TypeError on network failure (backend
        // down, no connection); anything else here is an HTTP/server
        // failure. Both get friendly text, never err.message.
        setError(
          err instanceof TypeError
            ? "Could not calculate routes. Check your connection and try again."
            : "Could not calculate routes. Please try again in a moment.",
        );
      } finally {
        if (requestSeqRef.current === seq) {
          inFlightSignatureRef.current = null;
        }
      }
    },
    [],
  );

  const selectRoute = useCallback((routeId: string) => {
    setSelectedRouteId(routeId);
  }, []);

  const retryPlan = useCallback(async () => {
    if (!lastTripRef.current) return;
    await planRoute(lastTripRef.current, { force: true });
  }, [planRoute]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  return {
    status,
    loading: status === "resolving" || status === "loading_routes",
    error,
    errorCode,
    activeTrip,
    resolvedOrigin,
    resolvedDestination,
    alternatives,
    selectedRouteId,
    planRoute,
    selectRoute,
    clearPlan,
    retryPlan,
  };
}
