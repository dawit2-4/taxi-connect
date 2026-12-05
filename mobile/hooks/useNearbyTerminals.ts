import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Terminal, fetchNearbyTerminals } from "../services/terminalService";
import { Coordinates, calculateDistanceMeters } from "../utils/geo";

const MOVEMENT_THRESHOLD_METERS = 100;
const FETCH_DEBOUNCE_MS = 200;

export interface NearbyTerminal extends Terminal {
  distanceMeters: number;
}

export interface UseNearbyTerminalsResult {
  terminals: NearbyTerminal[];
  loading: boolean;
  hasFetched: boolean;
  error: string | null;
  refreshTerminals: () => void;
}

export function useNearbyTerminals(
  userLocation: Coordinates | null,
  radiusMeters: number,
): UseNearbyTerminalsResult {
  const [rawTerminals, setRawTerminals] = useState<Terminal[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasFetched, setHasFetched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forceVersion, setForceVersion] = useState(0);

  const lastQueryRef = useRef<{
    coords: Coordinates;
    radius: number;
    version: number;
  } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const refreshTerminals = useCallback(() => {
    lastQueryRef.current = null;
    setForceVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    if (!userLocation) {
      return;
    }

    const prev = lastQueryRef.current;
    if (
      prev &&
      prev.radius === radiusMeters &&
      prev.version === forceVersion &&
      calculateDistanceMeters(prev.coords, userLocation) <
        MOVEMENT_THRESHOLD_METERS
    ) {
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      if (cancelled) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setError(null);

      try {
        const results = await fetchNearbyTerminals(
          userLocation.latitude,
          userLocation.longitude,
          radiusMeters,
          controller.signal,
        );
        if (cancelled) return;

        lastQueryRef.current = {
          coords: userLocation,
          radius: radiusMeters,
          version: forceVersion,
        };
        setRawTerminals(results);
        setHasFetched(true);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof Error && err.name === "AbortError") return;

        setError(
          err instanceof Error
            ? err.message
            : "Could not load nearby terminals. Check your connection and try again.",
        );
        setHasFetched(true);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }, FETCH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [userLocation, radiusMeters, forceVersion]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const terminals = useMemo<NearbyTerminal[]>(() => {
    if (!userLocation) return [];
    return rawTerminals
      .map((terminal) => ({
        ...terminal,
        distanceMeters: calculateDistanceMeters(userLocation, {
          latitude: terminal.latitude,
          longitude: terminal.longitude,
        }),
      }))
      .sort((a, b) => a.distanceMeters - b.distanceMeters);
  }, [rawTerminals, userLocation]);

  return {
    terminals,
    loading,
    hasFetched,
    error,
    refreshTerminals,
  };
}
