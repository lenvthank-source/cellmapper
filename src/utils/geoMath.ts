import type { MapViewport } from '../types/telecom';

const EARTH_RADIUS_M = 6_371_000;
const TO_RAD = Math.PI / 180;
const TO_DEG = 180 / Math.PI;

export interface LatLng {
  lat: number;
  lon: number;
}

export const toRadians = (degrees: number): number => degrees * TO_RAD;
export const toDegrees = (radians: number): number => radians * TO_DEG;

export function normalizeLongitude(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

/** Great-circle distance in metres. */
export function haversineDistance(a: LatLng, b: LatLng): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLon = toRadians(b.lon - a.lon);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing (true north = 0°, clockwise) from `from` to `to`. */
export function bearingDegrees(from: LatLng, to: LatLng): number {
  const phi1 = toRadians(from.lat);
  const phi2 = toRadians(to.lat);
  const dLambda = toRadians(to.lon - from.lon);
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return (toDegrees(Math.atan2(y, x)) + 360) % 360;
}

/** Point reached from `origin` by travelling `distanceM` on `bearingDeg`. */
export function destinationPoint(
  origin: LatLng,
  bearingDeg: number,
  distanceM: number,
): LatLng {
  const delta = distanceM / EARTH_RADIUS_M;
  const theta = toRadians(bearingDeg);
  const phi1 = toRadians(origin.lat);
  const lambda1 = toRadians(origin.lon);
  const phi2 = Math.asin(
    Math.sin(phi1) * Math.cos(delta) +
      Math.cos(phi1) * Math.sin(delta) * Math.cos(theta),
  );
  const lambda2 =
    lambda1 +
    Math.atan2(
      Math.sin(theta) * Math.sin(delta) * Math.cos(phi1),
      Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2),
    );
  return {
    lat: toDegrees(phi2),
    lon: normalizeLongitude(toDegrees(lambda2)),
  };
}

const COMPASS_POINTS = [
  'N',
  'NNE',
  'NE',
  'ENE',
  'E',
  'ESE',
  'SE',
  'SSE',
  'S',
  'SSW',
  'SW',
  'WSW',
  'W',
  'WNW',
  'NW',
  'NNW',
] as const;

export function compassPoint(degrees: number): string {
  const normalized = ((degrees % 360) + 360) % 360;
  return COMPASS_POINTS[Math.round(normalized / 22.5) % 16];
}

export function formatDistance(metres: number): string {
  if (!Number.isFinite(metres)) return '—';
  if (metres < 1000) return `${Math.round(metres)} m`;
  return `${(metres / 1000).toFixed(metres < 10_000 ? 2 : 1)} km`;
}

export function formatBearing(degrees: number): string {
  return `${Math.round(degrees)}° ${compassPoint(degrees)}`;
}

/**
 * Sample-weighted spherical centroid. Using unit vectors avoids the
 * longitude wrap-around problem of a plain arithmetic mean.
 */
export function weightedCentroid(
  points: Array<LatLng & { weight: number }>,
): LatLng {
  if (points.length === 0) return { lat: 0, lon: 0 };
  let x = 0;
  let y = 0;
  let z = 0;
  let total = 0;
  for (const point of points) {
    const weight = Math.max(Number.isFinite(point.weight) ? point.weight : 0, 1);
    const lat = toRadians(point.lat);
    const lon = toRadians(point.lon);
    x += weight * Math.cos(lat) * Math.cos(lon);
    y += weight * Math.cos(lat) * Math.sin(lon);
    z += weight * Math.sin(lat);
    total += weight;
  }
  if (total === 0 || (x === 0 && y === 0 && z === 0)) {
    return {
      lat: points.reduce((sum, p) => sum + p.lat, 0) / points.length,
      lon: points.reduce((sum, p) => sum + p.lon, 0) / points.length,
    };
  }
  x /= total;
  y /= total;
  z /= total;
  return {
    lat: toDegrees(Math.atan2(z, Math.sqrt(x * x + y * y))),
    lon: normalizeLongitude(toDegrees(Math.atan2(y, x))),
  };
}

/** Free-space path loss in dB, for a known carrier frequency and distance. */
export function freeSpacePathLossDb(frequencyMHz: number, distanceM: number): number {
  const distanceKm = Math.max(distanceM / 1000, 0.001);
  return 32.44 + 20 * Math.log10(Math.max(frequencyMHz, 1)) + 20 * Math.log10(distanceKm);
}

/** Clamp and validate Leaflet bounds into a usable OpenCelliD BBOX. */
export function sanitizeBounds(bounds: MapViewport): MapViewport | null {
  const { south, west, north, east } = bounds;
  if (![south, west, north, east].every(Number.isFinite)) return null;
  const s = Math.max(-90, Math.min(90, south));
  const n = Math.max(-90, Math.min(90, north));
  const w = normalizeLongitude(west);
  const e = normalizeLongitude(east);
  if (n <= s) return null;
  return {
    south: Math.round(s * 1e5) / 1e5,
    west: Math.round(w * 1e5) / 1e5,
    north: Math.round(n * 1e5) / 1e5,
    east: Math.round(e * 1e5) / 1e5,
  };
}

/** Build a smooth 120° wedge polygon in map coordinates. */
export function sectorWedgePoints(
  center: LatLng,
  azimuthDeg: number,
  radiusM: number,
  halfAngleDeg = 60,
  steps = 18,
): LatLng[] {
  const points: LatLng[] = [{ ...center }];
  for (let i = 0; i <= steps; i += 1) {
    const bearing = azimuthDeg - halfAngleDeg + (i / steps) * halfAngleDeg * 2;
    points.push(destinationPoint(center, bearing, radiusM));
  }
  points.push({ ...center });
  return points;
}

/** A sector wedge treated as geometry for overlap testing. */
export interface Wedge {
  center: LatLng;
  azimuthDeg: number;
  radiusM: number;
  halfAngleDeg?: number;
}

/** True when a point lies inside a wedge (within radius and angular span). */
export function pointInWedge(point: LatLng, wedge: Wedge): boolean {
  const half = wedge.halfAngleDeg ?? 60;
  const dist = haversineDistance(point, wedge.center);
  if (dist > wedge.radiusM) return false;
  if (dist < 1) return true;
  const bearing = bearingDegrees(wedge.center, point);
  let diff = Math.abs(bearing - wedge.azimuthDeg) % 360;
  if (diff > 180) diff = 360 - diff;
  return diff <= half;
}

/** Sample points along a wedge's arc, radial edges and centre. */
export function wedgeSamplePoints(wedge: Wedge, steps = 10): LatLng[] {
  const half = wedge.halfAngleDeg ?? 60;
  const points: LatLng[] = [{ ...wedge.center }];
  for (let i = 0; i <= steps; i += 1) {
    const bearing = wedge.azimuthDeg - half + (i / steps) * half * 2;
    points.push(destinationPoint(wedge.center, bearing, wedge.radiusM));
  }
  points.push(destinationPoint(wedge.center, wedge.azimuthDeg - half, wedge.radiusM / 2));
  points.push(destinationPoint(wedge.center, wedge.azimuthDeg + half, wedge.radiusM / 2));
  return points;
}

/** Approximate wedge-vs-wedge overlap via boundary sampling. */
export function wedgesOverlap(a: Wedge, b: Wedge): boolean {
  if (haversineDistance(a.center, b.center) > a.radiusM + b.radiusM) return false;
  for (const point of wedgeSamplePoints(a)) {
    if (pointInWedge(point, b)) return true;
  }
  for (const point of wedgeSamplePoints(b)) {
    if (pointInWedge(point, a)) return true;
  }
  return false;
}
