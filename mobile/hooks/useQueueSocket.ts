import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { QueueCorridor } from "../components/QueueEstimateCard";
import {
  QueueSocketHandle,
  QueueSocketStatus,
  connectQueueSocket,
} from "../services/queueSocket";

/**
 * Live queue updates for the selected route's first leg.
 *
 * Connects only when a corridor is selected AND the user is logged in
 * (the feed requires auth); logged-out users stay REST-only, exactly as
 * before. On a `queue_update` signal the latest `onQueueUpdate` runs —
 * App passes the estimate `refresh()`, so REST remains the source of truth.
 *
 * Reconnects when the corridor or token changes, closes on unmount, and
 * restarts the connection when the app returns to the foreground (React
 * Native sockets die in the background), refreshing once to catch up on
 * anything missed.
 */
export function useQueueSocket(
  corridor: QueueCorridor | null,
  token: string | null,
  onQueueUpdate: () => void,
): { status: QueueSocketStatus } {
  const [status, setStatus] = useState<QueueSocketStatus>("offline");

  // Latest callback in a ref: identity changes never cause a reconnect.
  const onQueueUpdateRef = useRef(onQueueUpdate);
  useEffect(() => {
    onQueueUpdateRef.current = onQueueUpdate;
  }, [onQueueUpdate]);

  const fromTerminalId = corridor?.fromTerminalId ?? null;
  const toTerminalId = corridor?.toTerminalId ?? null;

  useEffect(() => {
    if (!fromTerminalId || !toTerminalId || !token) {
      setStatus("offline");
      return;
    }

    const start = (): QueueSocketHandle =>
      connectQueueSocket({
        fromTerminalId,
        toTerminalId,
        token,
        onQueueUpdate: () => onQueueUpdateRef.current(),
        onStatusChange: setStatus,
      });

    let handle = start();

    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active") return;
      handle.close();
      handle = start();
      onQueueUpdateRef.current();
    });

    return () => {
      subscription.remove();
      handle.close();
    };
  }, [fromTerminalId, toTerminalId, token]);

  return { status };
}
