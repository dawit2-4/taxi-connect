import * as SecureStore from "expo-secure-store";

/**
 * Persistence for the first-time walkthrough ("user manual") flag. Stored
 * next to the auth token in SecureStore so it survives app restarts; it is
 * not a secret, just a "seen once" marker.
 */
const WALKTHROUGH_SEEN_KEY = "taxi-connect-walkthrough-seen";

/**
 * True when the walkthrough has already been shown (or storage is
 * unavailable — never nag the user on every login because a read failed).
 */
export async function hasSeenWalkthrough(): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(WALKTHROUGH_SEEN_KEY)) === "true";
  } catch {
    return true;
  }
}

export async function markWalkthroughSeen(): Promise<void> {
  try {
    await SecureStore.setItemAsync(WALKTHROUGH_SEEN_KEY, "true");
  } catch {
    // Best effort: worst case the walkthrough shows once more.
  }
}
