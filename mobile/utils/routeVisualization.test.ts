import { describe, it, expect } from "@jest/globals";
import {
  AlternativeRoute,
  ResolvedTerminalEndpoint,
  SelectedLocation,
  Terminal,
} from "../services/terminalService";
import {
  buildRouteMapGeometry,
  buildTerminalMap,
  extractRouteTimeline,
} from "./routeVisualization";

const megenagna: Terminal = {
  id: "term-meg",
  name: "Megenagna",
  latitude: 9.0205,
  longitude: 38.8012,
};

const mexico: Terminal = {
  id: "term-mex",
  name: "Mexico",
  latitude: 9.0101,
  longitude: 38.7453,
};

const garment: Terminal = {
  id: "term-gar",
  name: "Garment",
  latitude: 8.98,
  longitude: 38.7578,
};

const directRoute: AlternativeRoute = {
  route_id: "route-direct",
  total_travel_time_minutes: 25,
  total_estimated_wait_minutes: 0,
  total_time_minutes: 25,
  hop_count: 1,
  segments: [
    {
      from_terminal_id: megenagna.id,
      to_terminal_id: garment.id,
      travel_time_minutes: 25,
    },
  ],
};

const multiHopRoute: AlternativeRoute = {
  route_id: "route-via-mexico",
  total_travel_time_minutes: 20,
  total_estimated_wait_minutes: 4,
  total_time_minutes: 24,
  hop_count: 2,
  segments: [
    {
      from_terminal_id: megenagna.id,
      to_terminal_id: mexico.id,
      travel_time_minutes: 12,
      estimated_wait_minutes: 4,
      queue_confidence: 0.8,
    },
    {
      from_terminal_id: mexico.id,
      to_terminal_id: garment.id,
      travel_time_minutes: 8,
    },
  ],
};

describe("routeVisualization", () => {
  it("extracts direct and multi-hop terminal sequences without fabricating missing queue confidence", () => {
    const map = buildTerminalMap({
      directoryTerminals: [megenagna, mexico, garment],
    });

    const directSummary = extractRouteTimeline(directRoute, map);
    expect(directSummary.transferCount).toBe(0);
    expect(directSummary.stops.map((s) => s.name)).toEqual([
      "Megenagna",
      "Garment",
    ]);
    expect(directSummary.queueConfidence).toBeNull();

    const multiSummary = extractRouteTimeline(multiHopRoute, map);
    expect(multiSummary.transferCount).toBe(1);
    expect(multiSummary.stops.map((s) => `${s.role}:${s.name}`)).toEqual([
      "boarding:Megenagna",
      "transfer:Mexico",
      "alighting:Garment",
    ]);
    expect(multiSummary.queueConfidence).toEqual({
      average: 0.8,
      min: 0.8,
      max: 0.8,
      reportedSegments: 1,
      totalSegments: 2,
    });
  });

  it("builds schematic GeoJSON lines, walking connectors, and intermediate transfer markers", () => {
    const map = buildTerminalMap({
      directoryTerminals: [megenagna, mexico, garment],
    });

    const gpsOrigin: SelectedLocation = {
      type: "current_location",
      id: "current-location",
      name: "Current location",
      latitude: 9.023,
      longitude: 38.803,
    };
    const placeDest: SelectedLocation = {
      type: "place",
      id: "place-1",
      name: "Garment Market",
      latitude: 8.977,
      longitude: 38.759,
    };

    const resolvedOrigin: ResolvedTerminalEndpoint = {
      selectedLocation: gpsOrigin,
      terminal: megenagna,
      walkingDistanceMeters: 340,
    };
    const resolvedDestination: ResolvedTerminalEndpoint = {
      selectedLocation: placeDest,
      terminal: garment,
      walkingDistanceMeters: 360,
    };

    const geometry = buildRouteMapGeometry({
      origin: gpsOrigin,
      destination: placeDest,
      resolvedOrigin,
      resolvedDestination,
      selectedRoute: multiHopRoute,
      terminalMap: map,
    });

    expect(geometry.minibusFeatureCollection.features).toHaveLength(2);
    expect(geometry.minibusFeatureCollection.features[0].properties).toMatchObject(
      {
        schematic: true,
        fromTerminalId: megenagna.id,
        toTerminalId: mexico.id,
      },
    );
    expect(geometry.walkingFeatureCollection.features).toHaveLength(2);
    expect(geometry.boardingTerminal?.id).toBe(megenagna.id);
    expect(geometry.alightingTerminal?.id).toBe(garment.id);
    expect(geometry.transferStops).toEqual([
      { terminal: mexico, sequenceNumber: 1 },
    ]);
    expect(geometry.routeCoordinates.length).toBeGreaterThanOrEqual(5);
  });

  it("omits walking connectors and boarding/alighting duplicates for terminal-to-terminal trips", () => {
    const map = buildTerminalMap({
      directoryTerminals: [megenagna, garment],
    });
    const termOrigin: SelectedLocation = {
      type: "terminal",
      id: megenagna.id,
      name: megenagna.name,
      latitude: megenagna.latitude,
      longitude: megenagna.longitude,
    };
    const termDest: SelectedLocation = {
      type: "terminal",
      id: garment.id,
      name: garment.name,
      latitude: garment.latitude,
      longitude: garment.longitude,
    };

    const geometry = buildRouteMapGeometry({
      origin: termOrigin,
      destination: termDest,
      resolvedOrigin: {
        selectedLocation: termOrigin,
        terminal: megenagna,
        walkingDistanceMeters: 0,
      },
      resolvedDestination: {
        selectedLocation: termDest,
        terminal: garment,
        walkingDistanceMeters: 0,
      },
      selectedRoute: directRoute,
      terminalMap: map,
    });

    expect(geometry.minibusFeatureCollection.features).toHaveLength(1);
    expect(geometry.walkingFeatureCollection.features).toHaveLength(0);
    expect(geometry.boardingTerminal).toBeNull();
    expect(geometry.alightingTerminal).toBeNull();
    expect(geometry.transferStops).toEqual([]);
  });

  it("draws the seeded road geometry for a leg when present, straight line when absent", () => {
    const map = buildTerminalMap({
      directoryTerminals: [megenagna, mexico, garment],
    });
    const roadGeometry: [number, number][] = [
      [38.8012, 9.0205],
      [38.78, 9.015],
      [38.7453, 9.0101],
    ];
    const routeWithGeometry: AlternativeRoute = {
      ...multiHopRoute,
      segments: [
        { ...multiHopRoute.segments[0], geometry: roadGeometry },
        multiHopRoute.segments[1],
      ],
    };

    const geometry = buildRouteMapGeometry({
      origin: null,
      destination: null,
      resolvedOrigin: null,
      resolvedDestination: null,
      selectedRoute: routeWithGeometry,
      terminalMap: map,
    });

    expect(geometry.minibusFeatureCollection.features).toHaveLength(2);
    // First leg follows the road polyline exactly.
    expect(
      geometry.minibusFeatureCollection.features[0].geometry.coordinates,
    ).toEqual(roadGeometry);
    // Second leg has no geometry yet: straight terminal-to-terminal line.
    expect(
      geometry.minibusFeatureCollection.features[1].geometry.coordinates,
    ).toEqual([
      [mexico.longitude, mexico.latitude],
      [garment.longitude, garment.latitude],
    ]);
  });
});
