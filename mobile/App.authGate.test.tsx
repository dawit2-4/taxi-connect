import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import App from "./App";
import { getMe, login } from "./services/authService";
import { getAuthToken } from "./services/tokenStorage";

jest.mock("./services/authService", () => {
  const actual = jest.requireActual(
    "./services/authService",
  ) as typeof import("./services/authService");
  return {
    ...actual,
    login: jest.fn(),
    register: jest.fn(),
    getMe: jest.fn(),
  };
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
    fetchNearbyTerminals: jest.fn().mockResolvedValue([]),
    fetchAllTerminals: jest.fn().mockResolvedValue([]),
    fetchRouteAlternatives: jest.fn().mockResolvedValue([]),
    searchPlaces: jest.fn().mockResolvedValue([]),
  };
});

const user = { id: "u1", email: "rider@example.com", role: "user" };

async function flushAsync() {
  for (let i = 0; i < 10; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

describe("Mandatory auth gate + first-login walkthrough", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getMe as jest.Mock).mockResolvedValue(user);
    (login as jest.Mock).mockResolvedValue("token-1");
  });

  it("restoring overlay, then mandatory gate with no skip", async () => {
    let resolveToken: (value: string | null) => void = () => undefined;
    (getAuthToken as jest.Mock).mockImplementation(
      () =>
        new Promise<string | null>((resolve) => {
          resolveToken = resolve;
        }),
    );

    const screen = await render(<App />);
    await flushAsync();
    // Dismiss the splash; session restore is still pending, so the
    // restoring overlay shows and the gate must not flash.
    fireEvent.press(screen.getByTestId("splash-animation"));
    await flushAsync();
    expect(screen.getByTestId("auth-restoring")).toBeTruthy();
    expect(screen.queryByTestId("auth-gate")).toBeNull();

    // Restore resolves logged out: mandatory gate, no close/skip.
    await act(async () => {
      resolveToken(null);
    });
    await waitFor(() => expect(screen.getByTestId("auth-gate")).toBeTruthy());
    expect(screen.queryByTestId("auth-restoring")).toBeNull();
    expect(screen.getByText("Welcome to Taxi Connect")).toBeTruthy();
    expect(screen.queryByTestId("auth-close-button")).toBeNull();

    expect(screen.getByTestId("auth-submit-button")).toBeTruthy();
    expect(screen.getByTestId("auth-mode-toggle")).toBeTruthy();

    screen.unmount();
  });

  it("logged-in restore goes straight in: no gate, no walkthrough", async () => {
    (getAuthToken as jest.Mock).mockResolvedValue("token-1");
    const screen = await render(<App />);
    await flushAsync();

    expect(screen.queryByTestId("auth-gate")).toBeNull();
    expect(screen.queryByTestId("auth-restoring")).toBeNull();
    expect(screen.queryByTestId("walkthrough-sheet")).toBeNull();
    screen.unmount();
  });
});
