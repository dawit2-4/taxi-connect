import {
  AuthNetworkError,
  AuthSessionExpiredError,
  EmailAlreadyRegisteredError,
  InvalidAuthResponseError,
  InvalidAvatarError,
  InvalidCredentialsError,
  buildAuthorizationHeader,
  getMe,
  getStoredAuthHeaders,
  login,
  register,
  updateAvatar,
  validateAuthInput,
} from "./authService";
import { jest, describe, it, expect, beforeEach, afterEach } from "@jest/globals";
import * as SecureStore from "expo-secure-store";

const originalFetch = globalThis.fetch;
let mockFetch: jest.MockedFunction<typeof fetch>;

beforeEach(() => {
  mockFetch = jest.fn() as jest.MockedFunction<typeof fetch>;
  globalThis.fetch = mockFetch;
  (SecureStore.getItemAsync as jest.MockedFunction<typeof SecureStore.getItemAsync>).mockReset().mockResolvedValue(null);
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function createMockResponse(
  data: unknown,
  options: { ok: boolean; status?: number } = { ok: true },
): Response {
  const text = JSON.stringify(data);
  return {
    ok: options.ok,
    status: options.status ?? 200,
    statusText: options.ok ? "OK" : "Error",
    headers: new Headers({ "content-type": "application/json" }),
    redirected: false,
    type: "default",
    url: "",
    clone: jest.fn(),
    body: null,
    bodyUsed: false,
    arrayBuffer: jest.fn(),
    blob: jest.fn(),
    formData: jest.fn(),
    text: jest.fn<() => Promise<string>>().mockResolvedValue(text),
    json: jest.fn<() => Promise<unknown>>().mockResolvedValue(data),
  } as unknown as Response;
}

describe("validateAuthInput", () => {
  it("accepts a valid email and non-empty password", () => {
    expect(validateAuthInput("dawit@example.com", "secret")).toBeNull();
    expect(validateAuthInput("  dawit@example.com  ", "secret")).toBeNull();
  });

  it("rejects missing or malformed emails", () => {
    expect(validateAuthInput("", "secret")).toBe("Enter a valid email address.");
    expect(validateAuthInput("not-an-email", "secret")).toBe(
      "Enter a valid email address.",
    );
    expect(validateAuthInput("a@b", "secret")).toBe(
      "Enter a valid email address.",
    );
  });

  it("rejects an empty password", () => {
    expect(validateAuthInput("dawit@example.com", "")).toBe(
      "Enter your password.",
    );
  });
});

describe("register", () => {
  it("posts email and password and returns the new user id", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse({ id: "user-1" }, { ok: true, status: 201 }),
    );

    const id = await register("dawit@example.com", "secret");

    expect(id).toBe("user-1");
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("http://localhost:8080/auth/register");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      email: "dawit@example.com",
      password: "secret",
    });
  });

  it("trims the email before sending", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse({ id: "user-1" }, { ok: true, status: 201 }),
    );

    await register("  dawit@example.com  ", "secret");

    expect(JSON.parse(String(mockFetch.mock.calls[0][1]?.body))).toEqual({
      email: "dawit@example.com",
      password: "secret",
    });
  });

  it("throws EmailAlreadyRegisteredError on 409", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse("Email already registered", {
        ok: false,
        status: 409,
      }),
    );

    await expect(register("dawit@example.com", "secret")).rejects.toThrow(
      EmailAlreadyRegisteredError,
    );
  });

  it("throws InvalidAuthResponseError when the 201 body has no id", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse({}, { ok: true, status: 201 }),
    );

    await expect(register("dawit@example.com", "secret")).rejects.toThrow(
      InvalidAuthResponseError,
    );
  });

  it("throws AuthNetworkError when fetch rejects", async () => {
    mockFetch.mockRejectedValueOnce(new TypeError("Network request failed"));

    await expect(register("dawit@example.com", "secret")).rejects.toThrow(
      AuthNetworkError,
    );
  });

  it("forwards AbortSignal to fetch", async () => {
    const controller = new AbortController();
    mockFetch.mockResolvedValueOnce(
      createMockResponse({ id: "user-1" }, { ok: true, status: 201 }),
    );

    await register("dawit@example.com", "secret", controller.signal);

    expect(mockFetch.mock.calls[0][1]?.signal).toBe(controller.signal);
  });
});

describe("login", () => {
  it("posts credentials and returns the token", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse({ token: "jwt-token" }),
    );

    const token = await login("dawit@example.com", "secret");

    expect(token).toBe("jwt-token");
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("http://localhost:8080/auth/login");
    expect(init?.method).toBe("POST");
  });

  it("throws InvalidCredentialsError on 401", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse("Invalid email or password", {
        ok: false,
        status: 401,
      }),
    );

    let caught: unknown;
    try {
      await login("dawit@example.com", "wrong");
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(InvalidCredentialsError);
    expect((caught as Error).message).toBe(
      "Incorrect email or password. Please try again.",
    );
  });

  it("throws InvalidAuthResponseError when the token is missing", async () => {
    mockFetch.mockResolvedValueOnce(createMockResponse({}));

    await expect(login("dawit@example.com", "secret")).rejects.toThrow(
      InvalidAuthResponseError,
    );
  });

  it("throws AuthNetworkError when fetch rejects", async () => {
    mockFetch.mockRejectedValueOnce(new TypeError("Network request failed"));

    await expect(login("dawit@example.com", "secret")).rejects.toThrow(
      AuthNetworkError,
    );
  });
});

