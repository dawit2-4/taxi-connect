import * as SecureStore from "expo-secure-store";

/**
 * Secure storage for the auth JWT. On Android the value is encrypted with the
 * Android Keystore; on iOS it lives in the Keychain. Only the token is stored
 * here — never the password.
 *
 * These three functions are the single seam for token persistence, so tests
 * can mock `expo-secure-store` (see jest.setup.js) or this module.
 */
const AUTH_TOKEN_KEY = "taxi-connect-auth-token";

export async function saveAuthToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(AUTH_TOKEN_KEY, token);
}

export async function getAuthToken(): Promise<string | null> {
  return SecureStore.getItemAsync(AUTH_TOKEN_KEY);
}

export async function clearAuthToken(): Promise<void> {
  await SecureStore.deleteItemAsync(AUTH_TOKEN_KEY);
}
