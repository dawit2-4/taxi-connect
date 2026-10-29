import React from "react";
import { render, fireEvent, waitFor } from "@testing-library/react-native";
import App from "./App";

jest.mock("./services/terminalService", () => ({
  fetchNearbyTerminals: jest.fn(),
  fetchRouteAlternatives: jest.fn(),
}));

import { fetchNearbyTerminals, fetchRouteAlternatives } from "./services/terminalService";

const mockTerminals = [
  { id: "term-1", name: "Terminal 1", latitude: 9.03, longitude: 38.74 },
  { id: "term-2", name: "Terminal 2", latitude: 9.04, longitude: 38.75 },
  { id: "term-3", name: "Terminal 3", latitude: 9.05, longitude: 38.76 },
];

describe("App handleSelectTerminal flow", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (fetchNearbyTerminals as jest.Mock).mockResolvedValue(mockTerminals);
    (fetchRouteAlternatives as jest.Mock).mockResolvedValue([]);
  });

  it("selects origin, then destination, then resets with new origin", async () => {
    const { getByText, queryByText } = render(<App />);

    // Wait for terminals to load and render chips
    await waitFor(() => {
      expect(getByText("Terminal 1")).toBeTruthy();
    });

    // First tap: Terminal 1 becomes origin
    fireEvent.press(getByText("Terminal 1"));
    await waitFor(() => {
      expect(getByText("Terminal 1 (origin)")).toBeTruthy();
    });
    expect(queryByText("Terminal 1")).toBeNull(); // original label replaced

    // Second tap: Terminal 2 becomes destination
    fireEvent.press(getByText("Terminal 2"));
    await waitFor(() => {
      expect(getByText("Terminal 2 (destination)")).toBeTruthy();
    });
    expect(queryByText("Terminal 2")).toBeNull();

    // Route panel should show both terminals
    await waitFor(() => {
      expect(getByText("Terminal 1")).toBeTruthy(); // in route panel
      expect(getByText("Terminal 2")).toBeTruthy(); // in route panel
    });

    // Third tap on Terminal 1 (already origin when both set): resets with Terminal 1 as origin
    fireEvent.press(getByText("Terminal 1 (origin)"));
    await waitFor(() => {
      expect(getByText("Terminal 1 (origin)")).toBeTruthy();
    });
    expect(queryByText("Terminal 2 (destination)")).toBeNull(); // destination cleared
  });

  it("cannot select the same terminal as both origin and destination", async () => {
    const { getByText } = render(<App />);

    await waitFor(() => {
      expect(getByText("Terminal 1")).toBeTruthy();
    });

    // Select Terminal 1 as origin
    fireEvent.press(getByText("Terminal 1"));
    await waitFor(() => {
      expect(getByText("Terminal 1 (origin)")).toBeTruthy();
    });

    // Tapping Terminal 1 again while it's origin should not set it as destination
    fireEvent.press(getByText("Terminal 1 (origin)"));
    expect(queryByText("Terminal 1 (destination)")).toBeNull();
  });

  it("fetches route alternatives when both origin and destination are selected", async () => {
    const mockRoutes = [
      {
        route_id: "route-1",
        total_travel_time_minutes: 15,
        total_estimated_wait_minutes: 5,
        total_time_minutes: 20,
        segments: [
          {
            from_terminal_id: "term-1",
            to_terminal_id: "term-2",
            travel_time_minutes: 10,
            estimated_wait_minutes: 3,
            queue_confidence: 0.85,
          },
        ],
        hop_count: 1,
      },
    ];
    (fetchRouteAlternatives as jest.Mock).mockResolvedValue(mockRoutes);

    const { getByText } = render(<App />);

    await waitFor(() => {
      expect(getByText("Terminal 1")).toBeTruthy();
    });

    fireEvent.press(getByText("Terminal 1"));
    await waitFor(() => {
      expect(getByText("Terminal 1 (origin)")).toBeTruthy();
    });

    fireEvent.press(getByText("Terminal 2"));
    await waitFor(() => {
      expect(fetchRouteAlternatives).toHaveBeenCalledWith("term-1", "term-2");
    });

    // Route alternatives should render
    await waitFor(() => {
      expect(getByText("1 route available")).toBeTruthy();
    });
  });
});
