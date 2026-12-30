import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { WalkthroughSheet } from "./WalkthroughSheet";

describe("WalkthroughSheet", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("renders nothing when hidden", async () => {
    const { queryByTestId } = await render(
      <WalkthroughSheet visible={false} onClose={jest.fn()} />,
    );
    expect(queryByTestId("walkthrough-sheet")).toBeNull();
  });

  it("shows the four manual steps in order and finishes with Start", async () => {
    const onClose = jest.fn();
    const { getByText, getByTestId } = await render(
      <WalkthroughSheet visible onClose={onClose} />,
    );

    expect(getByText("Find nearby terminals")).toBeTruthy();
    expect(getByText("1 of 4")).toBeTruthy();
    expect(getByText("Next")).toBeTruthy();

    const titles = [
      "Plan your trip",
      "Check the live queue",
      "Report the queue",
    ];
    for (const title of titles) {
      await fireEvent.press(getByTestId("walkthrough-next-button"));
      // Step transition animation (fade/slide out + in).
      await act(async () => {
        jest.advanceTimersByTime(400);
      });
      expect(getByText(title)).toBeTruthy();
    }

    expect(getByText("4 of 4")).toBeTruthy();
    expect(getByText("Start")).toBeTruthy();
    await fireEvent.press(getByTestId("walkthrough-next-button"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Skip closes from any step", async () => {
    const onClose = jest.fn();
    const { getByTestId } = await render(
      <WalkthroughSheet visible onClose={onClose} />,
    );
    await fireEvent.press(getByTestId("walkthrough-skip-button"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
