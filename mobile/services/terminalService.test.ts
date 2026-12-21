import {
  API_BASE_URL,
  INITIAL_TERMINAL_RESOLUTION_RADIUS_METERS,
  InvalidRouteResponseError,
  MAX_TERMINAL_RESOLUTION_RADIUS_METERS,
  NoRouteFoundError,
  SelectedLocation,
  TerminalResolutionError,
  buildRouteSearchPayload,
  fetchAllTerminals,
  fetchNearbyTerminals,
  fetchRouteAlternatives,
  resolveLocationToTerminal,
  validateRouteSelection,
} from "./terminalService";
import { jest, describe, it, expect, beforeEach, afterEach } from "@jest/globals";

const originalFetch = globalThis.fetch;
let mockFetch: jest.MockedFunction<typeof fetch>;

beforeEach(() => {
  mockFetch = jest.fn() as jest.MockedFunction<typeof fetch>;
  globalThis.fetch = mockFetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

// Helper to create a proper mock Response with text() and json() methods
function createMockResponse(data: unknown, options: { ok: boolean; status?: number } = { ok: true }): Response {
  const text = JSON.stringify(data);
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

describe("fetchRouteAlternatives", () => {
  it("constructs the correct URL and returns parsed alternatives", async () => {
    const alternatives = [
      {
        route_id: "route-1",
        total_travel_time_minutes: 15,
        total_estimated_wait_minutes: 5,
        total_time_minutes: 20,
        segments: [
          {
            from_terminal_id: "term-a",
            to_terminal_id: "term-b",
            travel_time_minutes: 8,
            estimated_wait_minutes: 3,
            queue_confidence: 0.85,
          },
          {
            from_terminal_id: "term-b",
            to_terminal_id: "term-c",
            travel_time_minutes: 7,
            estimated_wait_minutes: 2,
            queue_confidence: 0.9,
          },
        ],
        hop_count: 2,
      },
    ];

    mockFetch.mockResolvedValueOnce(createMockResponse({ alternatives }));

    const result = await fetchRouteAlternatives("term-a", "term-c");

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith(
      `${API_BASE_URL}/routes/alternatives?from=term-a&to=term-c`,
      expect.objectContaining({
        headers: { Accept: "application/json" },
      }),
    );
    expect(result).toEqual(alternatives);
    expect(result[0].hop_count).toBe(2);
    expect(result[0].segments).toHaveLength(2);
  });

  it("returns an empty array when alternatives field is missing", async () => {
    mockFetch.mockResolvedValueOnce(createMockResponse({}));

    const result = await fetchRouteAlternatives("term-a", "term-c");

    expect(result).toEqual([]);
  });

  it("throws when the response is not ok", async () => {
    mockFetch.mockResolvedValueOnce(createMockResponse({}, { ok: false, status: 500 }));

    await expect(fetchRouteAlternatives("term-a", "term-c")).rejects.toThrow(
      "Route lookup failed (HTTP 500)",
    );
  });

  it("encodes terminal IDs in the URL using URLSearchParams encoding (spaces as +)", async () => {
    mockFetch.mockResolvedValueOnce(createMockResponse({ alternatives: [] }));

    await fetchRouteAlternatives("term A", "term B");

    // URLSearchParams encodes spaces as +, not %20
    expect(mockFetch).toHaveBeenCalledWith(
      `${API_BASE_URL}/routes/alternatives?from=term+A&to=term+B`,
      expect.anything(),
    );
  });
});

describe("fetchAllTerminals", () => {
  it("parses WKT coordinates from /terminals", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse([
        {
          id: "term-1",
          name: "Megenagna",
          location: "POINT(38.7878 9.0375)",
        },
      ]),
    );

    const terminals = await fetchAllTerminals();
    expect(mockFetch).toHaveBeenCalledWith(
      `${API_BASE_URL}/terminals`,
      expect.objectContaining({ method: "GET" }),
    );
    expect(terminals).toEqual([
      {
        id: "term-1",
        name: "Megenagna",
        latitude: 9.0375,
        longitude: 38.7878,
        createdAt: undefined,
        updatedAt: undefined,
      },
    ]);
  });

  it("throws when /terminals fails", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse({}, { ok: false, status: 503 }),
    );
    await expect(fetchAllTerminals()).rejects.toThrow(
      "Could not load terminal directory (HTTP 503).",
    );
  });
});

