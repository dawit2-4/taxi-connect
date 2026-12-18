import {
  InvalidQueueResponseError,
  QueueCooldownError,
  QueueNetworkError,
  QueueTerminalNotFoundError,
  QueueUnauthorizedError,
  QueueValidationError,
  fetchQueueEstimate,
  friendlyQueueValidationMessage,
  submitQueueReport,
} from "./queueService";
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

function createMockResponse(
  data: unknown,
  options: {
    ok: boolean;
    status?: number;
    headers?: Record<string, string>;
  } = { ok: true },
): Response {
  const text = typeof data === "string" ? data : JSON.stringify(data);
  return {
    ok: options.ok,
    status: options.status ?? 200,
    statusText: options.ok ? "OK" : "Error",
    headers: new Headers(options.headers ?? { "content-type": "application/json" }),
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

const reportInput = {
  from_terminal_id: "term-meg",
  to_terminal_id: "term-mex",
};

describe("submitQueueReport", () => {
  it("posts only provided fields with the bearer token and returns the id", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse({ id: "report-1" }, { ok: true, status: 201 }),
    );

    const id = await submitQueueReport(
      { ...reportInput, crowd_level: "busy", reporter_notes: "  " },
      "jwt-token",
    );

    expect(id).toBe("report-1");
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("http://localhost:8080/queue/report");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer jwt-token",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(init?.body))).toEqual({
      from_terminal_id: "term-meg",
      to_terminal_id: "term-mex",
      crowd_level: "busy",
    });
  });

  it("includes wait, queue length, and trimmed notes when provided", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse({ id: "report-2" }, { ok: true, status: 201 }),
    );

    await submitQueueReport(
      {
        ...reportInput,
        reported_wait_minutes: 0,
        reported_queue_length: 200,
        reporter_notes: "  Long line at the gate  ",
      },
      "jwt-token",
    );

    const [, init] = mockFetch.mock.calls[0];
    expect(JSON.parse(String(init?.body))).toEqual({
      from_terminal_id: "term-meg",
      to_terminal_id: "term-mex",
      reported_wait_minutes: 0,
      reported_queue_length: 200,
      reporter_notes: "Long line at the gate",
    });
  });

  it("maps 400 to QueueValidationError preserving the server message", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse(
        "invalid queue report: unsupported crowd_level",
        { ok: false, status: 400 },
      ),
    );

    const error = await submitQueueReport(reportInput, "jwt-token").catch(
      (err: unknown) => err,
    );
    expect(error).toBeInstanceOf(QueueValidationError);
    expect((error as QueueValidationError).serverMessage).toContain(
      "unsupported crowd_level",
    );
  });

  it("maps 401 and 404 to typed errors", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse("authentication required", {
        ok: false,
        status: 401,
      }),
    );
    await expect(
      submitQueueReport(reportInput, "jwt-token"),
    ).rejects.toBeInstanceOf(QueueUnauthorizedError);

    mockFetch.mockResolvedValueOnce(
      createMockResponse("origin terminal not found: terminal not found", {
        ok: false,
        status: 404,
      }),
    );
    await expect(
      submitQueueReport(reportInput, "jwt-token"),
    ).rejects.toBeInstanceOf(QueueTerminalNotFoundError);
  });

  it("parses retry_after_seconds from the 429 JSON body", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse(
        { error: "cooldown active: retry after 272 seconds", retry_after_seconds: 272 },
        { ok: false, status: 429 },
      ),
    );

    const error = await submitQueueReport(reportInput, "jwt-token").catch(
      (err: unknown) => err,
    );
    expect(error).toBeInstanceOf(QueueCooldownError);
    expect((error as QueueCooldownError).retryAfterSeconds).toBe(272);
  });

  it("falls back to the Retry-After header on 429", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse(
        { error: "cooldown active" },
        { ok: false, status: 429, headers: { "Retry-After": "180" } },
      ),
    );

    const error = await submitQueueReport(reportInput, "jwt-token").catch(
      (err: unknown) => err,
    );
    expect(error).toBeInstanceOf(QueueCooldownError);
    expect((error as QueueCooldownError).retryAfterSeconds).toBe(180);
  });

  it("maps network failures to QueueNetworkError", async () => {
    mockFetch.mockRejectedValueOnce(new TypeError("Network request failed"));
    await expect(
      submitQueueReport(reportInput, "jwt-token"),
    ).rejects.toBeInstanceOf(QueueNetworkError);
  });

  it("rejects a malformed success response", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse({ ok: true }, { ok: true, status: 201 }),
    );
    await expect(
      submitQueueReport(reportInput, "jwt-token"),
    ).rejects.toBeInstanceOf(InvalidQueueResponseError);
  });
});

