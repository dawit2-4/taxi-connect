import { calculateDistanceMeters } from "../utils/geo";

export interface Terminal {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface PlaceSuggestion {
  id: string;
  name: string;
  displayName: string;
  latitude: number;
  longitude: number;
}

export type LocationKind = "current_location" | "terminal" | "place";

export interface SelectedLocation {
  type: LocationKind;
  id: string;
  name: string;
  subtitle?: string;
  latitude: number;
  longitude: number;
}

export interface RouteSearchPayload {
  origin: SelectedLocation;
  destination: SelectedLocation;
}

export interface ResolvedTerminalEndpoint {
  selectedLocation: SelectedLocation;
  terminal: Terminal;
  walkingDistanceMeters: number;
}

export const MAX_TERMINAL_RESOLUTION_RADIUS_METERS = 3000;
export const INITIAL_TERMINAL_RESOLUTION_RADIUS_METERS = 1500;

export type TerminalResolutionErrorCode =
  | "INVALID_COORDINATES"
  | "INVALID_TERMINAL"
  | "NO_NEARBY_TERMINAL";

export class TerminalResolutionError extends Error {
  code: TerminalResolutionErrorCode;

  constructor(code: TerminalResolutionErrorCode, message: string) {
    super(message);
    this.name = "TerminalResolutionError";
    this.code = code;
  }
}

export class NoRouteFoundError extends Error {
  status: number;

  constructor(message = "No route found between these terminals.") {
    super(message);
    this.name = "NoRouteFoundError";
    this.status = 404;
  }
}

export class InvalidRouteResponseError extends Error {
  constructor(
    message = "Received an invalid route response from the server.",
  ) {
    super(message);
    this.name = "InvalidRouteResponseError";
  }
}

export interface RouteSegment {
  from_terminal_id: string;
  to_terminal_id: string;
  travel_time_minutes: number;
  estimated_wait_minutes?: number;
  queue_confidence?: number;
  /** Road path as [lng, lat] pairs; absent until the geometry seed is applied. */
  geometry?: [number, number][];
  /** Road distance in meters; absent until the geometry seed is applied. */
  distance_meters?: number;
}

export interface AlternativeRoute {
  route_id: string;
  total_travel_time_minutes: number;
  total_estimated_wait_minutes: number;
  total_time_minutes: number;
  segments: RouteSegment[];
  hop_count: number;
}

// Defaults to localhost:8080 (works with `adb reverse tcp:8080 tcp:8080`),
// or override via EXPO_PUBLIC_API_BASE_URL for LAN/device testing.
export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

export function isValidCoordinate(
  latitude: number,
  longitude: number,
): boolean {
  return (
    Number.isFinite(latitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    Number.isFinite(longitude) &&
    longitude >= -180 &&
    longitude <= 180
  );
}

function parseTerminal(item: any): Terminal | null {
  if (!item || typeof item !== "object") return null;

  let parsedLat = Number(item.latitude ?? item.lat ?? NaN);
  let parsedLon = Number(item.longitude ?? item.lon ?? NaN);

  // PostGIS WKT format: POINT(longitude latitude)
  if (typeof item.location === "string") {
    const match = item.location.match(
      /POINT\s*\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)/i,
    );
    if (match) {
      parsedLon = Number(match[1]);
      parsedLat = Number(match[2]);
    }
  }

  const id = String(item.id ?? "");
  if (id.length === 0 || !isValidCoordinate(parsedLat, parsedLon)) {
    return null;
  }

  return {
    id,
    name: String(item.name ?? "Unknown terminal"),
    latitude: parsedLat,
    longitude: parsedLon,
    createdAt: typeof item.created_at === "string" ? item.created_at : undefined,
    updatedAt: typeof item.updated_at === "string" ? item.updated_at : undefined,
  };
}

export async function fetchNearbyTerminals(
  latitude: number,
  longitude: number,
  radius = 2000,
  signal?: AbortSignal,
): Promise<Terminal[]> {
  const lat = Number(latitude);
  const lon = Number(longitude);
  const rad = Number(radius);

  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new Error(`Invalid latitude: "${latitude}".`);
  }
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
    throw new Error(`Invalid longitude: "${longitude}".`);
  }
  if (!Number.isFinite(rad) || rad <= 0) {
    throw new Error(`Invalid radius: "${radius}".`);
  }

  const params = new URLSearchParams({
    lat: lat.toFixed(6),
    lon: lon.toFixed(6),
    radius: String(Math.round(rad)),
  });
  const response = await fetch(`${API_BASE_URL}/terminals/near?${params}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });
  if (!response.ok) {
    throw new Error(`Could not load terminals (HTTP ${response.status}).`);
  }

  const data: unknown = await response.json();
  if (!Array.isArray(data)) return [];

  return data.map(parseTerminal).filter((t): t is Terminal => t !== null);
}

export async function fetchAllTerminals(
  signal?: AbortSignal,
): Promise<Terminal[]> {
  const response = await fetch(`${API_BASE_URL}/terminals`, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });
  if (!response.ok) {
    throw new Error(`Could not load terminal directory (HTTP ${response.status}).`);
  }

  const data: unknown = await response.json();
  if (!Array.isArray(data)) return [];

  return data.map(parseTerminal).filter((t): t is Terminal => t !== null);
}

/** Search OpenStreetMap/Nominatim for places in Ethiopia. */
export async function searchPlaces(
  query: string,
  signal?: AbortSignal,
): Promise<PlaceSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return [];

  const params = new URLSearchParams({
    q: trimmed,
    format: "jsonv2",
    addressdetails: "1",
    limit: "6",
    countrycodes: "et",
  });
  const response = await fetch(
    `https://nominatim.openstreetmap.org/search?${params}`,
    {
      headers: {
        Accept: "application/json",
        "Accept-Language": "en",
        "User-Agent": "TaxiConnect/1.0",
      },
      signal,
    },
  );
  if (!response.ok) {
    throw new Error(`Place search failed (HTTP ${response.status}).`);
  }
  const data: any = await response.json();
  if (!Array.isArray(data)) return [];

  return data
    .map((item: any): PlaceSuggestion => {
      const displayName = String(
        item.display_name ?? item.name ?? "Unknown place",
      );
      const name = String(item.name ?? displayName.split(",")[0]);
      return {
        id: String(item.place_id ?? `${item.lat},${item.lon}`),
        name,
        displayName,
        latitude: Number(item.lat),
        longitude: Number(item.lon),
      };
    })
    .filter((p) => isValidCoordinate(p.latitude, p.longitude));
}

