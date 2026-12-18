import { useCallback, useEffect, useRef, useState } from "react";
import {
  QueueEstimate,
  QueueNetworkError,
  fetchQueueEstimate,
} from "../services/queueService";

export interface UseQueueEstimateResult {
  estimate: QueueEstimate | null;
  loading: boolean;
  /** Friendly error text, never raw server text. */
  error: string | null;
  refresh: () => void;
}

/**
 * Fetches the queue estimate for a directed corridor whenever it changes.
 * Aborts in-flight requests on corridor change/unmount and ignores stale
 * responses. `refresh()` re-fetches the current corridor (used after a
 * report is submitted, and by Task 5's WebSocket updates later).
 */
export function useQueueEstimate(
  fromTerminalId: string | null,
  toTerminalId: string | null,
): UseQueueEstimateResult {
  const [estimate, setEstimate] = useState<QueueEstimate | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const corridorRef = useRef<{ from: string; to: string } | null>(null);

  const load = useCallback(async (from: string, to: string) => {
    const requestId = ++requestIdRef.current;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError(null);
    try {
      const result = await fetchQueueEstimate(from, to, controller.signal);
      if (requestIdRef.current !== requestId) return;
      setEstimate(result);
    } catch (err) {
      if (requestIdRef.current !== requestId || controller.signal.aborted) {
        return;
      }
      setError(
        err instanceof QueueNetworkError
          ? err.message
          : "Could not load the queue estimate. Please try again.",
      );
    } finally {
      if (requestIdRef.current === requestId) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!fromTerminalId || !toTerminalId) {
      corridorRef.current = null;
      requestIdRef.current += 1;
      controllerRef.current?.abort();
      setEstimate(null);
      setLoading(false);
      setError(null);
      return;
    }
    corridorRef.current = { from: fromTerminalId, to: toTerminalId };
    // A new corridor has no estimate yet; don't show the previous leg's.
    setEstimate(null);
    void load(fromTerminalId, toTerminalId);
    return () => {
      requestIdRef.current += 1;
      controllerRef.current?.abort();
    };
  }, [fromTerminalId, toTerminalId, load]);

  const refresh = useCallback(() => {
    const corridor = corridorRef.current;
    if (!corridor) return;
    void load(corridor.from, corridor.to);
  }, [load]);

  return { estimate, loading, error, refresh };
}
