import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { describe, expect, it, jest } from "@jest/globals";
import { BackButton } from "./BackButton";
import { ReportQueueButton } from "./ReportQueueButton";

describe("BackButton", () => {
  it("is a 44pt round glass chevron labelled Back", async () => {
    const onPress = jest.fn();
    const { getByLabelText, getByText } = await render(
      <BackButton testID="back-button" onPress={onPress} />,
    );
    expect(getByText("‹")).toBeTruthy();
    const button = getByLabelText("Back");
    const style = Object.assign(
      {},
      ...[button.props.style].flat().filter(Boolean),
    );
    expect(style.width).toBeGreaterThanOrEqual(44);
    expect(style.height).toBeGreaterThanOrEqual(44);
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe("ReportQueueButton", () => {
  it("is a >=48pt labelled Report pill that fires onPress", async () => {
    const onPress = jest.fn();
    const { getByTestId, getByText } = await render(
      <ReportQueueButton bottom={280} onPress={onPress} />,
    );
    expect(getByText("Report queue")).toBeTruthy();
    const button = getByTestId("report-queue-button");
    expect(button.props.accessibilityLabel).toBe("Report queue");
    const style = Object.assign(
      {},
      ...[button.props.style].flat().filter(Boolean),
    );
    expect(style.minHeight).toBeGreaterThanOrEqual(48);
    expect(style.bottom).toBe(280);
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
