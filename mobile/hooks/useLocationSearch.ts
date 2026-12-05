import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  PlaceSuggestion,
  Terminal,
  fetchAllTerminals,
  searchPlaces,
} from "../services/terminalService";
import { Coordinates, calculateDistanceMeters } from "../utils/geo";

const PLACE_SEARCH_DEBOUNCE_MS = 650;

export interface SearchableTerminal extends Terminal {
  distanceMeters?: number;
}

export interface UseLocationSearchOptions {
  enabled: boolean;
  query: string;
  nearbyTerminals: Terminal[];
  userLocation: Coordinates | null;
  skipPlaceSearch?: boolean;
}

export interface UseLocationSearchResult {
  terminalResults: SearchableTerminal[];
  placeResults: PlaceSuggestion[];
  terminalsLoading: boolean;
  terminalsError: string | null;
  placesLoading: boolean;
  placesError: string | null;
  retryTerminals: () => void;
  retryPlaces: () => void;
}

export function useLocationSearch({
  enabled,
  query,
  nearbyTerminals,
  userLocation,
  skipPlaceSearch = false,
}: UseLocationSearchOptions): UseLocationSearchResult {
  const [directoryTerminals, setDirectoryTerminals] = useState<Terminal[]>([]);
  const [hasLoadedDirectory, setHasLoadedDirectory] = useState(false);
  const [terminalsLoading, setTerminalsLoading] = useState(false);
  const [terminalsError, setTerminalsError] = useState<string | null>(null);
  const [terminalReloadTick, setTerminalReloadTick] = useState(0);

  const [placeResults, setPlaceResults] = useState<PlaceSuggestion[]>([]);
  const [placesLoading, setPlacesLoading] = useState(false);
  const [placesError, setPlacesError] = useState<string | null>(null);
  const [placeReloadTick, setPlaceReloadTick] = useState(0);

  const placeAbortRef = useRef<AbortController | null>(null);

  const retryTerminals = useCallback(() => {
    setHasLoadedDirectory(false);
    setTerminalReloadTick((t) => t + 1);
  }, []);

  const retryPlaces = useCallback(() => {
    setPlaceReloadTick((t) => t + 1);
  }, []);

  // Load full terminal directory once when search opens (or on explicit retry).
  useEffect(() => {
    if (!enabled || hasLoadedDirectory) return;

    const controller = new AbortController();
    let cancelled = false;

    void (async () => {
      setTerminalsLoading(true);
      setTerminalsError(null);
      try {
        const list = await fetchAllTerminals(controller.signal);
        if (cancelled) return;
        setDirectoryTerminals(list);
        setHasLoadedDirectory(true);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof Error && err.name === "AbortError") return;
        setTerminalsError(
          err instanceof Error
            ? err.message
            : "Could not load taxi terminals.",
        );
      } finally {
        if (!cancelled) {
          setTerminalsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [enabled, hasLoadedDirectory, terminalReloadTick]);

  // Merge nearby terminals and full directory without duplicates.
  const allTerminals = useMemo<SearchableTerminal[]>(() => {
    const byId = new Map<string, Terminal>();
    nearbyTerminals.forEach((t) => byId.set(t.id, t));
    directoryTerminals.forEach((t) => {
      if (!byId.has(t.id)) byId.set(t.id, t);
    });

    const list: SearchableTerminal[] = Array.from(byId.values()).map((t) => ({
      ...t,
      distanceMeters: userLocation
        ? calculateDistanceMeters(userLocation, {
            latitude: t.latitude,
            longitude: t.longitude,
          })
        : undefined,
    }));

    list.sort((a, b) => {
      if (a.distanceMeters != null && b.distanceMeters != null) {
        return a.distanceMeters - b.distanceMeters;
      }
      return a.name.localeCompare(b.name);
    });

    return list;
  }, [nearbyTerminals, directoryTerminals, userLocation]);

  // Case-insensitive filtering on terminal name (no API calls per keystroke).
  const terminalResults = useMemo<SearchableTerminal[]>(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return allTerminals;

    const matches = allTerminals.filter((t) =>
      t.name.toLowerCase().includes(trimmed),
    );
    matches.sort((a, b) => {
      const aStarts = a.name.toLowerCase().startsWith(trimmed) ? 0 : 1;
      const bStarts = b.name.toLowerCase().startsWith(trimmed) ? 0 : 1;
      if (aStarts !== bStarts) return aStarts - bStarts;
      if (a.distanceMeters != null && b.distanceMeters != null) {
        return a.distanceMeters - b.distanceMeters;
      }
      return a.name.localeCompare(b.name);
    });
    return matches;
  }, [allTerminals, query]);

  // Debounced place search using existing OpenStreetMap Nominatim integration.
  useEffect(() => {
    const trimmed = query.trim();
    if (!enabled || skipPlaceSearch || trimmed.length < 3) {
      placeAbortRef.current?.abort();
      setPlaceResults([]);
      setPlacesLoading(false);
      setPlacesError(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      if (cancelled) return;
      placeAbortRef.current?.abort();
      const controller = new AbortController();
      placeAbortRef.current = controller;

      setPlacesLoading(true);
      setPlacesError(null);
      try {
        const results = await searchPlaces(trimmed, controller.signal);
        if (cancelled) return;
        setPlaceResults(results);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof Error && err.name === "AbortError") return;
        setPlaceResults([]);
        setPlacesError(
          err instanceof Error ? err.message : "Could not search places.",
        );
      } finally {
        if (!cancelled) {
          setPlacesLoading(false);
        }
      }
    }, PLACE_SEARCH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [enabled, query, skipPlaceSearch, placeReloadTick]);

  useEffect(() => {
    return () => {
      placeAbortRef.current?.abort();
    };
  }, []);

  return {
    terminalResults,
    placeResults,
    terminalsLoading,
    terminalsError,
    placesLoading,
    placesError,
    retryTerminals,
    retryPlaces,
  };
}
