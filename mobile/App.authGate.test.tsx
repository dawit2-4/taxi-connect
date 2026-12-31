import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import App from "./App";
import { getMe, login } from "./services/authService";
import { getAuthToken } from "./services/tokenStorage";
import {
  hasSeenWalkthrough,
  markWalkthroughSeen,
} from "./services/walkthroughStorage";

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

jest.mock("./services/walkthroughStorage", () => ({
  hasSeenWalkthrough: jest.fn().mockResolvedValue(true),
  markWalkthroughSeen: jest.fn().mockResolvedValue(undefined),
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

const user = {
  id: "u1",
  email: "rider@example.com",
  role: "user",
  reputation_score: 0.5,
  report_count: 3,
  accuracy_rate: 0.75,
  avatar: "default",
};

async function flushAsync() {
  for (let i = 0; i < 10; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

describe("Mandatory auth gate + first-login onboarding tour", () => {
  beforeEach(() => {
    // Fake timers: stray list/debounce timers otherwise corrupt act()
    // and swallow input state updates (same pattern as App.test.tsx).
    jest.useFakeTimers();
    jest.clearAllMocks();
    (getMe as jest.Mock).mockResolvedValue(user);
    (login as jest.Mock).mockResolvedValue("token-1");
    (hasSeenWalkthrough as jest.Mock).mockResolvedValue(true);
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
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
    await fireEvent.press(screen.getByTestId("splash-animation"));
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

  it("logged-in restore goes straight in: no gate, no tour", async () => {
    (getAuthToken as jest.Mock).mockResolvedValue("token-1");
    const screen = await render(<App />);
    await flushAsync();

    expect(screen.queryByTestId("auth-gate")).toBeNull();
    expect(screen.queryByTestId("auth-restoring")).toBeNull();
    expect(screen.queryByTestId("onboarding-tour")).toBeNull();
    screen.unmount();
  });

  async function logInThroughGate(screen: Awaited<ReturnType<typeof render>>) {
    await flushAsync();
    const splash = screen.queryByTestId("splash-animation");
    if (splash) await fireEvent.press(splash);
    await flushAsync();
    expect(screen.getByTestId("auth-gate")).toBeTruthy();
    await fireEvent.changeText(
      screen.getByTestId("auth-email-input"),
      "rider@example.com",
    );
    await fireEvent.changeText(screen.getByTestId("auth-password-input"), "secret");
    await act(async () => {
      fireEvent.press(screen.getByTestId("auth-submit-button"));
    });
    await flushAsync();
  }

  it("first login (tour unseen) auto-shows the tour; Skip marks it seen", async () => {
    (getAuthToken as jest.Mock).mockResolvedValue(null);
    (hasSeenWalkthrough as jest.Mock).mockResolvedValue(false);
    const screen = await render(<App />);
    await logInThroughGate(screen);

    expect(screen.getByTestId("onboarding-tour")).toBeTruthy();
    expect(screen.getByText("Tap here to plan your trip")).toBeTruthy();
    expect(screen.getByTestId("tour-highlight")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("tour-skip-button"));
    await flushAsync();
    expect(screen.queryByTestId("onboarding-tour")).toBeNull();
    expect(markWalkthroughSeen).toHaveBeenCalled();
    screen.unmount();
  });

  it("login with the tour already seen does not auto-show it", async () => {
    (getAuthToken as jest.Mock).mockResolvedValue(null);
    (hasSeenWalkthrough as jest.Mock).mockResolvedValue(true);
    const screen = await render(<App />);
    await logInThroughGate(screen);

    expect(screen.queryByTestId("auth-gate")).toBeNull();
    expect(screen.queryByTestId("onboarding-tour")).toBeNull();
    screen.unmount();
  });

  it("replays the tour from the profile, closing the account view", async () => {
    (getAuthToken as jest.Mock).mockResolvedValue("token-1");
    const screen = await render(<App />);
    await flushAsync();
    const splash = screen.queryByTestId("splash-animation");
    if (splash) await fireEvent.press(splash);
    await flushAsync();

    await fireEvent.press(screen.getByTestId("auth-button"));
    await flushAsync();
    expect(screen.getByText("How to use Taxi Connect")).toBeTruthy();
    // Trust score is in the profile the tour points at.
    expect(screen.getByTestId("auth-trust-score")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("auth-walkthrough-button"));
    await flushAsync();
    expect(screen.queryByTestId("auth-sheet")).toBeNull();
    expect(screen.getByTestId("onboarding-tour")).toBeTruthy();
    expect(screen.getByText("Tap here to plan your trip")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("tour-next-button"));
    expect(screen.getByText("Tap here to report the queue")).toBeTruthy();
    screen.unmount();
  });
});
