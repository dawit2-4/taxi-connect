import { describe, expect, it } from "@jest/globals";
import {
  calculateDistanceMeters,
  computeRegionBounds,
  formatDistance,
} from "./geo";

describe("geo utilities", () => {
  it("computes realistic Haversine distance in Addis Ababa", () => {
    const megenagna = { latitude: 9.0375, longitude: 38.7878 };
    const bole = { latitude: 8.9667, longitude: 38.8 };

    const distance = calculateDistanceMeters(megenagna, bole);
    expect(distance).toBeGreaterThan(7500);
    expect(distance).toBeLessThan(8500);
  });

  it("formats short distances in meters and longer distances in kilometers", () => {
    expect(formatDistance(0)).toBe("0 m");
    expect(formatDistance(342)).toBe("340 m");
    expect(formatDistance(1460)).toBe("1.5 km");
    expect(formatDistance(12400)).toBe("12 km");
  });

  it("computes [west, south, east, north] bounds for points and single-point fallback span", () => {
    expect(computeRegionBounds([])).toBeNull();

    const single = computeRegionBounds([{ latitude: 9.03, longitude: 38.74 }]);
    expect(single).not.toBeNull();
    if (single) {
      expect(single[2] - single[0]).toBeCloseTo(0.004, 5);
      expect(single[3] - single[1]).toBeCloseTo(0.004, 5);
    }

    const multi = computeRegionBounds([
      { latitude: 9.01, longitude: 38.72 },
      { latitude: 9.05, longitude: 38.79 },
    ]);
    expect(multi).toEqual([38.72, 9.01, 38.79, 9.05]);
  });
});
