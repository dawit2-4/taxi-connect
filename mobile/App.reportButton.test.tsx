import React from "react";
import { BackHandler } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import App from "./App";
import { useRoutePlanning } from "./hooks/useRoutePlanning";
import { getMe } from "./services/authService";
import { getAuthToken } from "./services/tokenStorage";

jest.mock("./services/authService", () => {
  const actual = jest.requireActual(
    "./services/authService",
  ) as typeof import("./services/authService");
  return { ...actual, login: jest.fn(), register: jest.fn(), getMe: jest.fn() };
});

jest.mock("./services/tokenStorage", () => ({
  getAuthToken: jest.fn(),
  saveAuthToken: jest.fn().mockResolvedValue(undefined),
  clearAuthToken: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("./services/terminalService", () => {
  const actual = jest.requireActual(
    "./services/terminalService",
  ) as typeof import("./services/terminalService");
  return {
    ...actual,
    fetchNearbyTerminals: jest.fn().mockResolvedValue([
      { id: "term-1", name: "Megenagna", latitude: 9.033, longitude: 38.742 },
      { id: "term-2", name: "Bole", latitude: 9.04, longitude: 38.75 },
    ]),
    fetchAllTerminals: jest.fn().mockResolvedValue([]),
    fetchRouteAlternatives: jest.fn().mockResolvedValue([]),
    searchPlaces: jest.fn().mockResolvedValue([]),
  };
});

jest.mock("./hooks/useRoutePlanning", () => ({
  useRoutePlanning: jest.fn(),
}));

const mockedUseRoutePlanning = jest.mocked(useRoutePlanning);

function routePlanning(alternatives: unknown[] = []) {
  return {
    status: "idle",
    loading: false,
    error: null,
    errorCode: null,
    activeTrip: null,
    resolvedOrigin: null,
    resolvedDestination: null,
    alternatives,
    selectedRouteId: alternatives.length > 0 ? "route-1" : null,
    planRoute: jest.fn().mockResolvedValue(undefined),
    selectRoute: jest.fn(),
    clearPlan: jest.fn(),
    retryPlan: jest.fn().mockResolvedValue(undefined),
  } as ReturnType<typeof useRoutePlanning>;
}

async function flushAsync() {
  for (let i = 0; i < 10; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

describe("Dedicated Report button + hardware back", () => {
  let hardwareBack: (() => boolean) | null = null;

  beforeEach(() => {
    jest.clearAllMocks();
    hardwareBack = null;
    jest
      .spyOn(BackHandler, "addEventListener")
      .mockImplementation((_event, listener) => {
        hardwareBack = listener as () => boolean;
        return { remove: jest.fn() };
      });
    (getAuthToken as jest.Mock).mockResolvedValue("token-1");
    (getMe as jest.Mock).mockResolvedValue({
      id: "u1",
      email: "rider@example.com",
      role: "user",
    });
    mockedUseRoutePlanning.mockReturnValue(routePlanning());
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  async function renderApp() {
    const screen = await render(<App />);
    await flushAsync();
    // Dismiss the splash so the main screen (and Report pill) is reachable.
    await fireEvent.press(screen.getByTestId("splash-animation"));
    await flushAsync();
    return screen;
  }

  it("without a corridor, Report guides to plan a trip first", async () => {
    const screen = await renderApp();

    const reportButton = screen.getByTestId("report-queue-button");
    expect(reportButton).toBeTruthy();
    expect(screen.queryByTestId("queue-report-sheet")).toBeNull();

    await fireEvent.press(reportButton);
    await flushAsync();
    // Plan-trip sheet opens with the hint; no report sheet, no invented
    // corridor.
    expect(screen.getByTestId("route-search-sheet")).toBeTruthy();
    expect(screen.getByTestId("report-guidance")).toBeTruthy();
    expect(
      screen.getByText("Plan a trip first, then report its queue."),
    ).toBeTruthy();
    expect(screen.queryByTestId("queue-report-sheet")).toBeNull();

    // Visible Back closes the sheet.
    await fireEvent.press(screen.getByLabelText("Back"));
    await flushAsync();
    expect(screen.queryByTestId("route-search-sheet")).toBeNull();

    // Hardware back closes the topmost sheet too.
    await fireEvent.press(screen.getByTestId("report-queue-button"));
    await flushAsync();
    expect(screen.getByTestId("route-search-sheet")).toBeTruthy();
    let handled = false;
    await act(async () => {
      handled = hardwareBack?.() ?? false;
    });
    expect(handled).toBe(true);
    await flushAsync();
    expect(screen.queryByTestId("route-search-sheet")).toBeNull();

    screen.unmount();
  });

  it("with a first-leg corridor, Report opens the report sheet", async () => {
    mockedUseRoutePlanning.mockReturnValue(
      routePlanning([
        {
          route_id: "route-1",
          total_travel_time_minutes: 20,
          total_estimated_wait_minutes: 0,
          total_time_minutes: 20,
          hop_count: 1,
          segments: [
            {
              from_terminal_id: "term-1",
              to_terminal_id: "term-2",
              travel_time_minutes: 20,
            },
          ],
        },
      ]),
    );
    const screen = await renderApp();

    await fireEvent.press(screen.getByTestId("report-queue-button"));
    await flushAsync();
    expect(screen.getByTestId("queue-report-sheet")).toBeTruthy();
    // Terminal names hydrate from the nearby-terminals fetch.
    await waitFor(() =>
      expect(
        screen.getAllByText("Megenagna → Bole").length,
      ).toBeGreaterThanOrEqual(1),
    );
    expect(screen.queryByTestId("report-guidance")).toBeNull();

    // Hardware back closes the report sheet (topmost), not the app.
    let handled = false;
    await act(async () => {
      handled = hardwareBack?.() ?? false;
    });
    expect(handled).toBe(true);
    await flushAsync();
    expect(screen.queryByTestId("queue-report-sheet")).toBeNull();
    // The dedicated button is still there afterwards.
    expect(screen.getByTestId("report-queue-button")).toBeTruthy();

    screen.unmount();
  });
});