describe("validateRouteSelection and buildRouteSearchPayload", () => {
  const origin: SelectedLocation = {
    type: "terminal",
    id: "term-1",
    name: "Megenagna",
    latitude: 9.0375,
    longitude: 38.7878,
  };
  const dest: SelectedLocation = {
    type: "terminal",
    id: "term-2",
    name: "Bole",
    latitude: 8.9667,
    longitude: 38.8,
  };

  it("rejects missing, invalid, or identical locations", () => {
    expect(validateRouteSelection(null, dest).valid).toBe(false);
    expect(validateRouteSelection(origin, null).valid).toBe(false);
    expect(
      validateRouteSelection(origin, { ...origin }).valid,
    ).toBe(false);
    expect(
      validateRouteSelection(origin, {
        ...dest,
        latitude: 95,
      }).valid,
    ).toBe(false);
  });

  it("accepts distinct valid locations and builds structured payload", () => {
    expect(validateRouteSelection(origin, dest)).toEqual({
      valid: true,
      error: null,
    });
    expect(buildRouteSearchPayload(origin, dest)).toEqual({
      origin,
      destination: dest,
    });
  });
});

describe("fetchRouteAlternatives errors and signal", () => {
  it("throws NoRouteFoundError on HTTP 404 and forwards AbortSignal", async () => {
    const controller = new AbortController();
    mockFetch.mockResolvedValueOnce(
      createMockResponse("no route found between these terminals", {
        ok: false,
        status: 404,
      }),
    );

    await expect(
      fetchRouteAlternatives("term-a", "term-b", controller.signal),
    ).rejects.toThrow(NoRouteFoundError);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [, init] = mockFetch.mock.calls[0];
    expect(init?.signal).toBe(controller.signal);
  });
});

