import { act, renderHook, waitFor } from "@testing-library/react-native";
import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { useQueueEstimate } from "./useQueueEstimate";
import {
  QueueEstimate,
  QueueNetworkError,
  fetchQueueEstimate,
} from "../services/queueService";

jest.mock("../services/queueService", () => {
  const actual = jest.requireActual(
    "../services/queueService",
  ) as typeof import("../services/queueService");
  return {
    ...actual,
    fetchQueueEstimate: jest.fn(),
  };
});

const mockedFetchEstimate = fetchQueueEstimate as jest.MockedFunction<
  typeof fetchQueueEstimate
>;

function estimateFor(from: string, to: string, wait: number): QueueEstimate {
  return {
    from_terminal_id: from,
    to_terminal_id: to,
    status: "supported",
    current_wait_time: wait,
    confidence_score: 0.8,
    reported_count: 4,
    distinct_reporters: 3,
    wait_report_count: 3,
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("useQueueEstimate", () => {
  it("fetches the estimate for the corridor", async () => {
    mockedFetchEstimate.mockResolvedValue(estimateFor("a", "b", 12));

    const { result } = await renderHook(() => useQueueEstimate("a", "b"));

    await waitFor(() => {
      expect(result.current.estimate?.current_wait_time).toBe(12);
    });
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(mockedFetchEstimate).toHaveBeenCalledWith(
      "a",
      "b",
      expect.anything(),
    );
  });

  it("does not fetch without a corridor", async () => {
    const { result } = await renderHook(() => useQueueEstimate(null, null));

    expect(mockedFetchEstimate).not.toHaveBeenCalled();
    expect(result.current.estimate).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it("refetches on corridor change, aborts the old request, and ignores stale responses", async () => {
    const first = createDeferred<QueueEstimate>();
    const second = createDeferred<QueueEstimate>();
    mockedFetchEstimate
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { result, rerender } = await renderHook(
      ({ from, to }: { from: string; to: string }) =>
        useQueueEstimate(from, to),
      { initialProps: { from: "a", to: "b" } },
    );
    const firstSignal = mockedFetchEstimate.mock.calls[0][2] as AbortSignal;

    await rerender({ from: "a", to: "c" });
    expect(firstSignal.aborted).toBe(true);
    expect(mockedFetchEstimate).toHaveBeenCalledTimes(2);

    // The newer corridor resolves first; the stale one must not overwrite.
    await act(async () => {
      second.resolve(estimateFor("a", "c", 7));
    });
    await waitFor(() => {
      expect(result.current.estimate?.current_wait_time).toBe(7);
    });

    await act(async () => {
      first.resolve(estimateFor("a", "b", 99));
    });
    expect(result.current.estimate?.current_wait_time).toBe(7);
    expect(result.current.estimate?.to_terminal_id).toBe("c");
  });

  it("refresh refetches the current corridor", async () => {
    mockedFetchEstimate
      .mockResolvedValueOnce(estimateFor("a", "b", 12))
      .mockResolvedValueOnce(estimateFor("a", "b", 9));

    const { result } = await renderHook(() => useQueueEstimate("a", "b"));
    await waitFor(() => {
      expect(result.current.estimate?.current_wait_time).toBe(12);
    });

    await act(async () => {
      result.current.refresh();
    });

    await waitFor(() => {
      expect(result.current.estimate?.current_wait_time).toBe(9);
    });
    expect(mockedFetchEstimate).toHaveBeenCalledTimes(2);
  });

  it("surfaces a friendly error on network failure", async () => {
    mockedFetchEstimate.mockRejectedValue(new QueueNetworkError());

    const { result } = await renderHook(() => useQueueEstimate("a", "b"));

    await waitFor(() => {
      expect(result.current.error).toContain("Could not reach the server");
    });
    expect(result.current.estimate).toBeNull();
    expect(result.current.loading).toBe(false);
  });
});
