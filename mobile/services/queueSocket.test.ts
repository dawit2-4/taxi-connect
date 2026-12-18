import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import {
  QueueSocketOptions,
  QueueSocketStatus,
  buildQueueSocketUrl,
  connectQueueSocket,
} from "./queueSocket";

// Mutable so URL tests can switch the API base between http and https.
let mockApiBaseUrl = "http://localhost:8080";
jest.mock("./terminalService", () => ({
  get API_BASE_URL() {
    return mockApiBaseUrl;
  },
}));

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];

  readonly url: string;
  readonly protocols: string[];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  closeCalls = 0;

  constructor(url: string, protocols: string[]) {
    this.url = url;
    this.protocols = protocols;
    FakeWebSocket.instances.push(this);
  }

  close(): void {
    this.closeCalls += 1;
  }

  open(): void {
    this.onopen?.();
  }

  message(data: string): void {
    this.onmessage?.({ data });
  }

  fail(): void {
    this.onerror?.();
  }

  serverClose(): void {
    this.onclose?.();
  }
}

const globalRef = globalThis as { WebSocket?: unknown };

function latestSocket(): FakeWebSocket {
  const socket = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
  if (!socket) throw new Error("No socket created yet");
  return socket;
}

function connect(overrides: Partial<QueueSocketOptions> = {}) {
  const onQueueUpdate = jest.fn();
  const statuses: QueueSocketStatus[] = [];
  const handle = connectQueueSocket({
    fromTerminalId: "term-meg",
    toTerminalId: "term-mex",
    token: "secret-token",
    onQueueUpdate,
    onStatusChange: (status) => statuses.push(status),
    ...overrides,
  });
  return { handle, onQueueUpdate, statuses };
}

beforeEach(() => {
  mockApiBaseUrl = "http://localhost:8080";
  FakeWebSocket.instances = [];
  globalRef.WebSocket = FakeWebSocket;
});

afterEach(() => {
  delete globalRef.WebSocket;
  jest.useRealTimers();
});

describe("buildQueueSocketUrl", () => {
  it("derives a ws URL from an http API base", () => {
    expect(buildQueueSocketUrl("term-meg", "term-mex")).toBe(
      "ws://localhost:8080/ws/queue/updates?from=term-meg&to=term-mex",
    );
  });

  it("derives a wss URL from an https API base", () => {
    mockApiBaseUrl = "https://api.example.com";
    expect(buildQueueSocketUrl("term-meg", "term-mex")).toBe(
      "wss://api.example.com/ws/queue/updates?from=term-meg&to=term-mex",
    );
  });

  it("tolerates a trailing slash on the API base", () => {
    mockApiBaseUrl = "https://api.example.com/";
    expect(buildQueueSocketUrl("term-meg", "term-mex")).toBe(
      "wss://api.example.com/ws/queue/updates?from=term-meg&to=term-mex",
    );
  });

  it("URL-encodes the terminal ids", () => {
    expect(buildQueueSocketUrl("a b/c", "d&e")).toBe(
      "ws://localhost:8080/ws/queue/updates?from=a%20b%2Fc&to=d%26e",
    );
  });
});