export function validateRouteSelection(
  origin: SelectedLocation | null,
  destination: SelectedLocation | null,
): { valid: boolean; error: string | null } {
  if (!origin) {
    return { valid: false, error: "Select a starting location." };
  }
  if (!destination) {
    return { valid: false, error: "Select a destination." };
  }
  if (!isValidCoordinate(origin.latitude, origin.longitude)) {
    return { valid: false, error: "Origin has invalid coordinates." };
  }
  if (!isValidCoordinate(destination.latitude, destination.longitude)) {
    return { valid: false, error: "Destination has invalid coordinates." };
  }
  if (
    (origin.type === destination.type && origin.id === destination.id) ||
    calculateDistanceMeters(origin, destination) < 15
  ) {
    return {
      valid: false,
      error: "Origin and destination cannot be the same location.",
    };
  }
  return { valid: true, error: null };
}

export function buildRouteSearchPayload(
  origin: SelectedLocation,
  destination: SelectedLocation,
): RouteSearchPayload {
  return { origin, destination };
}

export async function resolveLocationToTerminal(
  location: SelectedLocation,
  options: {
    signal?: AbortSignal;
    maxRadiusMeters?: number;
  } = {},
): Promise<ResolvedTerminalEndpoint> {
  const {
    signal,
    maxRadiusMeters = MAX_TERMINAL_RESOLUTION_RADIUS_METERS,
  } = options;

  if (!isValidCoordinate(location.latitude, location.longitude)) {
    throw new TerminalResolutionError(
      "INVALID_COORDINATES",
      `"${location.name}" has invalid coordinates.`,
    );
  }

  if (location.type === "terminal") {
    if (!location.id) {
      throw new TerminalResolutionError(
        "INVALID_TERMINAL",
        `Selected terminal "${location.name}" is missing an ID.`,
      );
    }
    return {
      selectedLocation: location,
      terminal: {
        id: location.id,
        name: location.name,
        latitude: location.latitude,
        longitude: location.longitude,
      },
      walkingDistanceMeters: 0,
    };
  }

  const radii =
    maxRadiusMeters > INITIAL_TERMINAL_RESOLUTION_RADIUS_METERS
      ? [INITIAL_TERMINAL_RESOLUTION_RADIUS_METERS, maxRadiusMeters]
      : [maxRadiusMeters];

  let candidates: Terminal[] = [];
  for (const radius of radii) {
    candidates = await fetchNearbyTerminals(
      location.latitude,
      location.longitude,
      radius,
      signal,
    );
    if (candidates.length > 0) {
      break;
    }
  }

  if (candidates.length === 0) {
    const km = (maxRadiusMeters / 1000).toFixed(
      maxRadiusMeters % 1000 === 0 ? 0 : 1,
    );
    throw new TerminalResolutionError(
      "NO_NEARBY_TERMINAL",
      `No taxi terminal found within ${km} km of "${location.name}". Try selecting a terminal directly.`,
    );
  }

  // Pick the closest valid terminal by great-circle distance.
  let closest = candidates[0];
  let closestDistance = calculateDistanceMeters(location, closest);
  for (let i = 1; i < candidates.length; i++) {
    const candidate = candidates[i];
    const dist = calculateDistanceMeters(location, candidate);
    if (dist < closestDistance) {
      closest = candidate;
      closestDistance = dist;
    }
  }

  return {
    selectedLocation: location,
    terminal: closest,
    walkingDistanceMeters: closestDistance,
  };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isNonNegativeFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/**
 * Geometry is cosmetic (the map falls back to a straight line without it),
 * so unlike the strict fields above, an invalid polyline is dropped rather
 * than failing the whole route response.
 */
function parseSegmentGeometry(value: unknown): [number, number][] | undefined {
  if (!Array.isArray(value) || value.length < 2) {
    return undefined;
  }
  const points: [number, number][] = [];
  for (const point of value) {
    if (
      !Array.isArray(point) ||
      point.length !== 2 ||
      !Number.isFinite(point[0]) ||
      !Number.isFinite(point[1])
    ) {
      return undefined;
    }
    points.push([point[0], point[1]]);
  }
  return points;
}

function validateRouteSegment(
  raw: unknown,
  routeIndex: number,
  segmentIndex: number,
): RouteSegment {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new InvalidRouteResponseError(
      `Invalid segment at route[${routeIndex}].segments[${segmentIndex}].`,
    );
  }
  const seg = raw as Record<string, unknown>;
  if (
    !isNonEmptyString(seg.from_terminal_id) ||
    !isNonEmptyString(seg.to_terminal_id)
  ) {
    throw new InvalidRouteResponseError(
      `Missing terminal IDs at route[${routeIndex}].segments[${segmentIndex}].`,
    );
  }
  if (!isNonNegativeFiniteNumber(seg.travel_time_minutes)) {
    throw new InvalidRouteResponseError(
      `Invalid travel_time_minutes at route[${routeIndex}].segments[${segmentIndex}].`,
    );
  }
  if (
    seg.estimated_wait_minutes !== undefined &&
    !isNonNegativeFiniteNumber(seg.estimated_wait_minutes)
  ) {
    throw new InvalidRouteResponseError(
      `Invalid estimated_wait_minutes at route[${routeIndex}].segments[${segmentIndex}].`,
    );
  }
  if (
    seg.queue_confidence !== undefined &&
    (!isNonNegativeFiniteNumber(seg.queue_confidence) ||
      seg.queue_confidence > 1)
  ) {
    throw new InvalidRouteResponseError(
      `Invalid queue_confidence at route[${routeIndex}].segments[${segmentIndex}].`,
    );
  }

  const normalized: RouteSegment = {
    from_terminal_id: seg.from_terminal_id,
    to_terminal_id: seg.to_terminal_id,
    travel_time_minutes: seg.travel_time_minutes,
  };
  if (seg.estimated_wait_minutes !== undefined) {
    normalized.estimated_wait_minutes = seg.estimated_wait_minutes;
  }
  if (seg.queue_confidence !== undefined) {
    normalized.queue_confidence = seg.queue_confidence;
  }
  const geometry = parseSegmentGeometry(seg.geometry);
  if (geometry !== undefined) {
    normalized.geometry = geometry;
  }
  if (isNonNegativeFiniteNumber(seg.distance_meters)) {
    normalized.distance_meters = seg.distance_meters;
  }
  return normalized;
}

