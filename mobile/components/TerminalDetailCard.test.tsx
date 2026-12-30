import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { describe, it, expect, jest } from "@jest/globals";
import { TerminalDetailCard } from "./TerminalDetailCard";
import { NearbyTerminal } from "../hooks/useNearbyTerminals";

const terminal: NearbyTerminal = {
  id: "term-meskel",
  name: "Meskel Square",
  latitude: 9.0106,
  longitude: 38.7615,
  distanceMeters: 350,
};

describe("TerminalDetailCard", () => {
  it("shows name, selected badge and distance without raw coordinates", async () => {
    const { getByText, queryByText, getByLabelText } = await render(
      <TerminalDetailCard
        terminal={terminal}
        onFocusTerminal={jest.fn()}
        onClose={jest.fn()}
      />,
    );
    expect(getByText("Selected terminal")).toBeTruthy();
    expect(getByText("Meskel Square")).toBeTruthy();
    expect(getByText("350 m away")).toBeTruthy();
    expect(getByLabelText("Minibus")).toBeTruthy();
    expect(queryByText(/9\.0106/)).toBeNull();
    expect(queryByText(/Coordinates/)).toBeNull();
  });

  it("centers on map and closes from its actions", async () => {
    const onFocusTerminal = jest.fn();
    const onClose = jest.fn();
    const { getByText, getByLabelText } = await render(
      <TerminalDetailCard
        terminal={terminal}
        onFocusTerminal={onFocusTerminal}
        onClose={onClose}
      />,
    );
    await fireEvent.press(getByText("Center on map"));
    expect(onFocusTerminal).toHaveBeenCalledWith(terminal);
    await fireEvent.press(getByLabelText("Close terminal details"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