describe("connectQueueSocket", () => {
  it("connects with the corridor URL and token subprotocols", () => {
    const { handle, statuses } = connect();

    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(latestSocket().url).toBe(
      "ws://localhost:8080/ws/queue/updates?from=term-meg&to=term-mex",
    );
    expect(latestSocket().protocols).toEqual([
      "taxi-connect-v1",
      "secret-token",
    ]);
    expect(statuses).toEqual(["connecting"]);
    handle.close();
  });

  it("reports live on open", () => {
    const { handle, statuses } = connect();

    latestSocket().open();

    expect(statuses).toEqual(["connecting", "live"]);
    handle.close();
  });

  it("calls onQueueUpdate for queue_update messages only", () => {
    const { handle, onQueueUpdate } = connect();
    latestSocket().open();

    latestSocket().message(
      JSON.stringify({
        type: "queue_update",
        from_terminal: "term-meg",
        to_terminal: "term-mex",
        timestamp: "2026-12-18T10:00:00Z",
      }),
    );
    expect(onQueueUpdate).toHaveBeenCalledTimes(1);

    // Initial estimate (liveness only), unknown types, malformed JSON and
    // non-object JSON are all ignored.
    latestSocket().message(
      JSON.stringify({ type: "estimate", estimate: { status: "supported" } }),
    );
    latestSocket().message(JSON.stringify({ type: "something_else" }));
    latestSocket().message("not json {");
    latestSocket().message("42");
    latestSocket().message('"queue_update"');
    latestSocket().message("null");
    expect(onQueueUpdate).toHaveBeenCalledTimes(1);
    handle.close();
  });

  it("goes offline on close and reconnects after 1s", () => {
    jest.useFakeTimers();
    const { handle, statuses } = connect();
    latestSocket().open();

    latestSocket().serverClose();
    expect(statuses).toEqual(["connecting", "live", "offline"]);

    jest.advanceTimersByTime(999);
    expect(FakeWebSocket.instances).toHaveLength(1);
    jest.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(statuses).toEqual(["connecting", "live", "offline", "connecting"]);

    latestSocket().open();
    expect(statuses).toEqual([
      "connecting",
      "live",
      "offline",
      "connecting",
      "live",
    ]);
    handle.close();
  });

  it("treats an error as a disconnect and reconnects", () => {
    jest.useFakeTimers();
    const { handle, statuses } = connect();
    const socket = latestSocket();
    socket.open();

    socket.fail();
    expect(statuses).toEqual(["connecting", "live", "offline"]);
    expect(socket.closeCalls).toBe(1);

    // A close event arriving after the error must not double-schedule.
    socket.serverClose();
    jest.advanceTimersByTime(1000);
    expect(FakeWebSocket.instances).toHaveLength(2);
    handle.close();
  });

  it("backs off exponentially, capped at 30s", () => {
    jest.useFakeTimers();
    const { handle } = connect();

    for (const delay of [1000, 2000, 4000, 8000, 16000, 30000, 30000]) {
      const before = FakeWebSocket.instances.length;
      latestSocket().serverClose();
      jest.advanceTimersByTime(delay - 1);
      expect(FakeWebSocket.instances).toHaveLength(before);
      jest.advanceTimersByTime(1);
      expect(FakeWebSocket.instances).toHaveLength(before + 1);
    }
    handle.close();
  });

  it("resets the backoff after a successful open", () => {
    jest.useFakeTimers();
    const { handle } = connect();

    latestSocket().serverClose();
    jest.advanceTimersByTime(1000);
    expect(FakeWebSocket.instances).toHaveLength(2);

    // This connection succeeds, so the next failure waits 1s again, not 2s.
    latestSocket().open();
    latestSocket().serverClose();
    jest.advanceTimersByTime(999);
    expect(FakeWebSocket.instances).toHaveLength(2);
    jest.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(3);
    handle.close();
  });

  it("close() closes the socket and stops reconnecting", () => {
    jest.useFakeTimers();
    const { handle, onQueueUpdate, statuses } = connect();
    const socket = latestSocket();
    socket.open();

    handle.close();
    expect(socket.closeCalls).toBe(1);

    // Late events from the closed socket are inert.
    socket.message(JSON.stringify({ type: "queue_update" }));
    socket.serverClose();
    jest.advanceTimersByTime(60000);
    expect(onQueueUpdate).not.toHaveBeenCalled();
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(statuses).toEqual(["connecting", "live"]);
  });

  it("close() during the backoff wait cancels the reconnect", () => {
    jest.useFakeTimers();
    const { handle } = connect();

    latestSocket().serverClose();
    handle.close();
    jest.advanceTimersByTime(60000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it("ignores events from a superseded socket", () => {
    jest.useFakeTimers();
    const { handle, onQueueUpdate, statuses } = connect();
    const stale = latestSocket();
    stale.open();
    stale.serverClose();
    jest.advanceTimersByTime(1000);
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(statuses).toEqual(["connecting", "live", "offline", "connecting"]);

    // The old socket must not fire callbacks, flip status, or schedule
    // another reconnect.
    stale.message(JSON.stringify({ type: "queue_update" }));
    stale.open();
    stale.serverClose();
    jest.advanceTimersByTime(60000);

    expect(onQueueUpdate).not.toHaveBeenCalled();
    expect(statuses).toEqual(["connecting", "live", "offline", "connecting"]);
    expect(FakeWebSocket.instances).toHaveLength(2);
    handle.close();
  });
});
