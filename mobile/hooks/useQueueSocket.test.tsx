import { act, renderHook } from "@testing-library/react-native";
import {
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { AppState, type AppStateStatus } from "react-native";
import { QueueCorridor } from "../components/QueueEstimateCard";
import {
  QueueSocketHandle,
  QueueSocketOptions,
  connectQueueSocket,
} from "../services/queueSocket";
import { useQueueSocket } from "./useQueueSocket";

// Mock the socket service (same pattern as useQueueEstimate.test mocking
// queueService): the hook's job is lifecycle wiring, not socket mechanics.
jest.mock("../services/queueSocket", () => ({
  connectQueueSocket: jest.fn(),
}));

const mockedConnect = connectQueueSocket as jest.MockedFunction<
  typeof connectQueueSocket
>;

const corridor: QueueCorridor = {
  fromTerminalId: "term-meg",
  toTerminalId: "term-mex",
  fromName: "Megenagna",
  toName: "Mexico",
};

interface HookProps {
  corridor: QueueCorridor | null;
  token: string | null;
  onQueueUpdate: () => void;
}

let handles: Array<{ close: jest.Mock }>;
let appStateListeners: Array<(state: AppStateStatus) => void>;
let subscriptionRemoves: Array<jest.Mock>;

function latestOptions(): QueueSocketOptions {
  const call = mockedConnect.mock.calls[mockedConnect.mock.calls.length - 1];
  if (!call) throw new Error("connectQueueSocket was not called");
  return call[0];
}

function renderSocketHook(initialProps: HookProps) {
  return renderHook(
    (props: HookProps) =>
      useQueueSocket(props.corridor, props.token, props.onQueueUpdate),
    { initialProps },
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  handles = [];
  appStateListeners = [];
  subscriptionRemoves = [];

  mockedConnect.mockImplementation((): QueueSocketHandle => {
    const handle = { close: jest.fn() };
    handles.push(handle);
    return handle;
  });
  jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation((_event, listener) => {
      appStateListeners.push(listener as (state: AppStateStatus) => void);
      const remove = jest.fn();
      subscriptionRemoves.push(remove);
      return { remove };
    });
});

describe("useQueueSocket", () => {
  it("does not connect when logged out (token null)", async () => {
    const { result } = await renderSocketHook({
      corridor,
      token: null,
      onQueueUpdate: jest.fn(),
    });

    expect(mockedConnect).not.toHaveBeenCalled();
    expect(result.current.status).toBe("offline");
  });

  it("does not connect without a corridor", async () => {
    const { result } = await renderSocketHook({
      corridor: null,
      token: "secret-token",
      onQueueUpdate: jest.fn(),
    });

    expect(mockedConnect).not.toHaveBeenCalled();
    expect(result.current.status).toBe("offline");
  });

  it("connects when corridor and token are present and reports status", async () => {
    const onQueueUpdate = jest.fn();
    const { result } = await renderSocketHook({
      corridor,
      token: "secret-token",
      onQueueUpdate,
    });

    expect(mockedConnect).toHaveBeenCalledTimes(1);
    expect(latestOptions()).toMatchObject({
      fromTerminalId: "term-meg",
      toTerminalId: "term-mex",
      token: "secret-token",
    });

    await act(async () => {
      latestOptions().onStatusChange?.("live");
    });
    expect(result.current.status).toBe("live");
  });

  it("reconnects when the corridor changes", async () => {
    const onQueueUpdate = jest.fn();
    const { rerender } = await renderSocketHook({
      corridor,
      token: "secret-token",
      onQueueUpdate,
    });

    await rerender({
      corridor: {
        fromTerminalId: "term-mex",
        toTerminalId: "term-bole",
        fromName: "Mexico",
        toName: "Bole",
      },
      token: "secret-token",
      onQueueUpdate,
    });

    expect(handles[0].close).toHaveBeenCalledTimes(1);
    expect(mockedConnect).toHaveBeenCalledTimes(2);
    expect(latestOptions()).toMatchObject({
      fromTerminalId: "term-mex",
      toTerminalId: "term-bole",
    });
  });

  it("reconnects when the token changes", async () => {
    const onQueueUpdate = jest.fn();
    const { rerender } = await renderSocketHook({
      corridor,
      token: "token-one",
      onQueueUpdate,
    });

    await rerender({ corridor, token: "token-two", onQueueUpdate });

    expect(handles[0].close).toHaveBeenCalledTimes(1);
    expect(mockedConnect).toHaveBeenCalledTimes(2);
    expect(latestOptions().token).toBe("token-two");
  });

  it("disconnects on logout (token becomes null)", async () => {
    const onQueueUpdate = jest.fn();
    const { result, rerender } = await renderSocketHook({
      corridor,
      token: "secret-token",
      onQueueUpdate,
    });
    await act(async () => {
      latestOptions().onStatusChange?.("live");
    });
    expect(result.current.status).toBe("live");

    await rerender({ corridor, token: null, onQueueUpdate });

    expect(handles[0].close).toHaveBeenCalledTimes(1);
    expect(mockedConnect).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("offline");
  });

  it("closes the socket and removes the AppState listener on unmount", async () => {
    const { unmount } = await renderSocketHook({
      corridor,
      token: "secret-token",
      onQueueUpdate: jest.fn(),
    });

    await unmount();

    expect(handles[0].close).toHaveBeenCalledTimes(1);
    expect(subscriptionRemoves[0]).toHaveBeenCalledTimes(1);
  });

  it("calls the latest onQueueUpdate without reconnecting", async () => {
    const first = jest.fn();
    const second = jest.fn();
    const { rerender } = await renderSocketHook({
      corridor,
      token: "secret-token",
      onQueueUpdate: first,
    });

    await rerender({ corridor, token: "secret-token", onQueueUpdate: second });
    expect(mockedConnect).toHaveBeenCalledTimes(1);
    expect(handles[0].close).not.toHaveBeenCalled();

    await act(async () => {
      latestOptions().onQueueUpdate();
    });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("restarts the connection and refreshes when the app becomes active", async () => {
    const onQueueUpdate = jest.fn();
    await renderSocketHook({
      corridor,
      token: "secret-token",
      onQueueUpdate,
    });
    expect(appStateListeners).toHaveLength(1);

    // Backgrounding alone does nothing.
    await act(async () => {
      appStateListeners[0]("background");
    });
    expect(mockedConnect).toHaveBeenCalledTimes(1);
    expect(onQueueUpdate).not.toHaveBeenCalled();

    await act(async () => {
      appStateListeners[0]("active");
    });
    expect(handles[0].close).toHaveBeenCalledTimes(1);
    expect(mockedConnect).toHaveBeenCalledTimes(2);
    expect(latestOptions()).toMatchObject({
      fromTerminalId: "term-meg",
      toTerminalId: "term-mex",
      token: "secret-token",
    });
    expect(onQueueUpdate).toHaveBeenCalledTimes(1);
  });
});
