import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { describe, it, expect, jest } from "@jest/globals";
import { RouteResultsPanel } from "./RouteResultsPanel";
import {
  AlternativeRoute,
  ResolvedTerminalEndpoint,
  RouteSearchPayload,
  Terminal,
} from "../services/terminalService";
import { buildTerminalMap } from "../utils/routeVisualization";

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

const trip: RouteSearchPayload = {
  origin: {
    type: "current_location",
    id: "current-location",
    name: "Current location",
    latitude: 9.022,
    longitude: 38.803,
  },
  destination: {
    type: "place",
    id: "place-dest",
    name: "Garment Square",
    latitude: 8.979,
    longitude: 38.759,
  },
};

const resolvedOrigin: ResolvedTerminalEndpoint = {
  selectedLocation: trip.origin,
  terminal: megenagna,
  walkingDistanceMeters: 310,
};

const resolvedDestination: ResolvedTerminalEndpoint = {
  selectedLocation: trip.destination,
  terminal: garment,
  walkingDistanceMeters: 180,
};

const directAlt: AlternativeRoute = {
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

const transferAlt: AlternativeRoute = {
  route_id: "route-transfer",
  total_travel_time_minutes: 19,
  total_estimated_wait_minutes: 4,
  total_time_minutes: 23,
  hop_count: 2,
  segments: [
    {
      from_terminal_id: megenagna.id,
      to_terminal_id: mexico.id,
      travel_time_minutes: 11,
      estimated_wait_minutes: 4,
      queue_confidence: 0.75,
    },
    {
      from_terminal_id: mexico.id,
      to_terminal_id: garment.id,
      travel_time_minutes: 8,
    },
  ],
};

const terminalMap = buildTerminalMap({
  directoryTerminals: [megenagna, mexico, garment],
});

describe("RouteResultsPanel", () => {
  it("renders direct and multi-hop alternatives with provisional times, walk distances, and optional confidence", async () => {
    const onSelectRoute = jest.fn();

    const { getByText, getByTestId, getAllByText } = await render(
      <RouteResultsPanel
        trip={trip}
        status="ready"
        error={null}
        errorCode={null}
        resolvedOrigin={resolvedOrigin}
        resolvedDestination={resolvedDestination}
        alternatives={[transferAlt, directAlt]}
        selectedRouteId={transferAlt.route_id}
        terminalMap={terminalMap}
        onSelectRoute={onSelectRoute}
        onRetry={jest.fn()}
        onEditTrip={jest.fn()}
      />,
    );

    // Provisional disclaimer and prominent total journey times
    expect(getByText(/Provisional travel & wait estimates/i)).toBeTruthy();
    expect(getByText("~23 min")).toBeTruthy();
    expect(getByText("~25 min")).toBeTruthy();

    // Travel time, wait time, transfers, terminal sequence, walking distance, confidence
    expect(getByText("19 min ride")).toBeTruthy();
    expect(getByText("~4 min wait")).toBeTruthy();
    expect(getByText("1 transfer · 2 legs")).toBeTruthy();
    expect(getByText("Direct · 1 leg")).toBeTruthy();
    expect(getByText("Mexico")).toBeTruthy();
    // Dotted journey timeline names every stop of the transfer route.
    expect(getByTestId("route-timeline-route-transfer")).toBeTruthy();
    expect(getAllByText("Megenagna").length).toBeGreaterThanOrEqual(1);
    expect(getAllByText("Garment").length).toBeGreaterThanOrEqual(1);
    expect(getAllByText(/310 m walk to board · 180 m walk after alight/)).toHaveLength(
      2,
    );
    expect(getByText("Queue confidence 75%")).toBeTruthy();
    expect(getByText("Live queue confidence unavailable")).toBeTruthy();

    expect(
      getByTestId("route-option-route-transfer").props.accessibilityState,
    ).toEqual({ selected: true });
    expect(
      getByTestId("route-option-route-direct").props.accessibilityState,
    ).toEqual({ selected: false });

    await fireEvent.press(getByTestId("route-option-route-direct"));
    expect(onSelectRoute).toHaveBeenCalledWith("route-direct");
  });

  it("renders resolving and loading_routes states distinctly", async () => {
    const { getByTestId, getByText, rerender } = await render(
      <RouteResultsPanel
        trip={trip}
        status="resolving"
        error={null}
        errorCode={null}
        resolvedOrigin={null}
        resolvedDestination={null}
        alternatives={[]}
        selectedRouteId={null}
        terminalMap={terminalMap}
        onSelectRoute={jest.fn()}
        onRetry={jest.fn()}
        onEditTrip={jest.fn()}
      />,
    );

    expect(getByTestId("route-loading-state")).toBeTruthy();
    expect(getByText("Finding nearest taxi terminals…")).toBeTruthy();

    await rerender(
      <RouteResultsPanel
        trip={trip}
        status="loading_routes"
        error={null}
        errorCode={null}
        resolvedOrigin={resolvedOrigin}
        resolvedDestination={resolvedDestination}
        alternatives={[]}
        selectedRouteId={null}
        terminalMap={terminalMap}
        onSelectRoute={jest.fn()}
        onRetry={jest.fn()}
        onEditTrip={jest.fn()}
      />,
    );

    expect(getByText("Calculating minibus routes…")).toBeTruthy();
  });

  it("renders no-nearby-terminal, no-route, invalid-response, error, and empty states with actions", async () => {
    const onRetry = jest.fn();
    const onEditTrip = jest.fn();

    const { getByTestId, getByText, rerender } = await render(
      <RouteResultsPanel
        trip={trip}
        status="error"
        error='No taxi terminal found within 3 km of "Far Place".'
        errorCode="NO_NEARBY_TERMINAL"
        resolvedOrigin={null}
        resolvedDestination={null}
        alternatives={[]}
        selectedRouteId={null}
        terminalMap={terminalMap}
        onSelectRoute={jest.fn()}
        onRetry={onRetry}
        onEditTrip={onEditTrip}
      />,
    );

    expect(getByTestId("route-no-nearby-terminal-state")).toBeTruthy();
    await fireEvent.press(getByText("Edit locations"));
    expect(onEditTrip).toHaveBeenCalledTimes(1);

    await rerender(
      <RouteResultsPanel
        trip={trip}
        status="no_routes"
        error="No route found between these terminals."
        errorCode={null}
        resolvedOrigin={resolvedOrigin}
        resolvedDestination={resolvedDestination}
        alternatives={[]}
        selectedRouteId={null}
        terminalMap={terminalMap}
        onSelectRoute={jest.fn()}
        onRetry={onRetry}
        onEditTrip={onEditTrip}
      />,
    );
    expect(getByTestId("route-no-routes-state")).toBeTruthy();
    expect(getByText(/Resolved: Megenagna → Garment/)).toBeTruthy();

    await rerender(
      <RouteResultsPanel
        trip={trip}
        status="error"
        error="Route lookup returned malformed JSON."
        errorCode="INVALID_RESPONSE"
        resolvedOrigin={resolvedOrigin}
        resolvedDestination={resolvedDestination}
        alternatives={[]}
        selectedRouteId={null}
        terminalMap={terminalMap}
        onSelectRoute={jest.fn()}
        onRetry={onRetry}
        onEditTrip={onEditTrip}
      />,
    );
    expect(getByTestId("route-invalid-response-state")).toBeTruthy();

    await rerender(
      <RouteResultsPanel
        trip={trip}
        status="error"
        error="Route lookup failed (HTTP 500)"
        errorCode="REQUEST_FAILED"
        resolvedOrigin={resolvedOrigin}
        resolvedDestination={resolvedDestination}
        alternatives={[]}
        selectedRouteId={null}
        terminalMap={terminalMap}
        onSelectRoute={jest.fn()}
        onRetry={onRetry}
        onEditTrip={onEditTrip}
      />,
    );
    expect(getByTestId("route-error-state")).toBeTruthy();
    await fireEvent.press(getByText("Retry"));
    expect(onRetry).toHaveBeenCalledTimes(1);

    await rerender(
      <RouteResultsPanel
        trip={trip}
        status="ready"
        error={null}
        errorCode={null}
        resolvedOrigin={resolvedOrigin}
        resolvedDestination={resolvedDestination}
        alternatives={[]}
        selectedRouteId={null}
        terminalMap={terminalMap}
        onSelectRoute={jest.fn()}
        onRetry={onRetry}
        onEditTrip={onEditTrip}
      />,
    );
    expect(getByTestId("route-empty-state")).toBeTruthy();
  });
});
