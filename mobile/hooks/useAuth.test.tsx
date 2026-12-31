import React from "react";
import { act, render, waitFor } from "@testing-library/react-native";
import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { AuthProvider, AuthContextValue, useAuth } from "./useAuth";
import {
  AuthSessionExpiredError,
  AuthUser,
} from "../services/authService";

jest.mock("../services/authService", () => {
  const actual = jest.requireActual(
    "../services/authService",
  ) as typeof import("../services/authService");
  return {
    ...actual,
    login: jest.fn(),
    register: jest.fn(),
    getMe: jest.fn(),
    updateAvatar: jest.fn(),
  };
});

jest.mock("../services/tokenStorage", () => ({
  getAuthToken: jest.fn(),
  saveAuthToken: jest.fn(),
  clearAuthToken: jest.fn(),
}));

import {
  getMe,
  login as loginRequest,
  register as registerRequest,
  updateAvatar as updateAvatarRequest,
} from "../services/authService";
import {
  clearAuthToken,
  getAuthToken,
  saveAuthToken,
} from "../services/tokenStorage";

const mockedGetMe = getMe as jest.MockedFunction<typeof getMe>;
const mockedLogin = loginRequest as jest.MockedFunction<typeof loginRequest>;
const mockedRegister = registerRequest as jest.MockedFunction<typeof registerRequest>;
const mockedUpdateAvatar = updateAvatarRequest as jest.MockedFunction<typeof updateAvatarRequest>;
const mockedGetAuthToken = getAuthToken as jest.MockedFunction<typeof getAuthToken>;
const mockedSaveAuthToken = saveAuthToken as jest.MockedFunction<typeof saveAuthToken>;
const mockedClearAuthToken = clearAuthToken as jest.MockedFunction<typeof clearAuthToken>;

const profile: AuthUser = {
  id: "user-1",
  email: "dawit@example.com",
  role: "user",
  reputation_score: 0.85,
  report_count: 12,
  accuracy_rate: 0.92,
  avatar: "default",
};

let captured: AuthContextValue | null = null;

function Capture() {
  captured = useAuth();
  return null;
}

async function renderProvider() {
  captured = null;
  const result = await render(
    <AuthProvider>
      <Capture />
    </AuthProvider>,
  );
  return result;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockedGetAuthToken.mockResolvedValue(null);
  mockedSaveAuthToken.mockResolvedValue(undefined);
  mockedClearAuthToken.mockResolvedValue(undefined);
  mockedGetMe.mockResolvedValue(profile);
  mockedLogin.mockResolvedValue("jwt-token");
  mockedUpdateAvatar.mockImplementation(async (_token, avatarId) => avatarId);
  mockedRegister.mockResolvedValue("user-1");
});

describe("useAuth session restore", () => {
  it("restores the session when a stored token is accepted by /auth/me", async () => {
    mockedGetAuthToken.mockResolvedValue("stored-token");

    const { unmount } = await renderProvider();

    await waitFor(() => {
      expect(captured?.status).toBe("authenticated");
    });
    expect(captured?.user).toEqual(profile);
    expect(captured?.token).toBe("stored-token");
    expect(mockedGetMe).toHaveBeenCalledWith("stored-token");

    await unmount();
  });

  it("stays logged out when no token is stored", async () => {
    const { unmount } = await renderProvider();

    await waitFor(() => {
      expect(captured?.status).toBe("unauthenticated");
    });
    expect(captured?.user).toBeNull();
    expect(mockedGetMe).not.toHaveBeenCalled();

    await unmount();
  });

  it("clears the token and flags session expiry when /auth/me returns 401", async () => {
    mockedGetAuthToken.mockResolvedValue("stale-token");
    mockedGetMe.mockRejectedValue(new AuthSessionExpiredError());

    const { unmount } = await renderProvider();

    await waitFor(() => {
      expect(captured?.status).toBe("unauthenticated");
    });
    expect(captured?.user).toBeNull();
    expect(captured?.token).toBeNull();
    expect(captured?.sessionExpired).toBe(true);
    expect(mockedClearAuthToken).toHaveBeenCalledTimes(1);

    await unmount();
  });

  it("keeps the stored token for a later retry when restore fails on network", async () => {
    mockedGetAuthToken.mockResolvedValue("stored-token");
    mockedGetMe.mockRejectedValue(new Error("Network request failed"));

    const { unmount } = await renderProvider();

    await waitFor(() => {
      expect(captured?.status).toBe("unauthenticated");
    });
    expect(captured?.sessionExpired).toBe(false);
    expect(mockedClearAuthToken).not.toHaveBeenCalled();

    await unmount();
  });
});

