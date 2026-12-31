import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { describe, it, expect, jest } from "@jest/globals";
import { FloatingSearchBar } from "./FloatingSearchBar";

async function renderBar(overrides: Partial<React.ComponentProps<typeof FloatingSearchBar>> = {}) {
  const props = {
    terminalCount: 3,
    hasLocation: true,
    origin: null,
    destination: null,
    authLabel: "Log in",
    onPress: jest.fn(),
    onClearTrip: jest.fn(),
    onAuthPress: jest.fn(),
    ...overrides,
  };
  return { props, ...(await render(<FloatingSearchBar {...props} />)) };
}

describe("FloatingSearchBar", () => {
  it("shows the search prompt, brand, nearby count and Log in pill", async () => {
    const { getByText, getByLabelText } = await renderBar();
    expect(getByText("Where are you going?")).toBeTruthy();
    expect(getByText("TAXI CONNECT")).toBeTruthy();
    expect(getByText("3 nearby")).toBeTruthy();
    expect(getByText("Log in")).toBeTruthy();
    expect(getByLabelText("Minibus")).toBeTruthy();
  });

  it("opens route search and account from their targets", async () => {
    const { props, getByTestId } = await renderBar();
    await fireEvent.press(getByTestId("floating-search-bar"));
    expect(props.onPress).toHaveBeenCalledTimes(1);
    await fireEvent.press(getByTestId("auth-button"));
    expect(props.onAuthPress).toHaveBeenCalledTimes(1);
  });

  it("shows the avatar disc in the account pill when signed in", async () => {
    const { getByTestId, queryByTestId } = await renderBar({
      authLabel: "rider@example.com",
      avatarId: "wave",
    });
    expect(getByTestId("auth-pill-avatar").props.accessibilityLabel).toBe(
      "Wave avatar",
    );
    const loggedOut = await renderBar();
    expect(loggedOut.queryByTestId("auth-pill-avatar")).toBeNull();
    expect(queryByTestId("auth-pill-avatar")).toBeTruthy();
  });

  it("truncates a long email in the pill but keeps it whole for accessibility", async () => {
    const longEmail = "a.very.long.email.address.for.testing@example-domain.com";
    const { getByText, getByLabelText } = await renderBar({
      authLabel: longEmail,
    });
    const emailText = getByText(longEmail);
    expect(emailText.props.numberOfLines).toBe(1);
    expect(emailText.props.ellipsizeMode).toBe("tail");
    expect(emailText.props.style.flexShrink).toBe(1);
    expect(getByLabelText(`Account, ${longEmail}`)).toBeTruthy();
  });

  it("shows the trip summary and Clear when a trip is selected", async () => {
    const { props, getByText, getByTestId, queryByText } = await renderBar({
      origin: { id: "a", name: "Megenagna", type: "terminal", latitude: 9.02, longitude: 38.8 },
      destination: { id: "b", name: "Mexico", type: "terminal", latitude: 9.01, longitude: 38.74 },
      authLabel: "rider@example.com",
    });
    expect(getByText("Megenagna → Mexico")).toBeTruthy();
    expect(getByText("rider@example.com")).toBeTruthy();
    expect(queryByText("Where are you going?")).toBeNull();
    await fireEvent.press(getByTestId("clear-trip-button"));
    expect(props.onClearTrip).toHaveBeenCalledTimes(1);
  });
});
