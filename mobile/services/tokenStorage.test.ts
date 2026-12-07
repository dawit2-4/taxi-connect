import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import * as SecureStore from "expo-secure-store";
import {
  clearAuthToken,
  getAuthToken,
  saveAuthToken,
} from "./tokenStorage";

const mockedGetItem = SecureStore.getItemAsync as jest.MockedFunction<typeof SecureStore.getItemAsync>;
const mockedSetItem = SecureStore.setItemAsync as jest.MockedFunction<typeof SecureStore.setItemAsync>;
const mockedDeleteItem = SecureStore.deleteItemAsync as jest.MockedFunction<typeof SecureStore.deleteItemAsync>;

beforeEach(() => {
  mockedGetItem.mockReset().mockResolvedValue(null);
  mockedSetItem.mockReset().mockResolvedValue(undefined);
  mockedDeleteItem.mockReset().mockResolvedValue(undefined);
});

describe("tokenStorage", () => {
  it("saves the token under a single stable key", async () => {
    await saveAuthToken("jwt-token");

    expect(mockedSetItem).toHaveBeenCalledTimes(1);
    expect(mockedSetItem).toHaveBeenCalledWith(
      "taxi-connect-auth-token",
      "jwt-token",
    );
  });

  it("returns the stored token, or null when logged out", async () => {
    mockedGetItem.mockResolvedValueOnce("jwt-token");
    await expect(getAuthToken()).resolves.toBe("jwt-token");

    mockedGetItem.mockResolvedValueOnce(null);
    await expect(getAuthToken()).resolves.toBeNull();
  });

  it("clears the stored token", async () => {
    await clearAuthToken();

    expect(mockedDeleteItem).toHaveBeenCalledTimes(1);
    expect(mockedDeleteItem).toHaveBeenCalledWith("taxi-connect-auth-token");
  });
});
