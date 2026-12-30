import React from "react";
import { AppState, type AppStateStatus, Platform } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import * as Location from "expo-location";
import App, { getTopmostSheet } from "./App";
import * as routePlanningModule from "./hooks/useRoutePlanning";
import {
  fetchAllTerminals,
  fetchNearbyTerminals,
  fetchRouteAlternatives,
  searchPlaces,
} from "./services/terminalService";

jest.mock("./services/terminalService", () => {
  const actual = jest.requireActual(
    "./services/terminalService",
  ) as typeof import("./services/terminalService");
  return {
    ...actual,
    fetchNearbyTerminals: jest.fn(),
    fetchAllTerminals: jest.fn(),
    fetchRouteAlternatives: jest.fn(),
    searchPlaces: jest.fn(),
  };
});

const mockTerminals = [
  {
    id: "term-1",
    name: "Megenagna",
    latitude: 9.033,
    longitude: 38.742,
  },
  {
    id: "term-2",
    name: "Bole",
    latitude: 9.04,
    longitude: 38.75,
  },
];

const mockAllTerminals = [
  ...mockTerminals,
  {
    id: "term-3",
    name: "Garment",
    latitude: 8.98,
    longitude: 38.7578,
  },
];

const mockPlace = {
  id: "place-1",
  name: "Meskel Square",
  displayName: "Meskel Square, Addis Ababa, Ethiopia",
  latitude: 9.0108,
  longitude: 38.7613,
};

