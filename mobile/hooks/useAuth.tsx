import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AuthSessionExpiredError,
  AuthUser,
  getMe,
  login as loginRequest,
  register as registerRequest,
} from "../services/authService";
import {
  clearAuthToken,
  getAuthToken,
  saveAuthToken,
} from "../services/tokenStorage";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  token: string | null;
  /** True when a stored session was rejected (e.g. expired token). The app
   * reopens the login sheet with "Your session expired, please log in again." */
  sessionExpired: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  /**
   * Single place where a 401 response is handled: clears the stored token
   * and auth state, and flags the session as expired so the login sheet
   * reopens. Future authenticated API calls should call this on 401.
   */
  handleUnauthorized: () => Promise<void>;
  dismissSessionExpired: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error("useAuth must be used within an AuthProvider.");
  }
  return value;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const clearSession = useCallback(async () => {
    try {
      await clearAuthToken();
    } catch {
      // Storage failing to clear must not block logging the user out.
    }
    if (!mountedRef.current) return;
    setUser(null);
    setToken(null);
    setStatus("unauthenticated");
  }, []);

  const handleUnauthorized = useCallback(async () => {
    await clearSession();
    if (!mountedRef.current) return;
    setSessionExpired(true);
  }, [clearSession]);

  const dismissSessionExpired = useCallback(() => {
    setSessionExpired(false);
  }, []);

  // Restore the session on app start: a stored token is only trusted after
  // /auth/me accepts it. A 401 means the token died (e.g. backend restart
  // with a fresh dev JWT secret) — clear it and ask the user to log in.
  useEffect(() => {
    let cancelled = false;

    void (async () => {
      let storedToken: string | null;
      try {
        storedToken = await getAuthToken();
      } catch {
        if (!cancelled) setStatus("unauthenticated");
        return;
      }
      if (!storedToken) {
        if (!cancelled) setStatus("unauthenticated");
        return;
      }
      try {
        const profile = await getMe(storedToken);
        if (cancelled) return;
        setUser(profile);
        setToken(storedToken);
        setStatus("authenticated");
      } catch (error) {
        if (cancelled) return;
        if (error instanceof AuthSessionExpiredError) {
          await clearSession();
          if (!cancelled) setSessionExpired(true);
        } else {
          // Network or server error: stay logged out, but keep the stored
          // token so the next app start can retry the restore.
          setStatus("unauthenticated");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [clearSession]);

  const login = useCallback(async (email: string, password: string) => {
    const nextToken = await loginRequest(email, password);
    const profile = await getMe(nextToken);
    await saveAuthToken(nextToken);
    if (!mountedRef.current) return;
    setUser(profile);
    setToken(nextToken);
    setStatus("authenticated");
    setSessionExpired(false);
  }, []);

  // The backend returns no token on register, so register then log in
  // automatically with the same credentials.
  const register = useCallback(
    async (email: string, password: string) => {
      await registerRequest(email, password);
      await login(email, password);
    },
    [login],
  );

  const logout = useCallback(async () => {
    await clearSession();
    if (!mountedRef.current) return;
    setSessionExpired(false);
  }, [clearSession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      token,
      sessionExpired,
      login,
      register,
      logout,
      handleUnauthorized,
      dismissSessionExpired,
    }),
    [
      status,
      user,
      token,
      sessionExpired,
      login,
      register,
      logout,
      handleUnauthorized,
      dismissSessionExpired,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
