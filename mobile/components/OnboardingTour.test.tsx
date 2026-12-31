import React, { useState } from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { describe, expect, it, jest } from "@jest/globals";
import { OnboardingTour, TourTargetRect } from "./OnboardingTour";

const targets: Record<string, TourTargetRect> = {
  search: { x: 12, y: 110, width: 350, height: 56 },
  report: { x: 210, y: 520, width: 164, height: 52 },
  account: { x: 200, y: 48, width: 178, height: 44 },
  terminals: { x: 12, y: 600, width: 350, height: 64 },
};

function Harness({
  onClose = jest.fn(),
  visible = true,
}: {
  onClose?: () => void;
  visible?: boolean;
}) {
  const [step, setStep] = useState(0);
  return (
    <OnboardingTour
      visible={visible}
      step={step}
      onStepChange={setStep}
      targets={targets}
      onClose={onClose}
    />
  );
}

describe("OnboardingTour", () => {
  it("renders nothing when hidden", async () => {
    const { queryByTestId } = await render(<Harness visible={false} />);
    expect(queryByTestId("onboarding-tour")).toBeNull();
  });

  it("walks the four highlighted steps in order and finishes", async () => {
    const onClose = jest.fn();
    const { getByText, getByTestId } = await render(
      <Harness onClose={onClose} />,
    );

    expect(getByText("Tap here to plan your trip")).toBeTruthy();
    expect(getByText("1 of 4")).toBeTruthy();
    // Highlight ring wraps the measured search target (6pt pad).
    const ring = getByTestId("tour-highlight");
    expect(ring.props.style).toEqual(
      expect.objectContaining({ left: 6, top: 104, width: 362, height: 68 }),
    );
    expect(getByTestId("tour-dot-0")).toBeTruthy();
    expect(getByTestId("tour-dot-3")).toBeTruthy();

    await fireEvent.press(getByTestId("tour-next-button"));
    expect(getByText("Tap here to report the queue")).toBeTruthy();
    expect(getByText("2 of 4")).toBeTruthy();

    await fireEvent.press(getByTestId("tour-next-button"));
    expect(getByText("Your profile and trust score are here")).toBeTruthy();

    await fireEvent.press(getByTestId("tour-next-button"));
    expect(getByText("See terminals near you")).toBeTruthy();
    expect(getByText("4 of 4")).toBeTruthy();
    expect(getByText("Finish")).toBeTruthy();

    await fireEvent.press(getByTestId("tour-next-button"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Back returns to the previous step and is disabled on the first", async () => {
    const onClose = jest.fn();
    const { getByText, getByTestId } = await render(
      <Harness onClose={onClose} />,
    );

    expect(
      getByTestId("tour-back-button").props.accessibilityState?.disabled,
    ).toBe(true);

    await fireEvent.press(getByTestId("tour-next-button"));
    expect(getByText("Tap here to report the queue")).toBeTruthy();

    await fireEvent.press(getByTestId("tour-back-button"));
    expect(getByText("Tap here to plan your trip")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("Skip closes from any step", async () => {
    const onClose = jest.fn();
    const { getByTestId } = await render(<Harness onClose={onClose} />);
    await fireEvent.press(getByTestId("tour-next-button"));
    await fireEvent.press(getByTestId("tour-skip-button"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("still shows the tooltip when a target rect is missing", async () => {
    const { getByText, queryByTestId } = await render(
      <OnboardingTour
        visible
        step={0}
        onStepChange={jest.fn()}
        targets={{}}
        onClose={jest.fn()}
      />,
    );
    expect(getByText("Tap here to plan your trip")).toBeTruthy();
    expect(queryByTestId("tour-highlight")).toBeNull();
  });
});