describe("Nearby Taxi Terminal Discovery & Automatic Location Activation", () => {
  let appStateListeners: Array<(state: AppStateStatus) => void>;
  const originalPlatformOS = Platform.OS;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    Platform.OS = "android";
    appStateListeners = [];
    jest
      .spyOn(AppState, "addEventListener")
      .mockImplementation((_event, listener) => {
        appStateListeners.push(listener as (state: AppStateStatus) => void);
        return { remove: jest.fn() };
      });

    (Location.getForegroundPermissionsAsync as jest.Mock)
      .mockReset()
      .mockResolvedValue({
        status: "granted",
        canAskAgain: true,
      });
    (Location.requestForegroundPermissionsAsync as jest.Mock)
      .mockReset()
      .mockResolvedValue({
        status: "granted",
        canAskAgain: true,
      });
    (Location.hasServicesEnabledAsync as jest.Mock)
      .mockReset()
      .mockResolvedValue(true);
    (Location.enableNetworkProviderAsync as jest.Mock)
      .mockReset()
      .mockResolvedValue(undefined);
    (Location.getLastKnownPositionAsync as jest.Mock)
      .mockReset()
      .mockResolvedValue(null);
    (Location.getCurrentPositionAsync as jest.Mock)
      .mockReset()
      .mockResolvedValue({
        coords: { latitude: 9.03, longitude: 38.74 },
      });
    (Location.watchPositionAsync as jest.Mock)
      .mockReset()
      .mockResolvedValue({ remove: jest.fn() });
    (fetchNearbyTerminals as jest.Mock)
      .mockReset()
      .mockResolvedValue(mockTerminals);
    (fetchAllTerminals as jest.Mock)
      .mockReset()
      .mockResolvedValue(mockAllTerminals);
    (fetchRouteAlternatives as jest.Mock)
      .mockReset()
      .mockResolvedValue([]);
    (searchPlaces as jest.Mock)
      .mockReset()
      .mockResolvedValue([mockPlace]);
  });

  afterEach(() => {
    Platform.OS = originalPlatformOS;
    jest.restoreAllMocks();
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  async function flushAsync() {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  async function settleDebounce() {
    await act(async () => {
      jest.advanceTimersByTime(250);
    });
    await flushAsync();
  }

  it("Scenario 1 & 2: fresh install with GPS off requests permission, triggers system dialog, and auto-loads terminals when enabled", async () => {
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      status: "undetermined",
      canAskAgain: true,
    });
    (Location.requestForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce(
      {
        status: "granted",
        canAskAgain: true,
      },
    );
    // First check: GPS off -> after enableNetworkProviderAsync resolves: GPS on
    (Location.hasServicesEnabledAsync as jest.Mock)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    const { getByText, getByTestId, unmount } = await render(<App />);
    await flushAsync();
    await settleDebounce();

    expect(Location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(Location.enableNetworkProviderAsync).toHaveBeenCalledTimes(1);
    expect(Location.getCurrentPositionAsync).toHaveBeenCalledWith(
      expect.objectContaining({ mayShowUserSettingsDialog: false }),
    );
    expect(fetchNearbyTerminals).toHaveBeenCalledWith(
      9.03,
      38.74,
      2000,
      expect.anything(),
    );
    expect(getByTestId("user-location-marker")).toBeTruthy();
    expect(getByText("2 terminals found")).toBeTruthy();

    await unmount();
  });

  it("Scenario 3: user grants permission but declines system enable-GPS dialog", async () => {
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      status: "undetermined",
      canAskAgain: true,
    });
    (Location.hasServicesEnabledAsync as jest.Mock).mockResolvedValue(false);
    (Location.enableNetworkProviderAsync as jest.Mock).mockRejectedValueOnce(
      new Error("User declined location settings"),
    );

    const { getByText, queryByTestId, unmount } = await render(<App />);
    await flushAsync();

    expect(Location.enableNetworkProviderAsync).toHaveBeenCalledTimes(1);
    // Must not trigger a duplicate system dialog via getCurrentPositionAsync
    expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
    expect(queryByTestId("user-location-marker")).toBeNull();
    expect(getByText("Location services needed")).toBeTruthy();
    expect(getByText("Turn on location")).toBeTruthy();
    expect(getByText("Open settings")).toBeTruthy();

    await unmount();
  });

  it("Scenario 4: permission already granted and GPS already enabled skips redundant permission prompt", async () => {
    const { getByText, getByTestId, queryByTestId, queryByText, unmount } =
      await render(<App />);
    await flushAsync();
    await settleDebounce();

    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(Location.enableNetworkProviderAsync).not.toHaveBeenCalled();
    expect(getByTestId("user-location-marker")).toBeTruthy();
    expect(getByText("2 terminals found")).toBeTruthy();

    // Verify list/marker selection flow still works cleanly
    await fireEvent.press(getByText("Megenagna"));
    await flushAsync();
    expect(getByTestId("terminal-detail-card")).toBeTruthy();

    await fireEvent.press(getByTestId("terminal-term-2"));
    await flushAsync();
    // Stage 2 redesign: detail card shows the selected terminal without
    // raw coordinates.
    expect(getByTestId("terminal-detail-card")).toBeTruthy();
    expect(getByText("Selected terminal")).toBeTruthy();
    expect(queryByText("9.0400, 38.7500")).toBeNull();

    await fireEvent.press(getByText("×"));
    await flushAsync();
    expect(queryByTestId("terminal-detail-card")).toBeNull();

    await unmount();
  });

  it("Scenario 5: GPS disabled initially, then enabled in Android Settings and resumed", async () => {
    (Location.hasServicesEnabledAsync as jest.Mock).mockResolvedValueOnce(
      false,
    );
    (Location.enableNetworkProviderAsync as jest.Mock).mockRejectedValueOnce(
      new Error("Declined"),
    );
    (Location.hasServicesEnabledAsync as jest.Mock).mockResolvedValueOnce(
      false,
    );

    const { getByText, getByTestId, unmount } = await render(<App />);
    await flushAsync();

    expect(getByText("Location services needed")).toBeTruthy();

    // User enables GPS in Android Settings and returns to the app
    (Location.hasServicesEnabledAsync as jest.Mock).mockResolvedValue(true);

    await act(async () => {
      appStateListeners.forEach((cb) => cb("background"));
      appStateListeners.forEach((cb) => cb("active"));
    });
    await flushAsync();
    await settleDebounce();

    // Must resume automatically without re-opening the system dialog
    expect(Location.enableNetworkProviderAsync).toHaveBeenCalledTimes(1);
    expect(getByTestId("user-location-marker")).toBeTruthy();
    expect(fetchNearbyTerminals).toHaveBeenCalledWith(
      9.03,
      38.74,
      2000,
      expect.anything(),
    );

    await unmount();
  });

  it("Scenario 6: handles temporary denial and permanent denial distinctly", async () => {
    // Temporary denial (canAskAgain: true)
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      status: "undetermined",
      canAskAgain: true,
    });
    (Location.requestForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce(
      {
        status: "denied",
        canAskAgain: true,
      },
    );

    const { getByText, queryByTestId, unmount } = await render(<App />);
    await flushAsync();

    expect(queryByTestId("user-location-marker")).toBeNull();
    expect(getByText("Location permission needed")).toBeTruthy();
    expect(getByText("Allow location")).toBeTruthy();
    expect(getByText("Open settings")).toBeTruthy();
    expect(fetchNearbyTerminals).not.toHaveBeenCalled();

    // Second denial becomes permanent (canAskAgain: false)
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      status: "denied",
      canAskAgain: true,
    });
    (Location.requestForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce(
      {
        status: "denied",
        canAskAgain: false,
      },
    );

    await fireEvent.press(getByText("Allow location"));
    await flushAsync();

    expect(getByText("Location permission is off")).toBeTruthy();
    expect(getByText("Open settings")).toBeTruthy();
    expect(getByText("Check again")).toBeTruthy();

    await unmount();
  });

  it("Scenario 7: handles temporary location provider failure and recovers on retry", async () => {
    (Location.getCurrentPositionAsync as jest.Mock)
      .mockRejectedValueOnce(new Error("Location provider unavailable"))
      .mockResolvedValueOnce({
        coords: { latitude: 9.03, longitude: 38.74 },
      });

    const { getByText, getByTestId, unmount } = await render(<App />);
    await flushAsync();

    expect(getByText("Could not get your location")).toBeTruthy();
    expect(getByText("Try again")).toBeTruthy();

    await fireEvent.press(getByText("Try again"));
    await flushAsync();
    await settleDebounce();

    expect(getByTestId("user-location-marker")).toBeTruthy();
    expect(getByText("2 terminals found")).toBeTruthy();

    await unmount();
  });

  it("uses last-known position first and updates when fresh GPS resolves", async () => {
    (Location.getLastKnownPositionAsync as jest.Mock).mockResolvedValueOnce({
      coords: { latitude: 9.02, longitude: 38.73 },
    });

    let resolveFresh!: (val: unknown) => void;
    (Location.getCurrentPositionAsync as jest.Mock).mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveFresh = res;
        }),
    );

    const { getByTestId, unmount } = await render(<App />);
    await flushAsync();

    // Last-known position renders user marker immediately before fresh GPS resolves
    expect(getByTestId("user-location-marker")).toBeTruthy();

    await act(async () => {
      resolveFresh({ coords: { latitude: 9.03, longitude: 38.74 } });
    });
    await flushAsync();
    await settleDebounce();

    expect(fetchNearbyTerminals).toHaveBeenLastCalledWith(
      9.03,
      38.74,
      2000,
      expect.anything(),
    );

    await unmount();
  });

  it("Feature 2: opens search, filters terminals, uses current location, searches places, swaps, validates, and preserves markers", async () => {
    const {
      getByText,
      getByTestId,
      getAllByText,
      queryByTestId,
      unmount,
    } = await render(<App />);
    await flushAsync();
    await settleDebounce();

    // Open route search from floating search bar
    await fireEvent.press(getByTestId("floating-search-bar"));
    await flushAsync();

    expect(getByTestId("route-search-sheet")).toBeTruthy();
    expect(fetchAllTerminals).toHaveBeenCalledTimes(1);

    // Select current GPS location as origin
    await fireEvent.press(getByTestId("use-current-location-button"));
    await flushAsync();
    expect(getByTestId("origin-input").props.value).toBe("Current location");

    // Focus destination and type case-insensitive terminal filter
    await fireEvent(getByTestId("destination-input"), "focus");
    await fireEvent.changeText(getByTestId("destination-input"), "gar");
    await flushAsync();

    expect(getByText("Garment")).toBeTruthy();

    // Typing >= 3 chars also triggers debounced Nominatim place search
    await act(async () => {
      jest.advanceTimersByTime(700);
    });
    await flushAsync();
    expect(searchPlaces).toHaveBeenCalledWith("gar", expect.anything());
    expect(getByText("Meskel Square")).toBeTruthy();

    // Select Garment terminal as destination
    await fireEvent.press(getByTestId("search-terminal-term-3"));
    await flushAsync();
    expect(getByTestId("destination-input").props.value).toBe("Garment");

    // Swap origin and destination
    await fireEvent.press(getByTestId("swap-locations-button"));
    await flushAsync();
    expect(getByTestId("origin-input").props.value).toBe("Garment");
    expect(getByTestId("destination-input").props.value).toBe(
      "Current location",
    );

    // Clear destination and verify validation blocks missing destination
    await fireEvent.press(getByTestId("clear-destination-button"));
    await flushAsync();
    await fireEvent.press(getByTestId("find-routes-button"));
    await flushAsync();
    expect(getByTestId("route-validation-error")).toBeTruthy();

    // Select identical terminal as destination -> blocked by validation
    await fireEvent(getByTestId("destination-input"), "focus");
    await fireEvent.changeText(getByTestId("destination-input"), "Garment");
    await flushAsync();
    await fireEvent.press(getByTestId("search-terminal-term-3"));
    await flushAsync();
    await fireEvent.press(getByTestId("find-routes-button"));
    await flushAsync();
    expect(
      getByText("Origin and destination cannot be the same location."),
    ).toBeTruthy();

    // Choose Bole as destination and confirm Find Routes
    await fireEvent.press(getByTestId("clear-destination-button"));
    await flushAsync();
    await fireEvent.changeText(getByTestId("destination-input"), "bole");
    await flushAsync();
    await fireEvent.press(getByTestId("search-terminal-term-2"));
    await flushAsync();
    await fireEvent.press(getByTestId("find-routes-button"));
    await flushAsync();

    // Search closes, both origin & destination markers render on map, and trip card appears
    expect(queryByTestId("route-search-sheet")).toBeNull();
    expect(getByTestId("route-origin-marker")).toBeTruthy();
    expect(getByTestId("route-destination-marker")).toBeTruthy();
    expect(getByTestId("confirmed-trip-card")).toBeTruthy();
    expect(getAllByText("Garment → Bole").length).toBeGreaterThanOrEqual(1);

    // Reopening search preserves selected origin and destination
    await fireEvent.press(getByTestId("edit-trip-button"));
    await flushAsync();
    expect(getByTestId("origin-input").props.value).toBe("Garment");
    expect(getByTestId("destination-input").props.value).toBe("Bole");

    await unmount();
  });

  it("Feature 3 Task 3.2: calls planRoute on Find Routes and clearPlan when selections change or clear", async () => {
    const mockPlanRoute = jest.fn().mockResolvedValue(undefined);
    const mockClearPlan = jest.fn();

    jest.spyOn(routePlanningModule, "useRoutePlanning").mockReturnValue({
      status: "idle",
      loading: false,
      error: null,
      errorCode: null,
      activeTrip: null,
      resolvedOrigin: null,
      resolvedDestination: null,
      alternatives: [],
      selectedRouteId: null,
      planRoute: mockPlanRoute,
      selectRoute: jest.fn(),
      clearPlan: mockClearPlan,
      retryPlan: jest.fn().mockResolvedValue(undefined),
    });

    const { getByTestId, unmount } = await render(<App />);
    await flushAsync();
    await settleDebounce();

    expect(mockClearPlan).not.toHaveBeenCalled();
    expect(mockPlanRoute).not.toHaveBeenCalled();

    // Open route search and select origin -> clearPlan called
    await fireEvent.press(getByTestId("floating-search-bar"));
    await flushAsync();
    await fireEvent.press(getByTestId("use-current-location-button"));
    await flushAsync();
    expect(mockClearPlan).toHaveBeenCalledTimes(1);

    // Select destination -> clearPlan called
    await fireEvent(getByTestId("destination-input"), "focus");
    await fireEvent.changeText(getByTestId("destination-input"), "Garment");
    await flushAsync();
    await fireEvent.press(getByTestId("search-terminal-term-3"));
    await flushAsync();
    expect(mockClearPlan).toHaveBeenCalledTimes(2);

    // Swap origin and destination -> clearPlan called
    await fireEvent.press(getByTestId("swap-locations-button"));
    await flushAsync();
    expect(mockClearPlan).toHaveBeenCalledTimes(3);

    // Press Find Routes -> planRoute called with swapped origin/destination payload
    await fireEvent.press(getByTestId("find-routes-button"));
    await flushAsync();
    expect(mockPlanRoute).toHaveBeenCalledTimes(1);
    expect(mockPlanRoute).toHaveBeenCalledWith({
      origin: {
        type: "terminal",
        id: "term-3",
        name: "Garment",
        subtitle: "Taxi terminal",
        latitude: 8.98,
        longitude: 38.7578,
      },
      destination: {
        type: "current_location",
        id: "current-location",
        name: "Current location",
        subtitle: "Your GPS position",
        latitude: 9.03,
        longitude: 38.74,
      },
    });

    // Clear confirmed trip from floating search bar -> clearPlan called again
    await fireEvent.press(getByTestId("clear-trip-button"));
    await flushAsync();
    expect(mockClearPlan).toHaveBeenCalledTimes(4);

    await unmount();
  });

  it("Feature 3 Task 4: renders route results, switches alternatives updating map markers, and clears visualization", async () => {
    (fetchRouteAlternatives as jest.Mock).mockResolvedValue([
      {
        route_id: "route-direct",
        total_travel_time_minutes: 25,
        total_estimated_wait_minutes: 0,
        total_time_minutes: 25,
        hop_count: 1,
        segments: [
          {
            from_terminal_id: "term-1",
            to_terminal_id: "term-3",
            travel_time_minutes: 25,
          },
        ],
      },
      {
        route_id: "route-via-bole",
        total_travel_time_minutes: 19,
        total_estimated_wait_minutes: 3,
        total_time_minutes: 22,
        hop_count: 2,
        segments: [
          {
            from_terminal_id: "term-1",
            to_terminal_id: "term-2",
            travel_time_minutes: 9,
            estimated_wait_minutes: 3,
            queue_confidence: 0.85,
          },
          {
            from_terminal_id: "term-2",
            to_terminal_id: "term-3",
            travel_time_minutes: 10,
          },
        ],
      },
    ]);

    const { getByTestId, getByText, queryByTestId, unmount } = await render(
      <App />,
    );
    await flushAsync();
    await settleDebounce();

    await fireEvent.press(getByTestId("floating-search-bar"));
    await flushAsync();

    // Select Megenagna (term-1) as origin
    await fireEvent.press(getByTestId("search-terminal-term-1"));
    await flushAsync();

    // Select Garment (term-3) as destination
    await fireEvent(getByTestId("destination-input"), "focus");
    await fireEvent.changeText(getByTestId("destination-input"), "gar");
    await flushAsync();
    await fireEvent.press(getByTestId("search-terminal-term-3"));
    await flushAsync();

    await fireEvent.press(getByTestId("find-routes-button"));
    await flushAsync();

    expect(getByTestId("route-results-list")).toBeTruthy();
    expect(getByText("~25 min")).toBeTruthy();
    expect(getByText("~22 min")).toBeTruthy();
    expect(getByTestId("route-map-legend")).toBeTruthy();
    expect(queryByTestId("route-transfer-marker-term-2")).toBeNull();

    // Select multi-hop option -> map adds Bole transfer marker
    await fireEvent.press(getByTestId("route-option-route-via-bole"));
    await flushAsync();

    expect(getByTestId("route-transfer-marker-term-2")).toBeTruthy();
    expect(getByText("Queue confidence 85%")).toBeTruthy();

    // Clear trip -> removes route results, transfer marker, and legend
    await fireEvent.press(getByTestId("trip-clear-button"));
    await flushAsync();

    expect(queryByTestId("confirmed-trip-card")).toBeNull();
    expect(queryByTestId("route-results-list")).toBeNull();
    expect(queryByTestId("route-transfer-marker-term-2")).toBeNull();
    expect(queryByTestId("route-map-legend")).toBeNull();
    expect(getByText("Nearby terminals")).toBeTruthy();

    await unmount();
  });
});


