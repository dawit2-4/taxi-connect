import React from "react";
import { render } from "@testing-library/react-native";
import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { TerminalMap } from "./TerminalMap";
import {
  AlternativeRoute,
  ResolvedTerminalEndpoint,
  SelectedLocation,
  Terminal,
} from "../services/terminalService";
import {
  buildRouteMapGeometry,
  buildTerminalMap,
} from "../utils/routeVisualization";

const mockFitBounds = jest.fn();
const mockGeoJSONCalls: { id?: string; data: unknown }[] = [];

jest.mock("@maplibre/maplibre-react-native", () => {
  const reactMod = jest.requireActual<typeof import("react")>("react");
  const rnMod = jest.requireActual<typeof import("react-native")>("react-native");

  function Map({
    children,
    onDidFinishLoadingMap,
  }: {
    children?: React.ReactNode;
    onDidFinishLoadingMap?: () => void;
  }) {
    reactMod.useEffect(() => {
      onDidFinishLoadingMap?.();
    }, [onDidFinishLoadingMap]);
    return reactMod.createElement(rnMod.View, { testID: "maplibre-map" }, children);
  }

  function CameraComponent(
    { children }: { children?: React.ReactNode },
    ref: React.ForwardedRef<unknown>,
  ) {
    reactMod.useImperativeHandle(ref, () => ({
      easeTo: jest.fn(),
      fitBounds: mockFitBounds,
    }));
    return reactMod.createElement(rnMod.View, {}, children);
  }
  const Camera = reactMod.forwardRef(CameraComponent);

  function Marker({
    children,
    id,
  }: {
    children?: React.ReactNode;
    id: string;
  }) {
    return reactMod.createElement(rnMod.View, { testID: id }, children);
  }

  function GeoJSONSource({
    id,
    data,
    children,
  }: {
    id?: string;
    data: unknown;
    children?: React.ReactNode;
  }) {
    mockGeoJSONCalls.push({ id, data });
    return reactMod.createElement(
      rnMod.View,
      { testID: `geojson-${id}` },
      children,
    );
  }

  function Layer({ id }: { id?: string }) {
    return reactMod.createElement(rnMod.View, { testID: `layer-${id}` });
  }

  return { Map, Camera, Marker, GeoJSONSource, Layer };
});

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

const bole: Terminal = {
  id: "term-bole",
  name: "Bole",
  latitude: 8.9965,
  longitude: 38.7905,
};

const garment: Terminal = {
  id: "term-gar",
  name: "Garment",
  latitude: 8.98,
  longitude: 38.7578,
};

const gpsOrigin: SelectedLocation = {
  type: "current_location",
  id: "current-location",
  name: "Current location",
  latitude: 9.0225,
  longitude: 38.803,
};

const placeDest: SelectedLocation = {
  type: "place",
  id: "place-1",
  name: "Garment Market",
  latitude: 8.978,
  longitude: 38.759,
};

const resolvedOrigin: ResolvedTerminalEndpoint = {
  selectedLocation: gpsOrigin,
  terminal: megenagna,
  walkingDistanceMeters: 300,
};

const resolvedDestination: ResolvedTerminalEndpoint = {
  selectedLocation: placeDest,
  terminal: garment,
  walkingDistanceMeters: 260,
};

const routeViaMexico: AlternativeRoute = {
  route_id: "route-mexico",
  total_travel_time_minutes: 20,
  total_estimated_wait_minutes: 2,
  total_time_minutes: 22,
  hop_count: 2,
  segments: [
    {
      from_terminal_id: megenagna.id,
      to_terminal_id: mexico.id,
      travel_time_minutes: 11,
    },
    {
      from_terminal_id: mexico.id,
      to_terminal_id: garment.id,
      travel_time_minutes: 9,
    },
  ],
};

const routeViaBole: AlternativeRoute = {
  route_id: "route-bole",
  total_travel_time_minutes: 24,
  total_estimated_wait_minutes: 0,
  total_time_minutes: 24,
  hop_count: 2,
  segments: [
    {
      from_terminal_id: megenagna.id,
      to_terminal_id: bole.id,
      travel_time_minutes: 10,
    },
    {
      from_terminal_id: bole.id,
      to_terminal_id: garment.id,
      travel_time_minutes: 14,
    },
  ],
};