function validateAlternativeRoute(
  raw: unknown,
  routeIndex: number,
): AlternativeRoute {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new InvalidRouteResponseError(
      `Invalid alternative route object at alternatives[${routeIndex}].`,
    );
  }
  const alt = raw as Record<string, unknown>;
  if (!isNonEmptyString(alt.route_id)) {
    throw new InvalidRouteResponseError(
      `Invalid route_id at alternatives[${routeIndex}].`,
    );
  }
  if (
    !isNonNegativeFiniteNumber(alt.total_travel_time_minutes) ||
    !isNonNegativeFiniteNumber(alt.total_estimated_wait_minutes) ||
    !isNonNegativeFiniteNumber(alt.total_time_minutes)
  ) {
    throw new InvalidRouteResponseError(
      `Invalid timing values at alternatives[${routeIndex}].`,
    );
  }
  if (!isNonNegativeInteger(alt.hop_count)) {
    throw new InvalidRouteResponseError(
      `Invalid hop_count at alternatives[${routeIndex}].`,
    );
  }
  if (!Array.isArray(alt.segments) || alt.segments.length === 0) {
    throw new InvalidRouteResponseError(
      `Alternative route at alternatives[${routeIndex}] must have a non-empty segments array.`,
    );
  }

  const segments = alt.segments.map((seg, segIndex) =>
    validateRouteSegment(seg, routeIndex, segIndex),
  );

  return {
    route_id: alt.route_id,
    total_travel_time_minutes: alt.total_travel_time_minutes,
    total_estimated_wait_minutes: alt.total_estimated_wait_minutes,
    total_time_minutes: alt.total_time_minutes,
    hop_count: alt.hop_count,
    segments,
  };
}

