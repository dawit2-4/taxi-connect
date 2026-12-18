import { API_BASE_URL } from "./terminalService";

export type QueueSocketStatus = "connecting" | "live" | "offline";

export interface QueueSocketOptions {
  fromTerminalId: string;
  toTerminalId: string;
  token: string;
  /** Called when the server signals a new report for this corridor. */
  onQueueUpdate: () => void;
  onStatusChange?: (status: QueueSocketStatus) => void;
}

export interface QueueSocketHandle {
  /** Permanently stops reconnecting and closes the socket. */
  close: () => void;
}

const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 30000;

/**
 * WebSocket URL for the queue-updates feed, derived from the same base URL
 * as the REST API (http -> ws, https -> wss).
 */
export function buildQueueSocketUrl(
  fromTerminalId: string,
  toTerminalId: string,
): string {
  const base = API_BASE_URL.replace(/^http/, "ws").replace(/\/+$/, "");
  return (
    `${base}/ws/queue/updates` +
    `?from=${encodeURIComponent(fromTerminalId)}` +
    `&to=${encodeURIComponent(toTerminalId)}`
  );
}

/**
 * Subscribes to live queue updates for one directed corridor.
 *
 * The socket is purely an invalidation channel: the server sends an initial
 * `estimate` message (liveness only — never rendered) and a `queue_update`
 * message with no payload whenever a new report lands for this corridor.
 * REST stays the single source of truth; `onQueueUpdate` should re-fetch
 * the estimate.
 *
 * Auth rides in the Sec-WebSocket-Protocol header: the client offers
 * ['taxi-connect-v1', <JWT>] and the server echoes only 'taxi-connect-v1',
 * so the token never appears in a URL or access log. The token is never
 * logged here either.
 *
 * Reconnects automatically with exponential backoff (1s doubling to a 30s
 * cap, reset after a successful open) until `close()` is called, so a
 * backend restart heals itself.
 */
export function connectQueueSocket(
  options: QueueSocketOptions,
): QueueSocketHandle {
  const url = buildQueueSocketUrl(
    options.fromTerminalId,
    options.toTerminalId,
  );
  let closed = false;
  let socket: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectDelayMs = RECONNECT_BASE_MS;
  let status: QueueSocketStatus = "connecting";

  const setStatus = (next: QueueSocketStatus) => {
    if (status === next) return;
    status = next;
    options.onStatusChange?.(next);
  };

  const scheduleReconnect = () => {
    if (closed || reconnectTimer !== null) return;
    setStatus("offline");
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, reconnectDelayMs);
    reconnectDelayMs = Math.min(reconnectDelayMs * 2, RECONNECT_MAX_MS);
  };

  const connect = () => {
    if (closed) return;
    setStatus("connecting");
    let ws: WebSocket;
    try {
      ws = new WebSocket(url, ["taxi-connect-v1", options.token]);
    } catch {
      scheduleReconnect();
      return;
    }
    socket = ws;

    // Every handler first checks it still belongs to the current socket, so
    // events from a superseded instance can never affect status or fire
    // callbacks.
    ws.onopen = () => {
      if (socket !== ws) return;
      reconnectDelayMs = RECONNECT_BASE_MS;
      setStatus("live");
    };
    ws.onmessage = (event) => {
      if (socket !== ws) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(event.data));
      } catch {
        return; // Malformed message: ignore.
      }
      if (
        parsed !== null &&
        typeof parsed === "object" &&
        (parsed as { type?: unknown }).type === "queue_update"
      ) {
        options.onQueueUpdate();
      }
      // The initial "estimate" message and any unknown types are ignored:
      // the estimate itself always comes from REST.
    };
    const handleDisconnect = () => {
      if (socket !== ws) return;
      socket = null;
      scheduleReconnect();
    };
    ws.onerror = () => {
      handleDisconnect();
      try {
        ws.close();
      } catch {
        // Already gone; the reconnect is scheduled either way.
      }
    };
    ws.onclose = handleDisconnect;
  };

  // Report the initial status so consumers don't have to guess it.
  options.onStatusChange?.(status);
  connect();

  return {
    close: () => {
      if (closed) return;
      closed = true;
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      const ws = socket;
      socket = null;
      if (ws) {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        try {
          ws.close();
        } catch {
          // Nothing to clean up if the socket is already gone.
        }
      }
    },
  };
}