describe("useAuth login, register, logout", () => {
  it("login saves the token and sets the authenticated user", async () => {
    const { unmount } = await renderProvider();
    await waitFor(() => {
      expect(captured?.status).toBe("unauthenticated");
    });

    await act(async () => {
      await captured?.login("dawit@example.com", "secret");
    });

    expect(mockedLogin).toHaveBeenCalledWith("dawit@example.com", "secret");
    expect(mockedGetMe).toHaveBeenCalledWith("jwt-token");
    expect(mockedSaveAuthToken).toHaveBeenCalledWith("jwt-token");
    expect(captured?.status).toBe("authenticated");
    expect(captured?.user).toEqual(profile);
    expect(captured?.token).toBe("jwt-token");

    await unmount();
  });

  it("register creates the account then logs in automatically", async () => {
    const { unmount } = await renderProvider();
    await waitFor(() => {
      expect(captured?.status).toBe("unauthenticated");
    });

    await act(async () => {
      await captured?.register("new@example.com", "secret");
    });

    expect(mockedRegister).toHaveBeenCalledWith("new@example.com", "secret");
    expect(mockedLogin).toHaveBeenCalledWith("new@example.com", "secret");
    expect(captured?.status).toBe("authenticated");

    await unmount();
  });

  it("logout clears the token and auth state", async () => {
    mockedGetAuthToken.mockResolvedValue("stored-token");
    const { unmount } = await renderProvider();
    await waitFor(() => {
      expect(captured?.status).toBe("authenticated");
    });

    await act(async () => {
      await captured?.logout();
    });

    expect(mockedClearAuthToken).toHaveBeenCalledTimes(1);
    expect(captured?.status).toBe("unauthenticated");
    expect(captured?.user).toBeNull();
    expect(captured?.token).toBeNull();

    await unmount();
  });

  it("logout fails and keeps the session when token deletion fails", async () => {
    mockedGetAuthToken.mockResolvedValue("stored-token");
    const { unmount } = await renderProvider();
    await waitFor(() => {
      expect(captured?.status).toBe("authenticated");
    });

    mockedClearAuthToken.mockRejectedValue(
      new Error("SecureStore delete failed"),
    );

    let logoutError: unknown;
    await act(async () => {
      try {
        await captured?.logout();
      } catch (error) {
        logoutError = error;
      }
    });

    expect(logoutError).toBeInstanceOf(Error);
    expect(mockedClearAuthToken).toHaveBeenCalledTimes(1);
    // The session stays active: reporting success here would let the
    // still-stored token silently restore on the next app launch.
    expect(captured?.status).toBe("authenticated");
    expect(captured?.user).toEqual(profile);
    expect(captured?.token).toBe("stored-token");
    expect(captured?.sessionExpired).toBe(false);

    await unmount();
  });

  it("handleUnauthorized clears the session and flags expiry for re-login", async () => {
    mockedGetAuthToken.mockResolvedValue("stored-token");
    const { unmount } = await renderProvider();
    await waitFor(() => {
      expect(captured?.status).toBe("authenticated");
    });

    await act(async () => {
      await captured?.handleUnauthorized();
    });

    expect(mockedClearAuthToken).toHaveBeenCalledTimes(1);
    expect(captured?.status).toBe("unauthenticated");
    expect(captured?.sessionExpired).toBe(true);

    await unmount();
  });

  it("dismissSessionExpired clears the expiry flag", async () => {
    mockedGetAuthToken.mockResolvedValue("stale-token");
    mockedGetMe.mockRejectedValue(new AuthSessionExpiredError());
    const { unmount } = await renderProvider();
    await waitFor(() => {
      expect(captured?.sessionExpired).toBe(true);
    });

    await act(async () => {
      captured?.dismissSessionExpired();
    });

    expect(captured?.sessionExpired).toBe(false);

    await unmount();
  });
});

describe("useAuth updateAvatar", () => {
  it("updates user.avatar in state and keeps the trust fields", async () => {
    mockedGetAuthToken.mockResolvedValue("stored-token");
    const { unmount } = await renderProvider();
    await waitFor(() => {
      expect(captured?.status).toBe("authenticated");
    });
    expect(captured?.user?.reputation_score).toBe(0.85);
    expect(captured?.user?.report_count).toBe(12);
    expect(captured?.user?.accuracy_rate).toBe(0.92);

    await act(async () => {
      await captured?.updateAvatar("redat");
    });

    expect(mockedUpdateAvatar).toHaveBeenCalledWith("stored-token", "redat");
    expect(captured?.user).toEqual({ ...profile, avatar: "redat" });
    expect(captured?.status).toBe("authenticated");

    await unmount();
  });

  it("keeps the previous avatar when the server rejects the change", async () => {
    mockedGetAuthToken.mockResolvedValue("stored-token");
    const { unmount } = await renderProvider();
    await waitFor(() => {
      expect(captured?.status).toBe("authenticated");
    });

    mockedUpdateAvatar.mockRejectedValue(
      new Error("Please choose one of the available avatars."),
    );
    let caught: unknown;
    await act(async () => {
      try {
        await captured?.updateAvatar("hacker");
      } catch (error) {
        caught = error;
      }
    });

    expect(caught).toBeInstanceOf(Error);
    expect(captured?.user).toEqual(profile);
    expect(captured?.status).toBe("authenticated");

    await unmount();
  });

  it("clears the session and flags expiry on a 401, then rethrows", async () => {
    mockedGetAuthToken.mockResolvedValue("stored-token");
    const { unmount } = await renderProvider();
    await waitFor(() => {
      expect(captured?.status).toBe("authenticated");
    });

    mockedUpdateAvatar.mockRejectedValue(new AuthSessionExpiredError());
    let caught: unknown;
    await act(async () => {
      try {
        await captured?.updateAvatar("redat");
      } catch (error) {
        caught = error;
      }
    });

    expect(caught).toBeInstanceOf(AuthSessionExpiredError);
    expect(mockedClearAuthToken).toHaveBeenCalledTimes(1);
    expect(captured?.status).toBe("unauthenticated");
    expect(captured?.user).toBeNull();
    expect(captured?.sessionExpired).toBe(true);

    await unmount();
  });

  it("rejects without calling the server when logged out", async () => {
    const { unmount } = await renderProvider();
    await waitFor(() => {
      expect(captured?.status).toBe("unauthenticated");
    });

    await act(async () => {
      await expect(captured?.updateAvatar("redat")).rejects.toThrow(
        "Log in to change your avatar.",
      );
    });
    expect(mockedUpdateAvatar).not.toHaveBeenCalled();

    await unmount();
  });
});