export async function fetchRouteAlternatives(
  fromTerminalId: string,
  toTerminalId: string,
  signal?: AbortSignal,
): Promise<AlternativeRoute[]> {
  const params = new URLSearchParams({
    from: fromTerminalId,
    to: toTerminalId,
  });
  const response = await fetch(
    `${API_BASE_URL}/routes/alternatives?${params}`,
    {
      headers: { Accept: "application/json" },
      signal,
    },
  );
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    if (response.status === 404) {
      throw new NoRouteFoundError(
        body.trim() || "No route found between these terminals.",
      );
    }
    throw new Error(
      `Route lookup failed (HTTP ${response.status})${body ? `: ${body}` : ""}`,
    );
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new InvalidRouteResponseError(
      "Route lookup returned malformed JSON.",
    );
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new InvalidRouteResponseError(
      "Route lookup returned an unexpected response payload.",
    );
  }

  const record = data as Record<string, unknown>;
  if (
    record.from_terminal_id !== undefined &&
    !isNonEmptyString(record.from_terminal_id)
  ) {
    throw new InvalidRouteResponseError(
      "Route lookup response contained an invalid from_terminal_id.",
    );
  }
  if (
    record.to_terminal_id !== undefined &&
    !isNonEmptyString(record.to_terminal_id)
  ) {
    throw new InvalidRouteResponseError(
      "Route lookup response contained an invalid to_terminal_id.",
    );
  }

  if (record.alternatives === undefined || record.alternatives === null) {
    return [];
  }
  if (!Array.isArray(record.alternatives)) {
    throw new InvalidRouteResponseError(
      "Route lookup response contained a non-array alternatives field.",
    );
  }

  return record.alternatives.map((alt, index) =>
    validateAlternativeRoute(alt, index),
  );
}
