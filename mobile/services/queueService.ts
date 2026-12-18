import { buildAuthorizationHeader } from "./authService";
import { API_BASE_URL } from "./terminalService";

/**
 * Queue reporting API client (Task 4).
 *
 * The backend owns all aggregation formulas and thresholds; this module only
 * shapes requests, validates response shapes, and maps HTTP failures to
 * typed errors with friendly messages. Server error text is preserved on
 * QueueValidationError for mapping, but must never be rendered raw.
 */

export type CrowdLevel = "low" | "moderate" | "busy" | "very_busy";

export const CROWD_LEVELS: CrowdLevel[] = [
  "low",
  "moderate",
  "busy",
  "very_busy",
];

export type QueueEstimateStatus =
  | "no_data"
  | "insufficient"
  | "low_confidence"
  | "supported";

export interface QueueReportRequest {
  from_terminal_id: string;
  to_terminal_id: string;
  crowd_level?: CrowdLevel;
  reported_wait_minutes?: number;
  reported_queue_length?: number;
  reporter_notes?: string;
}

export interface QueueEstimate {
  from_terminal_id: string;
  to_terminal_id: string;
  status: QueueEstimateStatus;
  current_wait_time: number;
  confidence_score: number;
  reported_count: number;
  distinct_reporters: number;
  wait_report_count: number;
  dominant_crowd_level?: CrowdLevel;
  average_queue_length?: number;
  last_updated?: string;
  message?: string;
}

export const QUEUE_LIMITS = {
  minWaitMinutes: 0,
  maxWaitMinutes: 90,
  minQueueLength: 0,
  maxQueueLength: 200,
  maxNotesLength: 240,
} as const;

export class QueueValidationError extends Error {
  /** Raw server message, kept only so the UI can map it to friendly text. */
  serverMessage: string;

  constructor(serverMessage: string) {
    super("Please check your report and try again.");
    this.name = "QueueValidationError";
    this.serverMessage = serverMessage;
  }
}

export class QueueUnauthorizedError extends Error {
  constructor(
    message = "Your session expired, please log in again.",
  ) {
    super(message);
    this.name = "QueueUnauthorizedError";
  }
}

export class QueueTerminalNotFoundError extends Error {
  constructor(
    message = "One of these terminals could not be found — please search again.",
  ) {
    super(message);
    this.name = "QueueTerminalNotFoundError";
  }
}

export class QueueCooldownError extends Error {
  retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super("You've already reported this route.");
    this.name = "QueueCooldownError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class QueueNetworkError extends Error {
  constructor(
    message = "Could not reach the server. Check your connection and try again.",
  ) {
    super(message);
    this.name = "QueueNetworkError";
  }
}

export class InvalidQueueResponseError extends Error {
  constructor(
    message = "The server returned an unexpected response. Please try again.",
  ) {
    super(message);
    this.name = "InvalidQueueResponseError";
  }
}

export class QueueServerError extends Error {
  constructor(
    message = "Something went wrong on the server. Please try again.",
  ) {
    super(message);
    this.name = "QueueServerError";
  }
}

/**
 * Map a backend validation message to friendly, field-level text. The raw
 * server string is matched, never shown.
 */
export function friendlyQueueValidationMessage(serverMessage: string): string {
  const message = serverMessage.toLowerCase();
  if (message.includes("unsupported crowd_level")) {
    return "Please choose a crowd level from the list.";
  }
  if (message.includes("reported_wait_minutes must be between")) {
    return `Wait time must be between ${QUEUE_LIMITS.minWaitMinutes} and ${QUEUE_LIMITS.maxWaitMinutes} minutes.`;
  }
  if (message.includes("reported_queue_length must be between")) {
    return `Queue length must be between ${QUEUE_LIMITS.minQueueLength} and ${QUEUE_LIMITS.maxQueueLength} people.`;
  }
  if (message.includes("reporter_notes cannot exceed")) {
    return `Notes must be ${QUEUE_LIMITS.maxNotesLength} characters or fewer.`;
  }
  if (message.includes("no directed route exists")) {
    return "There's no direct minibus route for this leg, so queue reports aren't available here.";
  }
  if (message.includes("cannot be the same")) {
    return "Origin and destination terminals cannot be the same.";
  }
  if (message.includes("is required")) {
    return "Add at least a crowd level, wait time, or queue length.";
  }
  return "Please check your report and try again.";
}

function isNetworkError(error: unknown): boolean {
  return (
    error instanceof TypeError ||
    (error instanceof Error && error.name === "AbortError")
  );
}

async function queueFetch(
  path: string,
  init: RequestInit,
): Promise<Response> {
  try {
    return await fetch(`${API_BASE_URL}${path}`, init);
  } catch (error) {
    if (isNetworkError(error)) {
      throw new QueueNetworkError();
    }
    throw error;
  }
}

async function readTextSafe(response: Response): Promise<string> {
  try {
    return (await response.text()).trim();
  } catch {
    return "";
  }
}

async function readJsonSafe(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function parseRetryAfterSeconds(
  data: unknown,
  response: Response,
): number | null {
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const value = (data as Record<string, unknown>).retry_after_seconds;
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      return Math.ceil(value);
    }
  }
  const header = response.headers?.get?.("Retry-After");
  if (header) {
    const parsed = Number(header);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.ceil(parsed);
    }
  }
  return null;
}

