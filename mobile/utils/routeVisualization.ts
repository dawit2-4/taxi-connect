import {
  AlternativeRoute,
  ResolvedTerminalEndpoint,
  SelectedLocation,
  Terminal,
} from "../services/terminalService";
import { Coordinates, calculateDistanceMeters } from "./geo";

const WALK_CONNECTOR_MIN_DISTANCE_METERS = 15;

export interface RouteTerminalStop {
  terminalId: string;
  name: string;
  coordinates: Coordinates | null;
  role: "boarding" | "transfer" | "alighting";
  sequenceNumber: number;
}

export interface QueueConfidenceSummary {
  average: number;
  min: number;
  max: number;
  reportedSegments: number;
  totalSegments: number;
}

export interface RouteTimelineSummary {
  stops: RouteTerminalStop[];
  transferCount: number;
  queueConfidence: QueueConfidenceSummary | null;
  hasMissingCoordinates: boolean;
}

export interface TransferStopMarker {
  terminal: Terminal;
  sequenceNumber: number;
}

export interface RouteMapGeometry {
  minibusFeatureCollection: GeoJSON.FeatureCollection<GeoJSON.LineString>;
  walkingFeatureCollection: GeoJSON.FeatureCollection<GeoJSON.LineString>;
  boardingTerminal: Terminal | null;
  alightingTerminal: Terminal | null;
  transferStops: TransferStopMarker[];
  routeCoordinates: Coordinates[];
}

export function buildTerminalMap(sources: {
  directoryTerminals?: Terminal[];
  nearbyTerminals?: Terminal[];
  resolvedOrigin?: ResolvedTerminalEndpoint | null;
  resolvedDestination?: ResolvedTerminalEndpoint | null;
}): Map<string, Terminal> {
  const map = new Map<string, Terminal>();
  const add = (terminal: Terminal | null | undefined) => {
    if (!terminal || !terminal.id) return;
    map.set(terminal.id, terminal);
  };

  for (const t of sources.directoryTerminals ?? []) add(t);
  for (const t of sources.nearbyTerminals ?? []) add(t);
  add(sources.resolvedOrigin?.terminal);
  add(sources.resolvedDestination?.terminal);

  return map;
}

function resolveTerminalInfo(
  terminalId: string,
  terminalMap: Map<string, Terminal>,
  resolvedOrigin?: ResolvedTerminalEndpoint | null,
  resolvedDestination?: ResolvedTerminalEndpoint | null,
): Terminal | null {
  const fromMap = terminalMap.get(terminalId);
  if (fromMap) return fromMap;
  if (resolvedOrigin?.terminal.id === terminalId) return resolvedOrigin.terminal;
  if (resolvedDestination?.terminal.id === terminalId) {
    return resolvedDestination.terminal;
  }
  return null;
}

function fallbackTerminalName(terminalId: string): string {
  return `Terminal ${terminalId.slice(0, 6)}`;
}

export function extractRouteTimeline(
  route: AlternativeRoute,
  terminalMap: Map<string, Terminal>,
  resolvedOrigin?: ResolvedTerminalEndpoint | null,
  resolvedDestination?: ResolvedTerminalEndpoint | null,
): RouteTimelineSummary {
  const segments = Array.isArray(route.segments) ? route.segments : [];
  if (segments.length === 0) {
    return {
      stops: [],
      transferCount: Math.max(0, route.hop_count - 1),
      queueConfidence: null,
      hasMissingCoordinates: true,
    };
  }

  const orderedIds: string[] = [segments[0].from_terminal_id];
  for (const seg of segments) {
    orderedIds.push(seg.to_terminal_id);
  }

  let hasMissingCoordinates = false;
  const stops: RouteTerminalStop[] = orderedIds.map((id, idx) => {
    const terminal = resolveTerminalInfo(
      id,
      terminalMap,
      resolvedOrigin,
      resolvedDestination,
    );
    if (!terminal) {
      hasMissingCoordinates = true;
    }
    const role: RouteTerminalStop["role"] =
      idx === 0
        ? "boarding"
        : idx === orderedIds.length - 1
          ? "alighting"
          : "transfer";

    return {
      terminalId: id,
      name: terminal?.name ?? fallbackTerminalName(id),
      coordinates: terminal
        ? { latitude: terminal.latitude, longitude: terminal.longitude }
        : null,
      role,
      sequenceNumber: idx + 1,
    };
  });

  const confidenceValues = segments
    .map((s) => s.queue_confidence)
    .filter(
      (c): c is number => typeof c === "number" && Number.isFinite(c) && c >= 0,
    );

  const queueConfidence: QueueConfidenceSummary | null =
    confidenceValues.length > 0
      ? {
          average:
            confidenceValues.reduce((sum, val) => sum + val, 0) /
            confidenceValues.length,
          min: Math.min(...confidenceValues),
          max: Math.max(...confidenceValues),
          reportedSegments: confidenceValues.length,
          totalSegments: segments.length,
        }
      : null;

  return {
    stops,
    transferCount: Math.max(0, route.hop_count - 1),
    queueConfidence,
    hasMissingCoordinates,
  };
}