const terminalMap = buildTerminalMap({
  directoryTerminals: [megenagna, mexico, bole, garment],
});

beforeEach(() => {
  mockFitBounds.mockClear();
  mockGeoJSONCalls.length = 0;
});

describe("TerminalMap route visualization", () => {
  it("draws schematic route lines, boarding/alighting/transfer markers, updates on route switch, and clears cleanly", async () => {
    const geomMexico = buildRouteMapGeometry({
      origin: gpsOrigin,
      destination: placeDest,
      resolvedOrigin,
      resolvedDestination,
      selectedRoute: routeViaMexico,
      terminalMap,
    });

    const geomBole = buildRouteMapGeometry({
      origin: gpsOrigin,
      destination: placeDest,
      resolvedOrigin,
      resolvedDestination,
      selectedRoute: routeViaBole,
      terminalMap,
    });

    const { getByTestId, queryByTestId, rerender } = await render(
      <TerminalMap
        userLocation={{ latitude: 9.0225, longitude: 38.803 }}
        terminals={[]}
        selectedTerminal={null}
        origin={gpsOrigin}
        destination={placeDest}
        routeGeometry={geomMexico}
        selectedRouteId={routeViaMexico.route_id}
        onSelectTerminal={jest.fn()}
        onRecenter={jest.fn()}
        collapsedSheetHeight={260}
        focusTrigger={0}
      />,
    );

    expect(getByTestId("geojson-route-minibus-source")).toBeTruthy();
    expect(getByTestId("layer-route-minibus-line")).toBeTruthy();
    expect(getByTestId("geojson-route-walking-source")).toBeTruthy();
    expect(getByTestId("layer-route-walking-line")).toBeTruthy();
    expect(getByTestId("route-origin-marker")).toBeTruthy();
    expect(getByTestId("route-destination-marker")).toBeTruthy();
    expect(getByTestId("route-boarding-marker")).toBeTruthy();
    expect(getByTestId("route-alighting-marker")).toBeTruthy();
    expect(getByTestId(`route-transfer-marker-${mexico.id}`)).toBeTruthy();
    expect(getByTestId("route-map-legend")).toBeTruthy();
    expect(mockFitBounds).toHaveBeenCalledTimes(1);

    // Switch to the second alternative route -> updates transfer markers and refits camera.
    await rerender(
      <TerminalMap
        userLocation={{ latitude: 9.0225, longitude: 38.803 }}
        terminals={[]}
        selectedTerminal={null}
        origin={gpsOrigin}
        destination={placeDest}
        routeGeometry={geomBole}
        selectedRouteId={routeViaBole.route_id}
        onSelectTerminal={jest.fn()}
        onRecenter={jest.fn()}
        collapsedSheetHeight={260}
        focusTrigger={0}
      />,
    );

    expect(queryByTestId(`route-transfer-marker-${mexico.id}`)).toBeNull();
    expect(getByTestId(`route-transfer-marker-${bole.id}`)).toBeTruthy();
    expect(mockFitBounds).toHaveBeenCalledTimes(2);

    // Clear trip -> removes route GeoJSON sources, markers, and schematic legend.
    await rerender(
      <TerminalMap
        userLocation={{ latitude: 9.0225, longitude: 38.803 }}
        terminals={[]}
        selectedTerminal={null}
        origin={null}
        destination={null}
        routeGeometry={null}
        selectedRouteId={null}
        onSelectTerminal={jest.fn()}
        onRecenter={jest.fn()}
        collapsedSheetHeight={260}
        focusTrigger={0}
      />,
    );

    expect(queryByTestId("geojson-route-minibus-source")).toBeNull();
    expect(queryByTestId("geojson-route-walking-source")).toBeNull();
    expect(queryByTestId("route-origin-marker")).toBeNull();
    expect(queryByTestId("route-destination-marker")).toBeNull();
    expect(queryByTestId("route-boarding-marker")).toBeNull();
    expect(queryByTestId("route-alighting-marker")).toBeNull();
    expect(queryByTestId(`route-transfer-marker-${bole.id}`)).toBeNull();
    expect(queryByTestId("route-map-legend")).toBeNull();
  });
});