/**
 * Submit an authenticated queue report. Returns the new report id.
 * Anonymous submission is intentionally not supported — the backend has
 * no such path and the UI must never invent one.
 */
export async function submitQueueReport(
  input: QueueReportRequest,
  token: string,
  signal?: AbortSignal,
): Promise<string> {
  const body: Record<string, unknown> = {
    from_terminal_id: input.from_terminal_id,
    to_terminal_id: input.to_terminal_id,
  };
  if (input.crowd_level !== undefined) {
    body.crowd_level = input.crowd_level;
  }
  if (input.reported_wait_minutes !== undefined) {
    body.reported_wait_minutes = input.reported_wait_minutes;
  }
  if (input.reported_queue_length !== undefined) {
    body.reported_queue_length = input.reported_queue_length;
  }
  const notes = input.reporter_notes?.trim();
  if (notes) {
    body.reporter_notes = notes;
  }

  const response = await queueFetch("/queue/report", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...buildAuthorizationHeader(token),
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok) {
    if (response.status === 400) {
      throw new QueueValidationError(await readTextSafe(response));
    }
    if (response.status === 401) {
      throw new QueueUnauthorizedError();
    }
    if (response.status === 404) {
      throw new QueueTerminalNotFoundError();
    }
    if (response.status === 429) {
      const retryAfterSeconds = parseRetryAfterSeconds(
        await readJsonSafe(response),
        response,
      );
      if (retryAfterSeconds === null) {
        throw new InvalidQueueResponseError();
      }
      throw new QueueCooldownError(retryAfterSeconds);
    }
    throw new QueueServerError();
  }

  const data = await readJsonSafe(response);
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    typeof (data as Record<string, unknown>).id !== "string" ||
    ((data as Record<string, unknown>).id as string).trim().length === 0
  ) {
    throw new InvalidQueueResponseError();
  }
  return (data as Record<string, unknown>).id as string;
}

const ESTIMATE_STATUSES: QueueEstimateStatus[] = [
  "no_data",
  "insufficient",
  "low_confidence",
  "supported",
];

function optionalNumber(
  record: Record<string, unknown>,
  key: string,
): number {
  const value = record[key];
  if (value === undefined || value === null) {
    // The no_data response omits wait/confidence/count fields entirely.
    return 0;
  }
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new InvalidQueueResponseError();
  }
  return value;
}

function validateQueueEstimate(data: unknown): QueueEstimate {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new InvalidQueueResponseError();
  }
  const record = data as Record<string, unknown>;

  if (
    typeof record.from_terminal_id !== "string" ||
    record.from_terminal_id.trim().length === 0 ||
    typeof record.to_terminal_id !== "string" ||
    record.to_terminal_id.trim().length === 0 ||
    typeof record.status !== "string" ||
    !ESTIMATE_STATUSES.includes(record.status as QueueEstimateStatus)
  ) {
    throw new InvalidQueueResponseError();
  }

  const confidence = optionalNumber(record, "confidence_score");
  if (confidence > 1) {
    throw new InvalidQueueResponseError();
  }

  let dominantCrowdLevel: CrowdLevel | undefined;
  if (
    record.dominant_crowd_level !== undefined &&
    record.dominant_crowd_level !== null
  ) {
    if (
      typeof record.dominant_crowd_level !== "string" ||
      !CROWD_LEVELS.includes(record.dominant_crowd_level as CrowdLevel)
    ) {
      throw new InvalidQueueResponseError();
    }
    dominantCrowdLevel = record.dominant_crowd_level as CrowdLevel;
  }

  let averageQueueLength: number | undefined;
  if (
    record.average_queue_length !== undefined &&
    record.average_queue_length !== null
  ) {
    averageQueueLength = optionalNumber(record, "average_queue_length");
  }

  return {
    from_terminal_id: record.from_terminal_id as string,
    to_terminal_id: record.to_terminal_id as string,
    status: record.status as QueueEstimateStatus,
    current_wait_time: optionalNumber(record, "current_wait_time"),
    confidence_score: confidence,
    reported_count: optionalNumber(record, "reported_count"),
    distinct_reporters: optionalNumber(record, "distinct_reporters"),
    wait_report_count: optionalNumber(record, "wait_report_count"),
    dominant_crowd_level: dominantCrowdLevel,
    average_queue_length: averageQueueLength,
    last_updated:
      typeof record.last_updated === "string"
        ? record.last_updated
        : undefined,
    message:
      typeof record.message === "string" ? record.message : undefined,
  };
}

/** Fetch the aggregated queue estimate for a directed corridor. Public. */
export async function fetchQueueEstimate(
  fromTerminalId: string,
  toTerminalId: string,
  signal?: AbortSignal,
): Promise<QueueEstimate> {
  const query = `from=${encodeURIComponent(fromTerminalId)}&to=${encodeURIComponent(toTerminalId)}`;
  const response = await queueFetch(`/queue/estimate?${query}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });

  if (!response.ok) {
    if (response.status === 404) {
      throw new QueueTerminalNotFoundError();
    }
    if (response.status === 400) {
      throw new QueueValidationError(await readTextSafe(response));
    }
    throw new QueueServerError();
  }

  return validateQueueEstimate(await readJsonSafe(response));
}