describe("getMe", () => {
  const profile = { id: "user-1", email: "dawit@example.com", role: "user" };

  it("sends the Bearer token and returns the profile with trust/avatar defaults", async () => {
    mockFetch.mockResolvedValueOnce(createMockResponse(profile));

    const result = await getMe("jwt-token");

    // Older servers omit the trust fields and avatar: they default to
    // 0 / "default" instead of failing the profile load.
    expect(result).toEqual({
      ...profile,
      reputation_score: 0,
      report_count: 0,
      accuracy_rate: 0,
      avatar: "default",
    });
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("http://localhost:8080/auth/me");
    expect(init?.headers).toEqual(
      expect.objectContaining({ Authorization: "Bearer jwt-token" }),
    );
  });

  it("parses reputation, report count, accuracy and avatar when present", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse({
        ...profile,
        reputation_score: 0.85,
        report_count: 12,
        accuracy_rate: 0.92,
        avatar: "redat",
      }),
    );

    await expect(getMe("jwt-token")).resolves.toEqual({
      ...profile,
      reputation_score: 0.85,
      report_count: 12,
      accuracy_rate: 0.92,
      avatar: "redat",
    });
  });

  it("defaults malformed trust/avatar fields instead of trusting them", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse({
        ...profile,
        reputation_score: "high",
        report_count: null,
        accuracy_rate: Number.NaN,
        avatar: "",
      }),
    );

    await expect(getMe("jwt-token")).resolves.toEqual({
      ...profile,
      reputation_score: 0,
      report_count: 0,
      accuracy_rate: 0,
      avatar: "default",
    });
  });

  it("throws AuthSessionExpiredError on 401", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse("User ID not found in context", {
        ok: false,
        status: 401,
      }),
    );

    await expect(getMe("stale-token")).rejects.toThrow(
      AuthSessionExpiredError,
    );
  });

  it("throws InvalidAuthResponseError when the profile is malformed", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse({ id: "user-1", email: "dawit@example.com" }),
    );

    await expect(getMe("jwt-token")).rejects.toThrow(
      InvalidAuthResponseError,
    );
  });
});

describe("auth headers", () => {
  it("buildAuthorizationHeader returns a Bearer header or nothing", () => {
    expect(buildAuthorizationHeader("jwt-token")).toEqual({
      Authorization: "Bearer jwt-token",
    });
    expect(buildAuthorizationHeader(null)).toEqual({});
    expect(buildAuthorizationHeader("")).toEqual({});
  });

  it("getStoredAuthHeaders reads the token from SecureStore", async () => {
    (SecureStore.getItemAsync as jest.MockedFunction<typeof SecureStore.getItemAsync>).mockResolvedValue("stored-token");

    await expect(getStoredAuthHeaders()).resolves.toEqual({
      Authorization: "Bearer stored-token",
    });
  });

  it("getStoredAuthHeaders returns no header when logged out", async () => {
    (SecureStore.getItemAsync as jest.MockedFunction<typeof SecureStore.getItemAsync>).mockResolvedValue(null);

    await expect(getStoredAuthHeaders()).resolves.toEqual({});
  });
});

describe("updateAvatar", () => {
  it("PATCHes the avatar id with the Bearer token and returns the stored id", async () => {
    mockFetch.mockResolvedValueOnce(createMockResponse({ avatar: "redat" }));

    const result = await updateAvatar("jwt-token", "redat");

    expect(result).toBe("redat");
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("http://localhost:8080/auth/me/avatar");
    expect(init?.method).toBe("PATCH");
    expect(init?.headers).toEqual(
      expect.objectContaining({ Authorization: "Bearer jwt-token" }),
    );
    expect(JSON.parse(String(init?.body))).toEqual({ avatar: "redat" });
  });

  it("throws InvalidAvatarError on 400 without surfacing the server body", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse("raw server detail", { ok: false, status: 400 }),
    );

    let caught: unknown;
    try {
      await updateAvatar("jwt-token", "hacker");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(InvalidAvatarError);
    expect((caught as Error).message).toBe(
      "Please choose one of the available avatars.",
    );
  });

  it("throws AuthSessionExpiredError on 401", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse("Authorization header required", {
        ok: false,
        status: 401,
      }),
    );

    await expect(updateAvatar("stale-token", "redat")).rejects.toThrow(
      AuthSessionExpiredError,
    );
  });

  it("throws a friendly error on other failures, never the raw body", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse("pq: connection refused at db.internal", {
        ok: false,
        status: 500,
      }),
    );

    await expect(updateAvatar("jwt-token", "redat")).rejects.toThrow(
      "Could not update your avatar (HTTP 500).",
    );
  });

  it("throws InvalidAuthResponseError when the response has no avatar", async () => {
    mockFetch.mockResolvedValueOnce(createMockResponse({}));

    await expect(updateAvatar("jwt-token", "redat")).rejects.toThrow(
      InvalidAuthResponseError,
    );
  });

  it("throws AuthNetworkError when fetch rejects", async () => {
    mockFetch.mockRejectedValueOnce(new TypeError("Network request failed"));

    await expect(updateAvatar("jwt-token", "redat")).rejects.toThrow(
      AuthNetworkError,
    );
  });
});
