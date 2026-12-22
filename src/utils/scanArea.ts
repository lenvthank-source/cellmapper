import type { MapViewport } from '../types/telecom';
import { normalizeLongitude } from './geoMath';

/**
 * Credit-conscious scan geometry.
 *
 * OpenCelliD bills by BBOX area (observed rate: ~37 credits for ~2.9 km²),
 * so the app always targets one fixed 1.5 km × 1.5 km box (~2.25 km², ~30
 * credits per request) at the map centre. The box never grows with the
 * viewport. Users are asked to zoom in until the visible map is a local,
 * specific area before the box becomes searchable (green).
 */
export const SCAN_BOX_SIDE_M = 1_500;
/** The map view must be no wider/taller than this to enable scanning. */
export const MAX_VIEW_SPAN_M = 7_000;
const METRES_PER_DEG_LAT = 110_574;
/** Observed dashboard rate: ~37 credits for a ~2.9 km² request. */
export const CREDITS_PER_KM2 = 13;

export interface ScanArea {
  /** Exact BBOX that is sent to OpenCelliD. */
  box: MapViewport;
  center: { lat: number; lon: number };
  sideM: number;
  areaKm2: number;
  /** Conservative credit estimate for one request covering this box. */
  estimatedCredits: number;
  /** Current map view dimensions in metres, used for the zoom-in guard. */
  viewWidthM: number;
  viewHeightM: number;
  /**
   * True once the user has zoomed in enough that the viewport is a specific
   * local area rather than a whole city or country.
   */
  ready: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round5(value: number): number {
  return Math.round(value * 1e5) / 1e5;
}

function metresPerDegreeLon(latitude: number): number {
  return Math.max(111_320 * Math.cos((latitude * Math.PI) / 180), 1_000);
}

/** Stable key for a scan box: five decimal places is roughly 1 m. */
export function scanBoxKey(box: MapViewport): string {
  return [box.south, box.west, box.north, box.east].map((value) => value.toFixed(5)).join(',');
}

export function areaKm2(bounds: MapViewport): number {
  const widthM = (bounds.east - bounds.west) * metresPerDegreeLon((bounds.south + bounds.north) / 2);
  const heightM = (bounds.north - bounds.south) * METRES_PER_DEG_LAT;
  return Math.max(0, widthM * heightM) / 1_000_000;
}

export function estimateCredits(bounds: MapViewport): number {
  return Math.max(1, Math.ceil(areaKm2(bounds) * CREDITS_PER_KM2));
}

/**
 * Describe the scan box for the current viewport: a fixed 1.5 km square at
 * the map centre, plus whether the view itself is specific enough to search.
 */
export function describeScanArea(viewport: MapViewport): ScanArea {
  const { south, west, north, east } = viewport;
  // Leaflet reports unwrapped longitudes around the antimeridian; work out the
  // visible longitude span and midpoint without assuming west < east.
  const lonSpan = east >= west ? east - west : east + 360 - west;
  const valid = [south, west, north, east].every(Number.isFinite) && north > south && lonSpan > 0;
  const centerLat = clamp((south + north) / 2, -84, 84);
  const centerLon = normalizeLongitude(west + lonSpan / 2);

  const halfLat = SCAN_BOX_SIDE_M / 2 / METRES_PER_DEG_LAT;
  const halfLon = SCAN_BOX_SIDE_M / 2 / metresPerDegreeLon(centerLat);
  const box: MapViewport = {
    south: round5(clamp(centerLat - halfLat, -90, 90)),
    north: round5(clamp(centerLat + halfLat, -90, 90)),
    west: round5(clamp(centerLon - halfLon, -180, 180)),
    east: round5(clamp(centerLon + halfLon, -180, 180)),
  };

  const viewWidthM = Math.max(0, lonSpan) * metresPerDegreeLon(centerLat);
  const viewHeightM = Math.max(0, north - south) * METRES_PER_DEG_LAT;
  const area = areaKm2(box);

  return {
    box,
    center: { lat: round5(centerLat), lon: round5(centerLon) },
    sideM: SCAN_BOX_SIDE_M,
    areaKm2: area,
    estimatedCredits: Math.max(1, Math.ceil(area * CREDITS_PER_KM2)),
    viewWidthM,
    viewHeightM,
    ready: valid && viewWidthM <= MAX_VIEW_SPAN_M && viewHeightM <= MAX_VIEW_SPAN_M,
  };
}