export function buildRouteMapGeometry(params: {
  origin: SelectedLocation | null;
  destination: SelectedLocation | null;
  resolvedOrigin: ResolvedTerminalEndpoint | null;
  resolvedDestination: ResolvedTerminalEndpoint | null;
  selectedRoute: AlternativeRoute | null;
  terminalMap: Map<string, Terminal>;
}): RouteMapGeometry {
  const {
    origin,
    destination,
    resolvedOrigin,
    resolvedDestination,
    selectedRoute,
    terminalMap,
  } = params;

  const minibusFeatures: Array<GeoJSON.Feature<GeoJSON.LineString>> = [];
  const walkingFeatures: Array<GeoJSON.Feature<GeoJSON.LineString>> = [];
  const transferStops: TransferStopMarker[] = [];
  const routeCoordinates: Coordinates[] = [];

  if (origin) {
    routeCoordinates.push({
      latitude: origin.latitude,
      longitude: origin.longitude,
    });
  }
  if (destination) {
    routeCoordinates.push({
      latitude: destination.latitude,
      longitude: destination.longitude,
    });
  }

  if (!selectedRoute || selectedRoute.segments.length === 0) {
    return {
      minibusFeatureCollection: {
        type: "FeatureCollection",
        features: [],
      },
      walkingFeatureCollection: {
        type: "FeatureCollection",
        features: [],
      },
      boardingTerminal: null,
      alightingTerminal: null,
      transferStops: [],
      routeCoordinates,
    };
  }

  selectedRoute.segments.forEach((segment, index) => {
    const fromTerminal = resolveTerminalInfo(
      segment.from_terminal_id,
      terminalMap,
      resolvedOrigin,
      resolvedDestination,
    );
    const toTerminal = resolveTerminalInfo(
      segment.to_terminal_id,
      terminalMap,
      resolvedOrigin,
      resolvedDestination,
    );

    if (fromTerminal && toTerminal) {
      // Prefer the seeded road path; fall back to a straight terminal-to-
      // terminal line for edges without geometry yet.
      const legCoordinates: [number, number][] =
        segment.geometry && segment.geometry.length >= 2
          ? segment.geometry
          : [
              [fromTerminal.longitude, fromTerminal.latitude],
              [toTerminal.longitude, toTerminal.latitude],
            ];
      minibusFeatures.push({
        type: "Feature",
        id: `schematic-leg-${index}`,
        properties: {
          segmentIndex: index,
          fromTerminalId: segment.from_terminal_id,
          toTerminalId: segment.to_terminal_id,
          travelTimeMinutes: segment.travel_time_minutes,
          schematic: true,
        },
        geometry: {
          type: "LineString",
          coordinates: legCoordinates,
        },
      });
    }

    if (index > 0 && fromTerminal) {
      transferStops.push({
        terminal: fromTerminal,
        sequenceNumber: index,
      });
    }

    if (fromTerminal) {
      routeCoordinates.push({
        latitude: fromTerminal.latitude,
        longitude: fromTerminal.longitude,
      });
    }
    if (toTerminal) {
      routeCoordinates.push({
        latitude: toTerminal.latitude,
        longitude: toTerminal.longitude,
      });
    }
  });

  let boardingTerminal: Terminal | null = null;
  if (origin && resolvedOrigin) {
    const boardTerm = resolvedOrigin.terminal;
    const walkMeters = calculateDistanceMeters(origin, boardTerm);
    if (
      origin.type !== "terminal" &&
      walkMeters >= WALK_CONNECTOR_MIN_DISTANCE_METERS
    ) {
      boardingTerminal = boardTerm;
      walkingFeatures.push({
        type: "Feature",
        id: "walk-to-board",
        properties: { kind: "walk_to_board" },
        geometry: {
          type: "LineString",
          coordinates: [
            [origin.longitude, origin.latitude],
            [boardTerm.longitude, boardTerm.latitude],
          ],
        },
      });
    }
    routeCoordinates.push({
      latitude: boardTerm.latitude,
      longitude: boardTerm.longitude,
    });
  }

  let alightingTerminal: Terminal | null = null;
  if (destination && resolvedDestination) {
    const alightTerm = resolvedDestination.terminal;
    const walkMeters = calculateDistanceMeters(alightTerm, destination);
    if (
      destination.type !== "terminal" &&
      walkMeters >= WALK_CONNECTOR_MIN_DISTANCE_METERS
    ) {
      alightingTerminal = alightTerm;
      walkingFeatures.push({
        type: "Feature",
        id: "walk-from-alight",
        properties: { kind: "walk_from_alight" },
        geometry: {
          type: "LineString",
          coordinates: [
            [alightTerm.longitude, alightTerm.latitude],
            [destination.longitude, destination.latitude],
          ],
        },
      });
    }
    routeCoordinates.push({
      latitude: alightTerm.latitude,
      longitude: alightTerm.longitude,
    });
  }

  return {
    minibusFeatureCollection: {
      type: "FeatureCollection",
      features: minibusFeatures,
    },
    walkingFeatureCollection: {
      type: "FeatureCollection",
      features: walkingFeatures,
    },
    boardingTerminal,
    alightingTerminal,
    transferStops,
    routeCoordinates,
  };
}