describe("getTopmostSheet (Android hardware back order)", () => {
  const none = {
    walkthroughOpen: false,
    queueReportOpen: false,
    authOpen: false,
    searchOpen: false,
    terminalSelected: false,
  };

  it("returns null when nothing is open (OS default applies)", () => {
    expect(getTopmostSheet(none)).toBeNull();
  });

  it("closes the walkthrough before everything else", () => {
    expect(
      getTopmostSheet({
        walkthroughOpen: true,
        queueReportOpen: true,
        authOpen: true,
        searchOpen: true,
        terminalSelected: true,
      }),
    ).toBe("walkthrough");
  });

  it("closes the queue report sheet first", () => {
    expect(
      getTopmostSheet({
        walkthroughOpen: false,
        queueReportOpen: true,
        authOpen: true,
        searchOpen: true,
        terminalSelected: true,
      }),
    ).toBe("queueReport");
  });

  it("closes auth before search and terminal", () => {
    expect(
      getTopmostSheet({ ...none, authOpen: true, searchOpen: true, terminalSelected: true }),
    ).toBe("auth");
  });

  it("closes search before terminal detail", () => {
    expect(
      getTopmostSheet({ ...none, searchOpen: true, terminalSelected: true }),
    ).toBe("search");
  });

  it("closes terminal detail last", () => {
    expect(getTopmostSheet({ ...none, terminalSelected: true })).toBe(
      "terminal",
    );
  });
});
