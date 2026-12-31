import { API_BASE_URL } from "./terminalService";
import { getAuthToken } from "./tokenStorage";

export interface AuthUser {
  id: string;
  email: string;
  role: string;
  /** Trust score fields from /auth/me; default to 0 when absent. */
  reputation_score: number;
  report_count: number;
  accuracy_rate: number;
  /** Preset avatar id from /auth/me; defaults to "default" when absent. */
  avatar: string;
}

export const DEFAULT_AVATAR = "default";

export class EmailAlreadyRegisteredError extends Error {
  constructor(
    message = "An account with this email already exists. Try logging in instead.",
  ) {
    super(message);
    this.name = "EmailAlreadyRegisteredError";
  }
}

export class InvalidCredentialsError extends Error {
  constructor(message = "Incorrect email or password. Please try again.") {
    super(message);
    this.name = "InvalidCredentialsError";
  }
}

export class AuthSessionExpiredError extends Error {
  constructor(message = "Your session expired, please log in again.") {
    super(message);
    this.name = "AuthSessionExpiredError";
  }
}

export class InvalidAuthResponseError extends Error {
  constructor(
    message = "The server returned an unexpected response. Please try again.",
  ) {
    super(message);
    this.name = "InvalidAuthResponseError";
  }
}

export class InvalidAvatarError extends Error {
  constructor(message = "Please choose one of the available avatars.") {
    super(message);
    this.name = "InvalidAvatarError";
  }
}

export class AuthNetworkError extends Error {
  constructor(
    message = "Could not reach the server. Check your connection and try again.",
  ) {
    super(message);
    this.name = "AuthNetworkError";
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** Defensive number parse: anything but a finite number becomes 0. */
function optionalNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * Client-side validation for the login/register form. The backend only
 * requires a non-empty email and password (see user/handler.go), so no
 * password minimum is invented here — only an email format check and a
 * non-empty password.
 */
export function validateAuthInput(
  email: string,
  password: string,
): string | null {
  const trimmedEmail = email.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
    return "Enter a valid email address.";
  }
  if (password.length === 0) {
    return "Enter your password.";
  }
  return null;
}

function isNetworkError(error: unknown): boolean {
  return (
    error instanceof TypeError ||
    (error instanceof Error && error.name === "AbortError")
  );
}

async function postJson(
  path: string,
  body: Record<string, string>,
  signal?: AbortSignal,
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (isNetworkError(error)) {
      throw new AuthNetworkError();
    }
    throw error;
  }
  return response;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new InvalidAuthResponseError();
  }
}

/**
 * Register a new account. Returns the new user id. The backend returns no
 * token on register, so callers must log in afterwards.
 */
export async function register(
  email: string,
  password: string,
  signal?: AbortSignal,
): Promise<string> {
  const trimmedEmail = email.trim();
  const response = await postJson(
    "/auth/register",
    { email: trimmedEmail, password },
    signal,
  );
  if (!response.ok) {
    if (response.status === 409) {
      throw new EmailAlreadyRegisteredError();
    }
    throw new Error(`Registration failed (HTTP ${response.status}).`);
  }
  const data = await readJson(response);
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    !isNonEmptyString((data as Record<string, unknown>).id)
  ) {
    throw new InvalidAuthResponseError();
  }
  return (data as Record<string, unknown>).id as string;
}

/** Log in and return the JWT. */
export async function login(
  email: string,
  password: string,
  signal?: AbortSignal,
): Promise<string> {
  const trimmedEmail = email.trim();
  const response = await postJson(
    "/auth/login",
    { email: trimmedEmail, password },
    signal,
  );
  if (!response.ok) {
    if (response.status === 401) {
      throw new InvalidCredentialsError();
    }
    throw new Error(`Login failed (HTTP ${response.status}).`);
  }
  const data = await readJson(response);
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    !isNonEmptyString((data as Record<string, unknown>).token)
  ) {
    throw new InvalidAuthResponseError();
  }
  return (data as Record<string, unknown>).token as string;
}

/** Load the current user's profile. Throws AuthSessionExpiredError on 401. */
export async function getMe(
  token: string,
  signal?: AbortSignal,
): Promise<AuthUser> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/auth/me`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
      signal,
    });
  } catch (error) {
    if (isNetworkError(error)) {
      throw new AuthNetworkError();
    }
    throw error;
  }
  if (!response.ok) {
    if (response.status === 401) {
      throw new AuthSessionExpiredError();
    }
    throw new Error(`Could not load your profile (HTTP ${response.status}).`);
  }
  const data = await readJson(response);
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new InvalidAuthResponseError();
  }
  const record = data as Record<string, unknown>;
  if (
    !isNonEmptyString(record.id) ||
    !isNonEmptyString(record.email) ||
    !isNonEmptyString(record.role)
  ) {
    throw new InvalidAuthResponseError();
  }
  return {
    id: record.id as string,
    email: record.email as string,
    role: record.role as string,
    reputation_score: optionalNumber(record.reputation_score),
    report_count: optionalNumber(record.report_count),
    accuracy_rate: optionalNumber(record.accuracy_rate),
    avatar: isNonEmptyString(record.avatar)
      ? (record.avatar as string)
      : DEFAULT_AVATAR,
  };
}

/**
 * Update the current user's avatar preset. Returns the avatar id the
 * server stored. Throws InvalidAvatarError on 400 (id not in the
 * allowlist) and AuthSessionExpiredError on 401. Server error bodies are
 * never surfaced — only friendly, typed errors.
 */
export async function updateAvatar(
  token: string,
  avatarId: string,
  signal?: AbortSignal,
): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/auth/me/avatar`, {
      method: "PATCH",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ avatar: avatarId }),
      signal,
    });
  } catch (error) {
    if (isNetworkError(error)) {
      throw new AuthNetworkError();
    }
    throw error;
  }
  if (!response.ok) {
    if (response.status === 400) {
      throw new InvalidAvatarError();
    }
    if (response.status === 401) {
      throw new AuthSessionExpiredError();
    }
    throw new Error(`Could not update your avatar (HTTP ${response.status}).`);
  }
  const data = await readJson(response);
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    !isNonEmptyString((data as Record<string, unknown>).avatar)
  ) {
    throw new InvalidAuthResponseError();
  }
  return (data as Record<string, unknown>).avatar as string;
}

/**
 * Build an Authorization header from a token, or an empty object when there
 * is no token. Pure and testable — callers pass the token they hold.
 */
export function buildAuthorizationHeader(
  token: string | null,
): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * Build an Authorization header from the token stored in SecureStore, or an
 * empty object when the user is logged out. Future authenticated API calls
 * (queue reporting, WebSocket) should use this helper instead of reading
 * SecureStore directly.
 */
export async function getStoredAuthHeaders(): Promise<Record<string, string>> {
  const token = await getAuthToken();
  return buildAuthorizationHeader(token);
}