describe("friendlyQueueValidationMessage", () => {
  it("maps known server strings and never returns raw text", () => {
    expect(
      friendlyQueueValidationMessage(
        "invalid queue report: unsupported crowd_level",
      ),
    ).toBe("Please choose a crowd level from the list.");
    expect(
      friendlyQueueValidationMessage(
        "invalid queue report: reported_wait_minutes must be between 0 and 90",
      ),
    ).toBe("Wait time must be between 0 and 90 minutes.");
    expect(
      friendlyQueueValidationMessage(
        "invalid queue report: reported_queue_length must be between 0 and 200",
      ),
    ).toBe("Queue length must be between 0 and 200 people.");
    expect(
      friendlyQueueValidationMessage(
        "invalid queue report: reporter_notes cannot exceed 240 characters",
      ),
    ).toBe("Notes must be 240 characters or fewer.");
    expect(
      friendlyQueueValidationMessage(
        "no directed route exists between the specified terminals",
      ),
    ).toContain("no direct minibus route");
    expect(
      friendlyQueueValidationMessage(
        "origin and destination terminals cannot be the same",
      ),
    ).toBe("Origin and destination terminals cannot be the same.");
    expect(
      friendlyQueueValidationMessage(
        "invalid queue report: crowd_level, reported_wait_minutes, or reported_queue_length is required",
      ),
    ).toBe("Add at least a crowd level, wait time, or queue length.");
    expect(friendlyQueueValidationMessage("some internal detail")).toBe(
      "Please check your report and try again.",
    );
  });
});

describe("fetchQueueEstimate", () => {
  it("fetches and validates a supported estimate without auth", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse({
        from_terminal_id: "term-meg",
        to_terminal_id: "term-mex",
        status: "supported",
        current_wait_time: 12,
        confidence_score: 0.82,
        reported_count: 5,
        distinct_reporters: 4,
        wait_report_count: 4,
        dominant_crowd_level: "busy",
        average_queue_length: 30,
        last_updated: "2026-12-18T06:00:00Z",
      }),
    );

    const estimate = await fetchQueueEstimate("term-meg", "term-mex");

    expect(estimate.status).toBe("supported");
    expect(estimate.current_wait_time).toBe(12);
    expect(estimate.dominant_crowd_level).toBe("busy");
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(
      "http://localhost:8080/queue/estimate?from=term-meg&to=term-mex",
    );
    expect(init?.headers).not.toHaveProperty("Authorization");
  });

  it("accepts the minimal no_data shape with defaulted fields", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse({
        from_terminal_id: "term-meg",
        to_terminal_id: "term-mex",
        status: "no_data",
        reported_count: 0,
        distinct_reporters: 0,
        wait_report_count: 0,
        message: "no recent wait-time data available",
      }),
    );

    const estimate = await fetchQueueEstimate("term-meg", "term-mex");
    expect(estimate.status).toBe("no_data");
    expect(estimate.current_wait_time).toBe(0);
    expect(estimate.confidence_score).toBe(0);
  });

  it("URL-encodes terminal ids", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse({
        from_terminal_id: "term A",
        to_terminal_id: "term B",
        status: "no_data",
        reported_count: 0,
        distinct_reporters: 0,
        wait_report_count: 0,
      }),
    );

    await fetchQueueEstimate("term A", "term B");
    expect(mockFetch.mock.calls[0][0]).toContain("from=term%20A&to=term%20B");
  });

  it("rejects invalid estimate shapes", async () => {
    mockFetch.mockResolvedValueOnce(
      createMockResponse({
        from_terminal_id: "term-meg",
        to_terminal_id: "term-mex",
        status: "made_up",
      }),
    );
    await expect(
      fetchQueueEstimate("term-meg", "term-mex"),
    ).rejects.toBeInstanceOf(InvalidQueueResponseError);

    mockFetch.mockResolvedValueOnce(
      createMockResponse({
        from_terminal_id: "term-meg",
        to_terminal_id: "term-mex",
        status: "supported",
        confidence_score: 1.5,
      }),
    );
    await expect(
      fetchQueueEstimate("term-meg", "term-mex"),
    ).rejects.toBeInstanceOf(InvalidQueueResponseError);
  });
});
