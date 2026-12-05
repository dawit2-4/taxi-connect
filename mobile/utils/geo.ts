export interface Coordinates {
  latitude: number;
  longitude: number;
}

const EARTH_RADIUS_METERS = 6371000;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Computes great-circle distance in meters between two WGS84 coordinates.
 */
export function calculateDistanceMeters(
  from: Coordinates,
  to: Coordinates,
): number {
  const dLat = toRadians(to.latitude - from.latitude);
  const dLon = toRadians(to.longitude - from.longitude);
  const lat1 = toRadians(from.latitude);
  const lat2 = toRadians(to.latitude);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

/**
 * Formats a distance in meters into a human-readable label ("350 m" or "1.4 km").
 */
export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return "";
  if (meters < 1000) {
    return `${Math.round(meters / 10) * 10} m`;
  }
  const km = meters / 1000;
  return `${km >= 10 ? km.toFixed(0) : km.toFixed(1)} km`;
}

/**
 * Computes [west, south, east, north] bounds covering all provided coordinates,
 * with a minimum span so a single point still frames cleanly.
 */
export function computeRegionBounds(
  points: Coordinates[],
): [number, number, number, number] | null {
  if (points.length === 0) return null;

  let west = points[0].longitude;
  let east = points[0].longitude;
  let south = points[0].latitude;
  let north = points[0].latitude;

  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    if (p.longitude < west) west = p.longitude;
    if (p.longitude > east) east = p.longitude;
    if (p.latitude < south) south = p.latitude;
    if (p.latitude > north) north = p.latitude;
  }

  // Ensure a small minimum bounding span (~400m) when only one point or identical points exist.
  const minSpan = 0.004;
  if (east - west < minSpan) {
    const pad = (minSpan - (east - west)) / 2;
    west -= pad;
    east += pad;
  }
  if (north - south < minSpan) {
    const pad = (minSpan - (north - south)) / 2;
    south -= pad;
    north += pad;
  }

  return [west, south, east, north];
}
