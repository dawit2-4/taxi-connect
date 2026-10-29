import { fetchRouteAlternatives } from "./terminalService";
import { jest, describe, it, expect, beforeEach, afterEach } from "@jest/globals";

const originalFetch = globalThis.fetch;
let mockFetch: jest.Mock;

beforeEach(() => {
  mockFetch = jest.fn() as any;
  globalThis.fetch = mockFetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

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

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: jest.fn().mockResolvedValue({ alternatives }),
    } as Response);

    const result = await fetchRouteAlternatives("term-a", "term-c");

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith(
      "http://10.160.43.210.:8080/routes/alternatives?from=term-a&to=term-c",
      expect.objectContaining({
        headers: { Accept: "application/json" },
      }),
    );
    expect(result).toEqual(alternatives);
    expect(result[0].hop_count).toBe(2);
    expect(result[0].segments).toHaveLength(2);
  });

  it("returns an empty array when alternatives field is missing", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: jest.fn().mockResolvedValue({}),
    } as Response);

    const result = await fetchRouteAlternatives("term-a", "term-c");

    expect(result).toEqual([]);
  });

  it("throws when the response is not ok", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
    } as Response);

    await expect(fetchRouteAlternatives("term-a", "term-c")).rejects.toThrow(
      "HTTP error! status: 500",
    );
  });

  it("encodes terminal IDs in the URL", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: jest.fn().mockResolvedValue({ alternatives: [] }),
    } as Response);

    await fetchRouteAlternatives("term A", "term B");

    expect(mockFetch).toHaveBeenCalledWith(
      "http://10.160.43.210.:8080/routes/alternatives?from=term%20A&to=term%20B",
      expect.anything(),
    );
  });
});
