import React from "react";
import { render } from "@testing-library/react-native";
import { describe, it, expect } from "@jest/globals";
import { MinibusIcon } from "./MinibusIcon";

describe("MinibusIcon", () => {
  it("renders with an accessible Minibus label", async () => {
    const { getByLabelText } = await render(<MinibusIcon />);
    expect(getByLabelText("Minibus")).toBeTruthy();
  });

  it("scales to the requested size", async () => {
    const { getByLabelText } = await render(<MinibusIcon size={56} />);
    const style = getByLabelText("Minibus").props.style;
    const flat = Object.assign({}, ...[].concat(style));
    expect(flat.width).toBe(56);
  });
});
