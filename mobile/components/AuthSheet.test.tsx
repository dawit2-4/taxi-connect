import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { AuthSheet } from "./AuthSheet";
import { AuthContextValue, useAuth } from "../hooks/useAuth";
import {
  AuthUser,
  EmailAlreadyRegisteredError,
  InvalidCredentialsError,
} from "../services/authService";

jest.mock("../hooks/useAuth", () => ({
  useAuth: jest.fn(),
}));

const mockedUseAuth = jest.mocked(useAuth);

const user: AuthUser = {
  id: "user-1",
  email: "dawit@example.com",
  role: "user",
};

function baseAuth(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    status: "unauthenticated",
    user: null,
    token: null,
    sessionExpired: false,
    login: jest.fn<(email: string, password: string) => Promise<void>>(),
    register: jest.fn<(email: string, password: string) => Promise<void>>(),
    logout: jest.fn<() => Promise<void>>(),
    handleUnauthorized: jest.fn<() => Promise<void>>(),
    dismissSessionExpired: jest.fn<() => void>(),
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockedUseAuth.mockReturnValue(baseAuth());
});

describe("AuthSheet", () => {
  it("returns null when not visible", async () => {
    const { queryByTestId } = await render(
      <AuthSheet visible={false} sessionExpired={false} onClose={jest.fn()} />,
    );

    expect(queryByTestId("auth-sheet")).toBeNull();
  });

  it("renders the login form by default", async () => {
    const { getByTestId, getAllByText, getByText } = await render(
      <AuthSheet visible sessionExpired={false} onClose={jest.fn()} />,
    );

    expect(getByTestId("auth-sheet")).toBeTruthy();
    // "Log in" appears twice: header title and submit button.
    expect(getAllByText("Log in")).toHaveLength(2);
    expect(getByTestId("auth-email-input")).toBeTruthy();
    expect(getByTestId("auth-password-input")).toBeTruthy();
    expect(getByTestId("auth-submit-button")).toBeTruthy();
    expect(getByText("No account yet? Create one")).toBeTruthy();
  });

  it("shows the session-expired notice when a session expired", async () => {
    const { getByTestId } = await render(
      <AuthSheet visible sessionExpired onClose={jest.fn()} />,
    );

    expect(getByTestId("auth-session-expired-notice")).toBeTruthy();
    expect(getByTestId("auth-session-expired-notice").props.children).toBe(
      "Your session expired, please log in again.",
    );
  });

  it("toggles between login and register modes", async () => {
    const { getByTestId, getAllByText, getByText } = await render(
      <AuthSheet visible sessionExpired={false} onClose={jest.fn()} />,
    );

    await fireEvent.press(getByTestId("auth-mode-toggle"));

    // "Create account" appears twice: header title and submit button.
    expect(getAllByText("Create account")).toHaveLength(2);
    expect(getByText("Already have an account? Log in")).toBeTruthy();

    await fireEvent.press(getByTestId("auth-mode-toggle"));

    expect(getAllByText("Log in")).toHaveLength(2);
  });

  it("shows client validation for a bad email and empty password", async () => {
    const auth = baseAuth();
    mockedUseAuth.mockReturnValue(auth);
    const { getByTestId, getByText } = await render(
      <AuthSheet visible sessionExpired={false} onClose={jest.fn()} />,
    );

    await fireEvent.press(getByTestId("auth-submit-button"));
    expect(getByText("Enter a valid email address.")).toBeTruthy();
    expect(auth.login).not.toHaveBeenCalled();

    await fireEvent.changeText(getByTestId("auth-email-input"), "dawit@example.com");
    await fireEvent.press(getByTestId("auth-submit-button"));
    expect(getByText("Enter your password.")).toBeTruthy();
    expect(auth.login).not.toHaveBeenCalled();
  });

  it("logs in with a trimmed email and closes on success", async () => {
    const auth = baseAuth();
    jest.mocked(auth.login).mockResolvedValue(undefined);
    mockedUseAuth.mockReturnValue(auth);
    const onClose = jest.fn();
    const { getByTestId } = await render(
      <AuthSheet visible sessionExpired={false} onClose={onClose} />,
    );

    await fireEvent.changeText(
      getByTestId("auth-email-input"),
      "  dawit@example.com  ",
    );
    await fireEvent.changeText(getByTestId("auth-password-input"), "secret");
    await act(async () => {
      fireEvent.press(getByTestId("auth-submit-button"));
    });

    await waitFor(() => {
      expect(auth.login).toHaveBeenCalledWith("dawit@example.com", "secret");
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows a friendly message when login fails with 401", async () => {
    const auth = baseAuth();
    jest.mocked(auth.login).mockRejectedValue(new InvalidCredentialsError());
    mockedUseAuth.mockReturnValue(auth);
    const onClose = jest.fn();
    const { getByTestId, getByText } = await render(
      <AuthSheet visible sessionExpired={false} onClose={onClose} />,
    );

    await fireEvent.changeText(getByTestId("auth-email-input"), "dawit@example.com");
    await fireEvent.changeText(getByTestId("auth-password-input"), "wrong");
    await act(async () => {
      fireEvent.press(getByTestId("auth-submit-button"));
    });

    await waitFor(() => {
      expect(
        getByText("Incorrect email or password. Please try again."),
      ).toBeTruthy();
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("registers then closes, and shows a friendly message on duplicate email", async () => {
    const auth = baseAuth();
    jest.mocked(auth.register).mockResolvedValue(undefined);
    mockedUseAuth.mockReturnValue(auth);
    const onClose = jest.fn();
    const { getByTestId } = await render(
      <AuthSheet visible sessionExpired={false} onClose={onClose} />,
    );

    await fireEvent.press(getByTestId("auth-mode-toggle"));
    await fireEvent.changeText(getByTestId("auth-email-input"), "new@example.com");
    await fireEvent.changeText(getByTestId("auth-password-input"), "secret");
    await act(async () => {
      fireEvent.press(getByTestId("auth-submit-button"));
    });

    await waitFor(() => {
      expect(auth.register).toHaveBeenCalledWith("new@example.com", "secret");
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Duplicate email on a second attempt shows the friendly message.
    jest.mocked(auth.register).mockRejectedValueOnce(
      new EmailAlreadyRegisteredError(),
    );
    const onCloseSecond = jest.fn();
    const second = await render(
      <AuthSheet visible sessionExpired={false} onClose={onCloseSecond} />,
    );
    await fireEvent.press(second.getByTestId("auth-mode-toggle"));
    await fireEvent.changeText(
      second.getByTestId("auth-email-input"),
      "new@example.com",
    );
    await fireEvent.changeText(
      second.getByTestId("auth-password-input"),
      "secret",
    );
    await act(async () => {
      fireEvent.press(second.getByTestId("auth-submit-button"));
    });
    await waitFor(() => {
      expect(
        second.getByText(
          "An account with this email already exists. Try logging in instead.",
        ),
      ).toBeTruthy();
    });
    expect(onCloseSecond).not.toHaveBeenCalled();
  });

  it("shows the account view and logs out when signed in", async () => {
    const auth = baseAuth({ status: "authenticated", user, token: "jwt-token" });
    jest.mocked(auth.logout).mockResolvedValue(undefined);
    mockedUseAuth.mockReturnValue(auth);
    const onClose = jest.fn();
    const { getByTestId, getByText } = await render(
      <AuthSheet visible sessionExpired={false} onClose={onClose} />,
    );

    expect(getByText("Your account")).toBeTruthy();
    expect(getByText("dawit@example.com")).toBeTruthy();
    expect(getByText("Role: user")).toBeTruthy();

    await act(async () => {
      fireEvent.press(getByTestId("auth-logout-button"));
    });

    await waitFor(() => {
      expect(auth.logout).toHaveBeenCalledTimes(1);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows an error and stays on the account view when logout fails", async () => {
    const auth = baseAuth({ status: "authenticated", user, token: "jwt-token" });
    jest.mocked(auth.logout).mockRejectedValue(new Error("SecureStore delete failed"));
    mockedUseAuth.mockReturnValue(auth);
    const onClose = jest.fn();
    const { getByTestId, getByText } = await render(
      <AuthSheet visible sessionExpired={false} onClose={onClose} />,
    );

    await act(async () => {
      fireEvent.press(getByTestId("auth-logout-button"));
    });

    await waitFor(() => {
      expect(
        getByText("Could not log out. Please try again."),
      ).toBeTruthy();
    });
    expect(auth.logout).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(getByText("dawit@example.com")).toBeTruthy();
  });

  it("closes from the close button", async () => {
    const onClose = jest.fn();
    const { getByTestId } = await render(
      <AuthSheet visible sessionExpired={false} onClose={onClose} />,
    );

    await fireEvent.press(getByTestId("auth-close-button"));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
