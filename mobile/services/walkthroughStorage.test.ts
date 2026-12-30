import * as SecureStore from "expo-secure-store";
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import {
  hasSeenWalkthrough,
  markWalkthroughSeen,
} from "./walkthroughStorage";

const getItemAsync = SecureStore.getItemAsync as jest.Mock<
  (key: string) => Promise<string | null>
>;
const setItemAsync = SecureStore.setItemAsync as jest.Mock<
  (key: string, value: string) => Promise<void>
>;

describe("walkthroughStorage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getItemAsync.mockResolvedValue(null);
    setItemAsync.mockResolvedValue(undefined);
  });

  it("reports unseen when no flag is stored", async () => {
    await expect(hasSeenWalkthrough()).resolves.toBe(false);
    expect(getItemAsync).toHaveBeenCalledWith(
      "taxi-connect-walkthrough-seen",
    );
  });

  it("reports seen when the flag is stored", async () => {
    getItemAsync.mockResolvedValue("true");
    await expect(hasSeenWalkthrough()).resolves.toBe(true);
  });

  it("never nags when storage read fails", async () => {
    getItemAsync.mockRejectedValue(new Error("keystore unavailable"));
    await expect(hasSeenWalkthrough()).resolves.toBe(true);
  });

  it("marks the walkthrough as seen", async () => {
    await markWalkthroughSeen();
    expect(setItemAsync).toHaveBeenCalledWith(
      "taxi-connect-walkthrough-seen",
      "true",
    );
  });

  it("marking seen swallows storage errors", async () => {
    setItemAsync.mockRejectedValue(new Error("keystore unavailable"));
    await expect(markWalkthroughSeen()).resolves.toBeUndefined();
  });
});
