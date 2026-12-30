import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { SplashAnimation } from "./SplashAnimation";

describe("SplashAnimation", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("renders the wordmark, tagline and minibus art", async () => {
    const { getByText, getByLabelText, getByTestId } = await render(
      <SplashAnimation onFinish={jest.fn()} reducedMotion />,
    );
    expect(getByTestId("splash-animation")).toBeTruthy();
    expect(getByText("Taxi Connect")).toBeTruthy();
    expect(
      getByText("Addis Ababa minibus routes & live queues"),
    ).toBeTruthy();
    expect(
      getByLabelText("Minibus with the redat calling passengers"),
    ).toBeTruthy();
  });

  it("reduced motion: static frame, finishes after a short hold", async () => {
    const onFinish = jest.fn();
    await render(<SplashAnimation onFinish={onFinish} reducedMotion />);
    expect(onFinish).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it("full animation finishes on its own within the safety window", async () => {
    const onFinish = jest.fn();
    await render(
      <SplashAnimation onFinish={onFinish} reducedMotion={false} />,
    );
    await act(async () => {
      jest.advanceTimersByTime(3200);
    });
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it("tap dismisses immediately and only finishes once", async () => {
    const onFinish = jest.fn();
    const { getByTestId } = await render(
      <SplashAnimation onFinish={onFinish} reducedMotion={false} />,
    );
    await fireEvent.press(getByTestId("splash-animation"));
    expect(onFinish).toHaveBeenCalledTimes(1);
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(onFinish).toHaveBeenCalledTimes(1);
  });
});
