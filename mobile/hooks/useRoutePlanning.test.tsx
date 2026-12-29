import { act, renderHook } from "@testing-library/react-native";
import {
  describe,
  it,
  expect,
  jest,
  beforeEach,
  afterEach,
} from "@jest/globals";
import { useRoutePlanning } from "./useRoutePlanning";
import {
  AlternativeRoute,
  RouteSearchPayload,
  SelectedLocation,
} from "../services/terminalService";
import { calculateDistanceMeters } from "../utils/geo";

const originalFetch = globalThis.fetch;
let mockFetch: jest.MockedFunction<typeof fetch>;

function createMockResponse(
  data: unknown,
  options: { ok: boolean; status?: number } = { ok: true },
): Response {
  const text = typeof data === "string" ? data : JSON.stringify(data);
  return {
    ok: options.ok,
    status: options.status ?? 200,
    statusText: options.ok ? "OK" : "Error",
    headers: new Headers({ "content-type": "application/json" }),
    redirected: false,
    type: "default",
    url: "",
    clone: jest.fn(),
    body: null,
    bodyUsed: false,
    arrayBuffer: jest.fn(),
    blob: jest.fn(),
    formData: jest.fn(),
    text: jest.fn<() => Promise<string>>().mockResolvedValue(text),
    json: jest.fn<() => Promise<unknown>>().mockResolvedValue(data),
  } as unknown as Response;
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

const terminalMegenagna: SelectedLocation = {
  type: "terminal",
  id: "11111111-1111-1111-1111-111111111111",
  name: "Megenagna",
  latitude: 9.0205,
  longitude: 38.8012,
};

const terminalGarment: SelectedLocation = {
  type: "terminal",
  id: "22222222-2222-2222-2222-222222222222",
  name: "Garment",
  latitude: 8.98,
  longitude: 38.7578,
};

const gpsOrigin: SelectedLocation = {
  type: "current_location",
  id: "current-location",
  name: "Current Location",
  latitude: 9.0201,
  longitude: 38.801,
};

const placeDestination: SelectedLocation = {
  type: "place",
  id: "place-dest",
  name: "Meskel Square",
  latitude: 9.0108,
  longitude: 38.7613,
};

const placeOrigin: SelectedLocation = {
  type: "place",
  id: "place-orig",
  name: "Bole Medhanialem",
  latitude: 8.997,
  longitude: 38.789,
};

const gpsDestination: SelectedLocation = {
  type: "current_location",
  id: "current-location",
  name: "Current Location",
  latitude: 9.035,
  longitude: 38.752,
};

const nearbyMegenagna = {
  id: "11111111-1111-1111-1111-111111111111",
  name: "Megenagna",
  location: "POINT(38.8012 9.0205)",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const nearbyMexico = {
  id: "33333333-3333-3333-3333-333333333333",
  name: "Mexico",
  location: "POINT(38.7453 9.0101)",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const nearbyBole = {
  id: "44444444-4444-4444-4444-444444444444",
  name: "Bole",
  location: "POINT(38.7905 8.9965)",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const nearbyPiassa = {
  id: "55555555-5555-5555-5555-555555555555",
  name: "Piassa",
  location: "POINT(38.7525 9.0358)",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const sampleAlternatives: AlternativeRoute[] = [
  {
    route_id: "route-fast",
    total_travel_time_minutes: 18,
    total_estimated_wait_minutes: 0,
    total_time_minutes: 18,
    hop_count: 2,
    segments: [
      {
        from_terminal_id: nearbyMegenagna.id,
        to_terminal_id: nearbyMexico.id,
        travel_time_minutes: 10,
      },
      {
        from_terminal_id: nearbyMexico.id,
        to_terminal_id: terminalGarment.id,
        travel_time_minutes: 8,
      },
    ],
  },
  {
    route_id: "route-alt",
    total_travel_time_minutes: 24,
    total_estimated_wait_minutes: 0,
    total_time_minutes: 24,
    hop_count: 2,
    segments: [
      {
        from_terminal_id: nearbyMegenagna.id,
        to_terminal_id: nearbyBole.id,
        travel_time_minutes: 9,
      },
      {
        from_terminal_id: nearbyBole.id,
        to_terminal_id: terminalGarment.id,
        travel_time_minutes: 15,
      },
    ],
  },
];

beforeEach(() => {
  mockFetch = jest.fn() as jest.MockedFunction<typeof fetch>;
  globalThis.fetch = mockFetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("useRoutePlanning", () => {
  it("plans a terminal-to-terminal trip directly without /terminals/near calls", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse({
        from_terminal_id: terminalMegenagna.id,
        to_terminal_id: terminalGarment.id,
        alternatives: sampleAlternatives,
      }),
    );

    const { result } = await renderHook(() => useRoutePlanning());
    const payload: RouteSearchPayload = {
      origin: terminalMegenagna,
      destination: terminalGarment,
    };

    await act(async () => {
      await result.current.planRoute(payload);
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][0]).toContain(
      `/routes/alternatives?from=${terminalMegenagna.id}&to=${terminalGarment.id}`,
    );
    expect(result.current.status).toBe("ready");
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.resolvedOrigin?.walkingDistanceMeters).toBe(0);
    expect(result.current.resolvedDestination?.walkingDistanceMeters).toBe(0);
    expect(result.current.alternatives).toEqual(sampleAlternatives);
    expect(result.current.selectedRouteId).toBe("route-fast");
  });

  it("resolves GPS origin + named-place destination while preserving original names", async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/terminals/near") && url.includes("lat=9.0201")) {
        return createMockResponse([nearbyMegenagna]);
      }
      if (url.includes("/terminals/near") && url.includes("lat=9.0108")) {
        return createMockResponse([nearbyMexico]);
      }
      if (
        url.includes(
          `/routes/alternatives?from=${nearbyMegenagna.id}&to=${nearbyMexico.id}`,
        )
      ) {
        return createMockResponse({
          from_terminal_id: nearbyMegenagna.id,
          to_terminal_id: nearbyMexico.id,
          alternatives: [sampleAlternatives[0]],
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const { result } = await renderHook(() => useRoutePlanning());

    await act(async () => {
      await result.current.planRoute({
        origin: gpsOrigin,
        destination: placeDestination,
      });
    });

    expect(result.current.status).toBe("ready");
    expect(result.current.resolvedOrigin?.selectedLocation.name).toBe(
      "Current Location",
    );
    expect(result.current.resolvedOrigin?.terminal.id).toBe(nearbyMegenagna.id);
    expect(result.current.resolvedDestination?.selectedLocation.name).toBe(
      "Meskel Square",
    );
    expect(result.current.resolvedDestination?.terminal.id).toBe(
      nearbyMexico.id,
    );
    expect(result.current.alternatives).toHaveLength(1);
  });

  it("resolves named-place origin + GPS destination and fetches routes", async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/terminals/near") && url.includes("lat=8.997")) {
        return createMockResponse([nearbyBole]);
      }
      if (url.includes("/terminals/near") && url.includes("lat=9.035")) {
        return createMockResponse([nearbyPiassa]);
      }
      if (
        url.includes(
          `/routes/alternatives?from=${nearbyBole.id}&to=${nearbyPiassa.id}`,
        )
      ) {
        return createMockResponse({
          from_terminal_id: nearbyBole.id,
          to_terminal_id: nearbyPiassa.id,
          alternatives: [sampleAlternatives[1]],
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const { result } = await renderHook(() => useRoutePlanning());

    await act(async () => {
      await result.current.planRoute({
        origin: placeOrigin,
        destination: gpsDestination,
      });
    });

    expect(result.current.status).toBe("ready");
    expect(result.current.resolvedOrigin?.selectedLocation.name).toBe(
      "Bole Medhanialem",
    );
    expect(result.current.resolvedOrigin?.terminal.id).toBe(nearbyBole.id);
    expect(result.current.resolvedDestination?.selectedLocation.name).toBe(
      "Current Location",
    );
    expect(result.current.resolvedDestination?.terminal.id).toBe(
      nearbyPiassa.id,
    );
    expect(result.current.selectedRouteId).toBe("route-alt");
  });

  it("sets NO_NEARBY_TERMINAL error when GPS/place has no terminal within max radius", async () => {
    mockFetch.mockResolvedValue(createMockResponse([]));

    const { result } = await renderHook(() => useRoutePlanning());

    await act(async () => {
      await result.current.planRoute({
        origin: gpsOrigin,
        destination: terminalGarment,
      });
    });

    expect(result.current.status).toBe("error");
    expect(result.current.errorCode).toBe("NO_NEARBY_TERMINAL");
    expect(result.current.error).toMatch(/No taxi terminal found/i);
    expect(
      mockFetch.mock.calls.some(([u]) => String(u).includes("/routes/alternatives")),
    ).toBe(false);
  });

  it("rejects invalid coordinates immediately with zero network requests", async () => {
    const { result } = await renderHook(() => useRoutePlanning());

    await act(async () => {
      await result.current.planRoute({
        origin: { ...gpsOrigin, latitude: Number.NaN },
        destination: terminalGarment,
      });
    });

    expect(mockFetch).not.toHaveBeenCalled();
    expect(result.current.status).toBe("error");
    expect(result.current.errorCode).toBe("INVALID_COORDINATES");
    expect(result.current.alternatives).toEqual([]);
  });

  it("handles same resolved terminal cleanly without hitting /routes/alternatives", async () => {
    mockFetch.mockResolvedValue(createMockResponse([nearbyMegenagna]));

    const { result } = await renderHook(() => useRoutePlanning());

    await act(async () => {
      await result.current.planRoute({
        origin: gpsOrigin,
        destination: {
          ...placeDestination,
          latitude: 9.0204,
          longitude: 38.8011,
        },
      });
    });

    expect(result.current.status).toBe("no_routes");
    expect(result.current.errorCode).toBe("SAME_TERMINAL");
    expect(
      mockFetch.mock.calls.some(([u]) => String(u).includes("/routes/alternatives")),
    ).toBe(false);
  });

  it("handles route API returning empty alternatives or 404 NoRouteFoundError", async () => {
    mockFetch
      .mockResolvedValueOnce(
        createMockResponse({
          from_terminal_id: terminalMegenagna.id,
          to_terminal_id: terminalGarment.id,
          alternatives: [],
        }),
      )
      .mockResolvedValueOnce(
        createMockResponse("no route found between these terminals", {
          ok: false,
          status: 404,
        }),
      );

    const { result } = await renderHook(() => useRoutePlanning());

    await act(async () => {
      await result.current.planRoute({
        origin: terminalMegenagna,
        destination: terminalGarment,
      });
    });

    expect(result.current.status).toBe("no_routes");
    expect(result.current.alternatives).toEqual([]);
    expect(result.current.selectedRouteId).toBeNull();

    await act(async () => {
      await result.current.planRoute({
        origin: terminalGarment,
        destination: terminalMegenagna,
      });
    });

    expect(result.current.status).toBe("no_routes");
    expect(result.current.error).toMatch(/no route found/i);
  });

  it("handles route API failure and recovers cleanly via retryPlan", async () => {
    mockFetch
      .mockResolvedValueOnce(
        createMockResponse("internal server error", { ok: false, status: 500 }),
      )
      .mockResolvedValueOnce(
        createMockResponse({
          from_terminal_id: terminalMegenagna.id,
          to_terminal_id: terminalGarment.id,
          alternatives: sampleAlternatives,
        }),
      );

    const { result } = await renderHook(() => useRoutePlanning());

    await act(async () => {
      await result.current.planRoute({
        origin: terminalMegenagna,
        destination: terminalGarment,
      });
    });

    expect(result.current.status).toBe("error");
    expect(result.current.errorCode).toBe("REQUEST_FAILED");
    // Friendly text only: no HTTP status or raw server body in the UI.
    expect(result.current.error).toBe(
      "Could not calculate routes. Please try again in a moment.",
    );
    expect(result.current.error).not.toContain("500");
    expect(result.current.error).not.toContain("internal server error");

    await act(async () => {
      await result.current.retryPlan();
    });

    expect(result.current.status).toBe("ready");
    expect(result.current.error).toBeNull();
    expect(result.current.alternatives).toEqual(sampleAlternatives);
  });

  it("shows friendly connection text (never raw exception text) on network failure", async () => {
    mockFetch
      .mockRejectedValueOnce(new TypeError("Network request failed"))
      .mockResolvedValueOnce(
        createMockResponse({
          from_terminal_id: terminalMegenagna.id,
          to_terminal_id: terminalGarment.id,
          alternatives: sampleAlternatives,
        }),
      );

    const { result } = await renderHook(() => useRoutePlanning());

    await act(async () => {
      await result.current.planRoute({
        origin: terminalMegenagna,
        destination: terminalGarment,
      });
    });

    expect(result.current.status).toBe("error");
    expect(result.current.errorCode).toBe("REQUEST_FAILED");
    expect(result.current.error).toBe(
      "Could not calculate routes. Check your connection and try again.",
    );
    expect(result.current.error).not.toContain("Network request failed");
    expect(result.current.error).not.toContain("localhost");
    // Trip is preserved so Retry/Modify keep working.
    expect(result.current.activeTrip).toEqual({
      origin: terminalMegenagna,
      destination: terminalGarment,
    });

    await act(async () => {
      await result.current.retryPlan();
    });

    expect(result.current.status).toBe("ready");
    expect(result.current.error).toBeNull();
    expect(result.current.alternatives).toEqual(sampleAlternatives);
  });

  it("aborts in-flight requests and ignores stale responses when selections change", async () => {
    const firstDeferred = createDeferred<Response>();
    const signals: AbortSignal[] = [];

    mockFetch.mockImplementation((input, init) => {
      if (init?.signal) {
        signals.push(init.signal);
      }
      const url = String(input);
      if (url.includes(`from=${terminalMegenagna.id}`)) {
        return firstDeferred.promise;
      }
      return Promise.resolve(
        createMockResponse({
          from_terminal_id: terminalGarment.id,
          to_terminal_id: terminalMegenagna.id,
          alternatives: [sampleAlternatives[1]],
        }),
      );
    });

    const { result } = await renderHook(() => useRoutePlanning());

    let firstPromise!: Promise<void>;
    await act(async () => {
      firstPromise = result.current.planRoute({
        origin: terminalMegenagna,
        destination: terminalGarment,
      });
    });

    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);

    // Trigger a newer selection before the first completes.
    await act(async () => {
      await result.current.planRoute({
        origin: terminalGarment,
        destination: terminalMegenagna,
      });
    });

    expect(signals[0].aborted).toBe(true);
    expect(result.current.status).toBe("ready");
    expect(result.current.selectedRouteId).toBe("route-alt");

    // Late resolution from first request must not overwrite newer state.
    await act(async () => {
      firstDeferred.resolve(
        createMockResponse({
          from_terminal_id: terminalMegenagna.id,
          to_terminal_id: terminalGarment.id,
          alternatives: [sampleAlternatives[0]],
        }),
      );
      await firstPromise;
    });

    expect(result.current.status).toBe("ready");
    expect(result.current.selectedRouteId).toBe("route-alt");
    expect(result.current.alternatives).toEqual([sampleAlternatives[1]]);
  });

  it("ignores duplicate concurrent Find Routes submissions for the same trip", async () => {
    const deferred = createDeferred<Response>();
    mockFetch.mockReturnValue(deferred.promise);

    const { result } = await renderHook(() => useRoutePlanning());
    const payload: RouteSearchPayload = {
      origin: terminalMegenagna,
      destination: terminalGarment,
    };

    let p1!: Promise<void>;
    let p2!: Promise<void>;
    await act(async () => {
      p1 = result.current.planRoute(payload);
      p2 = result.current.planRoute(payload);
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);

    await act(async () => {
      deferred.resolve(
        createMockResponse({
          from_terminal_id: terminalMegenagna.id,
          to_terminal_id: terminalGarment.id,
          alternatives: sampleAlternatives,
        }),
      );
      await Promise.all([p1, p2]);
    });

    expect(result.current.status).toBe("ready");
    expect(result.current.alternatives).toEqual(sampleAlternatives);

    // After completion, a new tap executes normally.
    mockFetch.mockResolvedValueOnce(
      createMockResponse({
        from_terminal_id: terminalMegenagna.id,
        to_terminal_id: terminalGarment.id,
        alternatives: sampleAlternatives,
      }),
    );

    await act(async () => {
      await result.current.planRoute(payload);
    });

    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("exposes accurate walkingDistanceMeters for GPS and place selections in hook state", async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/terminals/near") && url.includes("lat=9.0201")) {
        return createMockResponse([nearbyMegenagna]);
      }
      if (url.includes("/terminals/near") && url.includes("lat=9.0108")) {
        return createMockResponse([nearbyMexico]);
      }
      return createMockResponse({
        from_terminal_id: nearbyMegenagna.id,
        to_terminal_id: nearbyMexico.id,
        alternatives: [sampleAlternatives[0]],
      });
    });

    const { result } = await renderHook(() => useRoutePlanning());

    await act(async () => {
      await result.current.planRoute({
        origin: gpsOrigin,
        destination: placeDestination,
      });
    });

    const expectedOriginWalk = calculateDistanceMeters(gpsOrigin, {
      latitude: 9.0205,
      longitude: 38.8012,
    });
    const expectedDestWalk = calculateDistanceMeters(placeDestination, {
      latitude: 9.0101,
      longitude: 38.7453,
    });

    expect(result.current.status).toBe("ready");
    expect(result.current.resolvedOrigin?.walkingDistanceMeters).toBeCloseTo(
      expectedOriginWalk,
      3,
    );
    expect(
      result.current.resolvedDestination?.walkingDistanceMeters,
    ).toBeCloseTo(expectedDestWalk, 3);
  });

  it("forwards AbortSignal to /terminals/near and aborts mid-resolution on selection change", async () => {
    const nearSignals: AbortSignal[] = [];
    const stalledOriginNear = createDeferred<Response>();

    mockFetch.mockImplementation((input, init) => {
      const url = String(input);
      if (url.includes("/terminals/near") && url.includes("lat=9.0201")) {
        if (init?.signal) nearSignals.push(init.signal);
        return stalledOriginNear.promise;
      }
      if (url.includes("/terminals/near") && url.includes("lat=9.0108")) {
        if (init?.signal) nearSignals.push(init.signal);
        return Promise.resolve(createMockResponse([nearbyMexico]));
      }
      if (url.includes("/routes/alternatives")) {
        return Promise.resolve(
          createMockResponse({
            from_terminal_id: terminalGarment.id,
            to_terminal_id: terminalMegenagna.id,
            alternatives: [sampleAlternatives[1]],
          }),
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const { result } = await renderHook(() => useRoutePlanning());

    let firstPromise!: Promise<void>;
    await act(async () => {
      firstPromise = result.current.planRoute({
        origin: gpsOrigin,
        destination: placeDestination,
      });
    });

    expect(nearSignals.length).toBeGreaterThanOrEqual(1);
    expect(nearSignals.every((s) => !s.aborted)).toBe(true);

    // Replace trip while /terminals/near is still pending.
    await act(async () => {
      await result.current.planRoute({
        origin: terminalGarment,
        destination: terminalMegenagna,
      });
    });

    expect(nearSignals.every((s) => s.aborted)).toBe(true);
    expect(result.current.status).toBe("ready");
    expect(result.current.resolvedOrigin?.terminal.id).toBe(terminalGarment.id);

    // Resolve stale /terminals/near late and ensure it does not corrupt active state.
    await act(async () => {
      stalledOriginNear.resolve(createMockResponse([nearbyMegenagna]));
      await firstPromise;
    });

    expect(result.current.status).toBe("ready");
    expect(result.current.resolvedOrigin?.terminal.id).toBe(terminalGarment.id);
    expect(result.current.selectedRouteId).toBe("route-alt");
  });

  it("retryPlan aborts an in-flight request, bypasses duplicate guard, and ignores stale completion", async () => {
    const firstAttempt = createDeferred<Response>();
    const secondAttempt = createDeferred<Response>();
    const signals: AbortSignal[] = [];

    mockFetch.mockImplementation((_input, init) => {
      if (init?.signal) {
        signals.push(init.signal);
      }
      return signals.length === 1 ? firstAttempt.promise : secondAttempt.promise;
    });

    const { result } = await renderHook(() => useRoutePlanning());
    const payload: RouteSearchPayload = {
      origin: terminalMegenagna,
      destination: terminalGarment,
    };

    let attempt1Promise!: Promise<void>;
    await act(async () => {
      attempt1Promise = result.current.planRoute(payload);
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(signals[0].aborted).toBe(false);

    // Calling retryPlan while attempt 1 is still pending must bypass duplicate guard and abort attempt 1.
    let retryPromise!: Promise<void>;
    await act(async () => {
      retryPromise = result.current.retryPlan();
    });

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);

    await act(async () => {
      secondAttempt.resolve(
        createMockResponse({
          from_terminal_id: terminalMegenagna.id,
          to_terminal_id: terminalGarment.id,
          alternatives: [sampleAlternatives[1]],
        }),
      );
      await retryPromise;
    });

    expect(result.current.status).toBe("ready");
    expect(result.current.selectedRouteId).toBe("route-alt");

    // Late resolution of aborted attempt 1 must not overwrite attempt 2's results.
    await act(async () => {
      firstAttempt.resolve(
        createMockResponse({
          from_terminal_id: terminalMegenagna.id,
          to_terminal_id: terminalGarment.id,
          alternatives: [sampleAlternatives[0]],
        }),
      );
      await attempt1Promise;
    });

    expect(result.current.selectedRouteId).toBe("route-alt");
    expect(result.current.alternatives).toEqual([sampleAlternatives[1]]);
  });

  it("handles GPS/place resolving to nearby terminals whose terminal pair has no route", async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/terminals/near") && url.includes("lat=9.0201")) {
        return createMockResponse([nearbyMegenagna]);
      }
      if (url.includes("/terminals/near") && url.includes("lat=9.0108")) {
        return createMockResponse([nearbyMexico]);
      }
      if (
        url.includes(
          `/routes/alternatives?from=${nearbyMegenagna.id}&to=${nearbyMexico.id}`,
        )
      ) {
        return createMockResponse("no route found between these terminals", {
          ok: false,
          status: 404,
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const { result } = await renderHook(() => useRoutePlanning());

    await act(async () => {
      await result.current.planRoute({
        origin: gpsOrigin,
        destination: placeDestination,
      });
    });

    expect(result.current.status).toBe("no_routes");
    expect(result.current.resolvedOrigin?.terminal.id).toBe(nearbyMegenagna.id);
    expect(result.current.resolvedOrigin?.walkingDistanceMeters).toBeGreaterThan(
      0,
    );
    expect(result.current.resolvedDestination?.terminal.id).toBe(
      nearbyMexico.id,
    );
    expect(result.current.alternatives).toEqual([]);
    expect(result.current.selectedRouteId).toBeNull();
    expect(result.current.error).toMatch(/no route found/i);
  });

  it("surfaces INVALID_RESPONSE error when route API returns malformed alternatives", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse({
        from_terminal_id: terminalMegenagna.id,
        to_terminal_id: terminalGarment.id,
        alternatives: [
          {
            route_id: "",
            total_travel_time_minutes: 10,
            total_estimated_wait_minutes: 0,
            total_time_minutes: 10,
            hop_count: 1,
            segments: [],
          },
        ],
      }),
    );

    const { result } = await renderHook(() => useRoutePlanning());

    await act(async () => {
      await result.current.planRoute({
        origin: terminalMegenagna,
        destination: terminalGarment,
      });
    });

    expect(result.current.status).toBe("error");
    expect(result.current.errorCode).toBe("INVALID_RESPONSE");
    expect(result.current.alternatives).toEqual([]);
    expect(result.current.selectedRouteId).toBeNull();
  });
});
