import React from "react";
import { Platform, Text } from "react-native";
import { render } from "@testing-library/react-native";
import { describe, it, expect, afterEach } from "@jest/globals";
import { GlassBlurTarget, GlassPanel, isBlurSupported } from "./GlassPanel";
import { Colors } from "../theme";

const originalOS = Platform.OS;
const originalVersion = Platform.Version;

afterEach(() => {
  Object.defineProperty(Platform, "OS", { value: originalOS, configurable: true });
  Object.defineProperty(Platform, "Version", {
    value: originalVersion,
    configurable: true,
  });
});

function setPlatform(os: string, version: number | string) {
  Object.defineProperty(Platform, "OS", { value: os, configurable: true });
  Object.defineProperty(Platform, "Version", { value: version, configurable: true });
}

describe("GlassPanel", () => {
  it("renders children inside a blur view on supported platforms", async () => {
    setPlatform("ios", "17.0");
    const { getByText, getByTestId } = await render(
      <GlassPanel testID="panel">
        <Text>Queue details</Text>
      </GlassPanel>,
    );
    expect(getByText("Queue details")).toBeTruthy();
    expect(getByTestId("panel")).toBeTruthy();
  });

  it("falls back to an opaque panel below Android 12", async () => {
    setPlatform("android", 30);
    expect(isBlurSupported()).toBe(false);
    const { getByText, getByTestId } = await render(
      <GlassPanel testID="panel">
        <Text>Queue details</Text>
      </GlassPanel>,
    );
    expect(getByText("Queue details")).toBeTruthy();
    const style = getByTestId("panel").props.style;
    const flat = Object.assign({}, ...[].concat(style));
    expect(flat.backgroundColor).toBe(Colors.glassOpaque);
  });

  it("supports blur on Android 12 and above", async () => {
    setPlatform("android", 31);
    expect(isBlurSupported()).toBe(true);
  });

  it("GlassBlurTarget wraps children so panels can blur over them", async () => {
    const { getByText, getByTestId } = await render(
      <GlassBlurTarget>
        <Text>Map</Text>
      </GlassBlurTarget>,
    );
    expect(getByTestId("blur-target")).toBeTruthy();
    expect(getByText("Map")).toBeTruthy();
  });
});
