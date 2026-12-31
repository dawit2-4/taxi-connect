import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { AuthSheet } from "./AuthSheet";
import { useAuth, type AuthContextValue } from "../hooks/useAuth";

jest.mock("../hooks/useAuth", () => ({
  useAuth: jest.fn(),
}));

const mockedUseAuth = jest.mocked(useAuth);

function baseAuth(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    status: "unauthenticated",
    user: null,
    token: null,
    sessionExpired: false,
    login: jest.fn().mockResolvedValue(undefined),
    register: jest.fn().mockResolvedValue(undefined),
    logout: jest.fn().mockResolvedValue(undefined),
    updateAvatar: jest.fn().mockResolvedValue(undefined),
    handleUnauthorized: jest.fn().mockResolvedValue(undefined),
    dismissSessionExpired: jest.fn(),
    ...overrides,
  };
}

describe("AuthSheet mandatory gate mode", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedUseAuth.mockReturnValue(baseAuth());
  });

  it("shows Welcome with no close/skip and logs in", async () => {
    const login = jest.fn().mockResolvedValue(undefined);
    const onClose = jest.fn();
    mockedUseAuth.mockReturnValue(baseAuth({ login }));

    const screen = await render(
      <AuthSheet gate visible sessionExpired={false} onClose={onClose} />,
    );

    expect(screen.getByTestId("auth-gate")).toBeTruthy();
    expect(screen.getByText("Welcome to Taxi Connect")).toBeTruthy();
    expect(screen.queryByTestId("auth-close-button")).toBeNull();
    // Email login is explicitly labelled on the gate, with no back button.
    expect(screen.getByText("Log in with email")).toBeTruthy();
    expect(screen.getByTestId("auth-login-with-email-button")).toBeTruthy();
    expect(screen.queryByLabelText("Back")).toBeNull();

    await fireEvent.changeText(
      screen.getByTestId("auth-email-input"),
      "rider@example.com",
    );
    await fireEvent.changeText(
      screen.getByTestId("auth-password-input"),
      "secret1",
    );
    await fireEvent.press(screen.getByTestId("auth-submit-button"));

    expect(login).toHaveBeenCalledWith("rider@example.com", "secret1");
    screen.unmount();
  });

  it("toggles to register and creates the account", async () => {
    const register = jest.fn().mockResolvedValue(undefined);
    mockedUseAuth.mockReturnValue(baseAuth({ register }));

    const screen = await render(
      <AuthSheet gate visible sessionExpired={false} onClose={jest.fn()} />,
    );

    await fireEvent.press(screen.getByTestId("auth-mode-toggle"));
    await fireEvent.changeText(
      screen.getByTestId("auth-email-input"),
      "new@example.com",
    );
    await fireEvent.changeText(
      screen.getByTestId("auth-password-input"),
      "secret1",
    );
    await fireEvent.press(screen.getByTestId("auth-submit-button"));

    expect(register).toHaveBeenCalledWith("new@example.com", "secret1");
    screen.unmount();
  });
});