describe("resolveLocationToTerminal", () => {
  const megenagnaWkt = {
    id: "term-megenagna",
    name: "Megenagna",
    location: "POINT(38.8012 9.0205)",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
  const boleWkt = {
    id: "term-bole",
    name: "Bole",
    location: "POINT(38.7905 8.9965)",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };

  it("resolves a terminal selection directly without hitting the network", async () => {
    const selection: SelectedLocation = {
      type: "terminal",
      id: "term-megenagna",
      name: "Megenagna",
      latitude: 9.0205,
      longitude: 38.8012,
    };

    const resolved = await resolveLocationToTerminal(selection);

    expect(mockFetch).not.toHaveBeenCalled();
    expect(resolved).toEqual({
      selectedLocation: selection,
      terminal: {
        id: "term-megenagna",
        name: "Megenagna",
        latitude: 9.0205,
        longitude: 38.8012,
      },
      walkingDistanceMeters: 0,
    });
  });

  it("rejects invalid coordinates before making any network call", async () => {
    const invalid: SelectedLocation = {
      type: "place",
      id: "place-bad",
      name: "Broken Place",
      latitude: 120,
      longitude: 38.75,
    };

    await expect(resolveLocationToTerminal(invalid)).rejects.toMatchObject({
      name: "TerminalResolutionError",
      code: "INVALID_COORDINATES",
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("picks the closest nearby terminal for current_location within initial radius", async () => {
    const gps: SelectedLocation = {
      type: "current_location",
      id: "current-location",
      name: "Current Location",
      latitude: 9.0201,
      longitude: 38.801,
    };

    // Return farther terminal first to ensure client-side closest sort is verified.
    mockFetch.mockResolvedValueOnce(
      createMockResponse([boleWkt, megenagnaWkt]),
    );

    const resolved = await resolveLocationToTerminal(gps);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][0]).toContain(
      `radius=${INITIAL_TERMINAL_RESOLUTION_RADIUS_METERS}`,
    );
    expect(resolved.selectedLocation).toEqual(gps);
    expect(resolved.terminal.id).toBe("term-megenagna");
    expect(resolved.walkingDistanceMeters).toBeGreaterThan(0);
    expect(resolved.walkingDistanceMeters).toBeLessThan(150);
  });

  it("expands search radius up to maxRadiusMeters for a place when initial radius is empty", async () => {
    const place: SelectedLocation = {
      type: "place",
      id: "place-1",
      name: "Meskel Square",
      latitude: 9.0108,
      longitude: 38.7613,
    };

    mockFetch
      .mockResolvedValueOnce(createMockResponse([]))
      .mockResolvedValueOnce(createMockResponse([boleWkt]));

    const resolved = await resolveLocationToTerminal(place);

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[0][0]).toContain(
      `radius=${INITIAL_TERMINAL_RESOLUTION_RADIUS_METERS}`,
    );
    expect(mockFetch.mock.calls[1][0]).toContain(
      `radius=${MAX_TERMINAL_RESOLUTION_RADIUS_METERS}`,
    );
    expect(resolved.selectedLocation.name).toBe("Meskel Square");
    expect(resolved.terminal.id).toBe("term-bole");
  });

  it("throws NO_NEARBY_TERMINAL instead of selecting a distant terminal when none exist within max radius", async () => {
    const farPlace: SelectedLocation = {
      type: "place",
      id: "place-far",
      name: "Adama Outskirts",
      latitude: 8.54,
      longitude: 39.27,
    };

    mockFetch
      .mockResolvedValueOnce(createMockResponse(null))
      .mockResolvedValueOnce(createMockResponse([]));

    let caught: unknown;
    try {
      await resolveLocationToTerminal(farPlace);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(TerminalResolutionError);
    expect((caught as TerminalResolutionError).code).toBe("NO_NEARBY_TERMINAL");
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});

describe("fetchNearbyTerminals AbortSignal forwarding", () => {
  it("forwards AbortSignal to fetch for /terminals/near", async () => {
    const controller = new AbortController();
    mockFetch.mockResolvedValueOnce(createMockResponse([]));

    await fetchNearbyTerminals(9.0205, 38.8012, 1500, controller.signal);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(String(url)).toContain("/terminals/near?lat=9.020500&lon=38.801200&radius=1500");
    expect(init?.signal).toBe(controller.signal);
  });
});

describe("fetchRouteAlternatives payload validation", () => {
  const validSegment = {
    from_terminal_id: "term-a",
    to_terminal_id: "term-b",
    travel_time_minutes: 12,
  };

  const validAlternative = {
    route_id: "route-1",
    total_travel_time_minutes: 12,
    total_estimated_wait_minutes: 0,
    total_time_minutes: 12,
    hop_count: 1,
    segments: [validSegment],
  };

  it("accepts valid alternatives when optional segment fields are omitted", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse({
        from_terminal_id: "term-a",
        to_terminal_id: "term-b",
        alternatives: [validAlternative],
      }),
    );

    const result = await fetchRouteAlternatives("term-a", "term-b");
    expect(result).toEqual([validAlternative]);
  });

  it("returns empty array when server returns alternatives: null", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse({
        from_terminal_id: "term-a",
        to_terminal_id: "term-b",
        alternatives: null,
      }),
    );

    await expect(fetchRouteAlternatives("term-a", "term-b")).resolves.toEqual(
      [],
    );
  });

  it.each([
    ["null JSON body", createMockResponse(null)],
    ["string primitive body", createMockResponse("oops")],
    ["numeric primitive body", createMockResponse(42)],
    ["top-level array body", createMockResponse([])],
    [
      "non-array alternatives field",
      createMockResponse({ alternatives: "invalid" }),
    ],
    [
      "invalid top-level from_terminal_id",
      createMockResponse({ from_terminal_id: "", alternatives: [] }),
    ],
  ])("throws InvalidRouteResponseError for %s", async (_label, response) => {
    mockFetch.mockResolvedValueOnce(response);

    await expect(fetchRouteAlternatives("term-a", "term-b")).rejects.toThrow(
      InvalidRouteResponseError,
    );
  });

  it("throws InvalidRouteResponseError when response.json() fails", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: jest
        .fn<() => Promise<unknown>>()
        .mockRejectedValue(new SyntaxError("Unexpected token")),
    } as unknown as Response);

    await expect(fetchRouteAlternatives("term-a", "term-b")).rejects.toThrow(
      InvalidRouteResponseError,
    );
  });

  it.each([
    ["non-object alternative", "not-an-object"],
    ["empty route_id", { ...validAlternative, route_id: "   " }],
    [
      "negative total_travel_time_minutes",
      { ...validAlternative, total_travel_time_minutes: -1 },
    ],
    [
      "NaN total_estimated_wait_minutes",
      { ...validAlternative, total_estimated_wait_minutes: Number.NaN },
    ],
    [
      "negative total_time_minutes",
      { ...validAlternative, total_time_minutes: -5 },
    ],
    ["fractional hop_count", { ...validAlternative, hop_count: 1.5 }],
    ["negative hop_count", { ...validAlternative, hop_count: -1 }],
    ["empty segments array", { ...validAlternative, segments: [] }],
    [
      "missing segment terminal ID",
      {
        ...validAlternative,
        segments: [{ ...validSegment, from_terminal_id: "" }],
      },
    ],
    [
      "negative segment travel_time_minutes",
      {
        ...validAlternative,
        segments: [{ ...validSegment, travel_time_minutes: -2 }],
      },
    ],
    [
      "negative optional estimated_wait_minutes",
      {
        ...validAlternative,
        segments: [{ ...validSegment, estimated_wait_minutes: -1 }],
      },
    ],
    [
      "out-of-range optional queue_confidence > 1",
      {
        ...validAlternative,
        segments: [{ ...validSegment, queue_confidence: 1.5 }],
      },
    ],
  ])(
    "rejects invalid alternative item (%s) with InvalidRouteResponseError",
    async (_label, badAlt) => {
      mockFetch.mockResolvedValueOnce(
        createMockResponse({ alternatives: [badAlt] }),
      );

      await expect(fetchRouteAlternatives("term-a", "term-b")).rejects.toThrow(
        InvalidRouteResponseError,
      );
    },
  );

  it("keeps valid segment geometry and distance_meters", async () => {
    const geometry: [number, number][] = [
      [38.8012, 9.0205],
      [38.78, 9.015],
      [38.7453, 9.0101],
    ];
    mockFetch.mockResolvedValueOnce(
      createMockResponse({
        alternatives: [
          {
            ...validAlternative,
            segments: [
              { ...validSegment, geometry, distance_meters: 19478 },
            ],
          },
        ],
      }),
    );

    const result = await fetchRouteAlternatives("term-a", "term-b");
    expect(result[0].segments[0].geometry).toEqual(geometry);
    expect(result[0].segments[0].distance_meters).toBe(19478);
  });

  it.each([
    ["non-array geometry", "LINESTRING(38.8 9.02, 38.7 9.01)"],
    ["single-point geometry", [[38.8012, 9.0205]]],
    ["geometry with non-numeric point", [[38.8012, 9.0205], ["x", 9.01]]],
    ["geometry with 3-value point", [[38.8012, 9.0205, 100], [38.7, 9.01]]],
    ["geometry with NaN point", [[38.8012, Number.NaN], [38.7, 9.01]]],
  ])(
    "drops invalid segment geometry (%s) without failing the route",
    async (_label, badGeometry) => {
      mockFetch.mockResolvedValueOnce(
        createMockResponse({
          alternatives: [
            {
              ...validAlternative,
              segments: [{ ...validSegment, geometry: badGeometry }],
            },
          ],
        }),
      );

      const result = await fetchRouteAlternatives("term-a", "term-b");
      expect(result[0].segments[0]).toEqual(validSegment);
      expect(result[0].segments[0].geometry).toBeUndefined();
    },
  );

  it.each([
    ["negative distance_meters", -5],
    ["NaN distance_meters", Number.NaN],
    ["string distance_meters", "19478"],
  ])(
    "drops invalid segment distance (%s) without failing the route",
    async (_label, badDistance) => {
      mockFetch.mockResolvedValueOnce(
        createMockResponse({
          alternatives: [
            {
              ...validAlternative,
              segments: [{ ...validSegment, distance_meters: badDistance }],
            },
          ],
        }),
      );

      const result = await fetchRouteAlternatives("term-a", "term-b");
      expect(result[0].segments[0]).toEqual(validSegment);
      expect(result[0].segments[0].distance_meters).toBeUndefined();
    },
  );
});
