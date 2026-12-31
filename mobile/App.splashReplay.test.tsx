import React from "react";
import { AppState, AppStateStatus } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import App, { SPLASH_REPLAY_AFTER_MS } from "./App";

jest.mock("./services/tokenStorage", () => ({
  getAuthToken: jest.fn(() => Promise.resolve(null)),
  saveAuthToken: jest.fn(),
  clearAuthToken: jest.fn(),
}));

describe("opening animation on reopen", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("replays after a real absence, not after a quick switch", async () => {
    const listeners: ((state: AppStateStatus) => void)[] = [];
    jest.spyOn(AppState, "addEventListener").mockImplementation((_, listener) => {
      listeners.push(listener as (state: AppStateStatus) => void);
      return { remove: jest.fn() } as never;
    });
    let now = 1_000_000;
    jest.spyOn(Date, "now").mockImplementation(() => now);
    const emit = async (state: AppStateStatus) => {
      await act(async () => {
        listeners.forEach((listener) => listener(state));
      });
    };

    const screen = await render(<App />);
    await fireEvent.press(screen.getByTestId("splash-animation"));
    expect(screen.queryByTestId("splash-animation")).toBeNull();

    await emit("background");
    now += SPLASH_REPLAY_AFTER_MS - 1;
    await emit("active");
    expect(screen.queryByTestId("splash-animation")).toBeNull();

    await emit("background");
    now += SPLASH_REPLAY_AFTER_MS;
    await emit("active");
    expect(screen.getByTestId("splash-animation")).toBeTruthy();

    await screen.unmount();
  });
});
