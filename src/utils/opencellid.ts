import { parseRadio } from '../data/telecomDictionary';
import type { CellRecord, MapViewport } from '../types/telecom';
import { sanitizeBounds } from './geoMath';

const API_ENDPOINT = 'https://opencellid.org/cell/getInArea';
const REQUEST_TIMEOUT_MS = 25_000;

/** OpenCelliD allows 4,000,000 m² per BBOX, but bills credits by area. */
const MAX_SCAN_BOX_SIDE_M = 1_900; // ~3.6 km² — focused and safely under the 4 km² cap
const METRES_PER_DEG_LAT = 110_574;
/** Observed dashboard rate: ~37 credits for a ~2.9 km² request. */
const CREDITS_PER_KM2 = 13;
const MAX_CREDITS_PER_SCAN = 180;
const MAX_REQUESTS_PER_SCAN = 12;

const PAGE_SIZE = 50;
const MAX_PAGES_PER_SECTION = 3;
const MAX_SUBDIVISION_DEPTH = 2;
const REQUEST_SPACING_MS = 250;

export class ScanError extends Error {
  constructor(
    message: string,
    public readonly detail?: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'ScanError';
  }
}

export interface ScanProgress {
  completed: number;
  records: number;
}

export interface ScanResult {
  records: CellRecord[];
  /** Number of successfully scanned BBOX sections (normally 1). */
  sections: number;
  /** Number of successful sections that returned zero cells. */
  emptySections: number;
  /** Total API requests sent, including pagination and retries. */
  requests: number;
  /** Raw cell rows returned by the API before identifier validation. */
  rawCells: number;
  /** Conservative estimate of credits used by this scan. */
  estimatedCredits: number;
  /** True when only a small box at the map centre was scanned. */
  focused: boolean;
  /** Fraction of the requested viewport actually covered (0–1). */
  coverage: number;
  partial: boolean;
  warnings: string[];
}

function numeric(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** OpenCelliD rows include legacy zero placeholders (e.g. `cid: 0`). Pick the first real value. */
function firstPositive(row: Record<string, unknown>, keys: string[]): number {
  for (const key of keys) {
    if (!(key in row)) continue;
    const value = numeric(row[key], Number.NaN);
    if (Number.isFinite(value) && value > 0) return value;
  }
  return 0;
}

/** Parse Unix seconds/milliseconds or an ISO date string into milliseconds. */
function parseSourceTimestamp(value: unknown): number | undefined {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return undefined;
    return value < 1e12 ? value * 1000 : value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    if (/^\d+(\.\d+)?$/.test(trimmed)) return parseSourceTimestamp(Number(trimmed));
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function toRecord(row: Record<string, unknown>, index: number): CellRecord | null {
  const mcc = numeric(row.mcc);
  const mnc = numeric(row.mnc);
  const cellId = firstPositive(row, ['cellid', 'cid', 'cell_id', 'nci', 'eci']);
  const lat = numeric(row.lat, Number.NaN);
  const lon = numeric(row.lon, Number.NaN);
  if (!mcc || !mnc || !cellId || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const radioValue = typeof row.radio === 'string' ? row.radio.trim() : '';
  const createdAt = parseSourceTimestamp(row.created ?? row.created_at);
  const updatedAt = parseSourceTimestamp(row.updated ?? row.updated_at);

  return {
    id: `opencellid-${mcc}-${mnc}-${cellId}-${index}`,
    mcc,
    mnc,
    tac: firstPositive(row, ['lac', 'tac', 'area']),
    cellId,
    lat,
    lon,
    radio: parseRadio(row.radio),
    samples: Math.max(0, numeric(row.samples, 1)),
    source: 'opencellid',
    radioLabel: radioValue || undefined,
    // The getInArea JSON currently omits created/updated even though the CSV
    // dumps include them. Parse them whenever a response does provide them;
    // otherwise both stay undefined and the row is treated as undated.
    createdAt,
    updatedAt,
  };
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function metresPerDegreeLon(latitude: number): number {
  return Math.max(111_320 * Math.cos((latitude * Math.PI) / 180), 1_000);
}

function rounded(value: number): number {
  return Math.round(value * 1e5) / 1e5;
}

function areaKm2(bounds: MapViewport): number {
  const widthM = (bounds.east - bounds.west) * metresPerDegreeLon((bounds.south + bounds.north) / 2);
  const heightM = (bounds.north - bounds.south) * METRES_PER_DEG_LAT;
  return Math.max(0, widthM * heightM) / 1_000_000;
}

function estimateCredits(bounds: MapViewport): number {
  return Math.max(1, Math.ceil(areaKm2(bounds) * CREDITS_PER_KM2));
}

interface AreaPage {
  records: CellRecord[];
  /** Raw rows returned by OpenCelliD before identifier validation. */
  rawCount: number;
}

/** Fetch one BBOX page. BBOX rejections throw a ScanError with status 400. */
async function fetchCellArea(
  bounds: MapViewport,
  apiKey: string,
  offset: number,
  externalSignal?: AbortSignal,
): Promise<AreaPage> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const abortFromExternal = () => controller.abort();
  externalSignal?.addEventListener('abort', abortFromExternal, { once: true });

  const bbox = `${bounds.south},${bounds.west},${bounds.north},${bounds.east}`;
  const url = new URL(API_ENDPOINT);
  url.searchParams.set('key', apiKey.trim());
  url.searchParams.set('BBOX', bbox);
  url.searchParams.set('limit', String(PAGE_SIZE));
  url.searchParams.set('offset', String(offset));
  url.searchParams.set('format', 'json');

  try {
    const response = await fetch(url.toString(), { signal: controller.signal });
    const text = await response.text();

    if (!response.ok) {
      const status = response.status;
      if (status === 400) {
        throw new ScanError('Bounding box rejected', 'Section exceeds OpenCelliD area limit.', status);
      }
      if (status === 429) {
        throw new ScanError(
          'OpenCelliD daily limit reached',
          'Your 1,000 credits are used up for today. Wait for the daily reset before scanning again.',
          status,
        );
      }
      if (status === 401 || status === 403) {
        throw new ScanError('API key rejected', 'Check the key in the top bar and try again.', status);
      }
      throw new ScanError(`OpenCelliD returned HTTP ${status}`, text.slice(0, 180) || undefined, status);
    }

    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new ScanError('Invalid response from OpenCelliD', 'The service returned non-JSON data.');
    }

    const rows = Array.isArray(payload)
      ? payload
      : Array.isArray((payload as { cells?: unknown })?.cells)
        ? (payload as { cells: unknown[] }).cells
        : null;
    if (!rows) {
      const message =
        payload && typeof payload === 'object' && 'error' in payload
          ? String((payload as { error: unknown }).error)
          : undefined;
      throw new ScanError('Unexpected response format', message?.slice(0, 180));
    }

    return {
      rawCount: rows.length,
      records: rows
        .filter((row): row is Record<string, unknown> => row != null && typeof row === 'object')
        .map((row, index) => toRecord(row, index))
        .filter((row): row is CellRecord => row != null),
    };
  } catch (error) {
    if (error instanceof ScanError || isAbort(error)) throw error;
    if (error instanceof TypeError) {
      throw new ScanError('Network / CORS error', 'The browser could not reach OpenCelliD. Check your connection or CORS policy.');
    }
    throw new ScanError('Scan failed', error instanceof Error ? error.message : String(error));
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener('abort', abortFromExternal);
  }
}

/** Split a rejected BBOX into four smaller quadrants. */
function splitBounds(bounds: MapViewport): MapViewport[] {
  const { south, west, north, east } = bounds;
  const midLat = (south + north) / 2;
  const midLon = (west + east) / 2;
  const splitLat = midLat > south && midLat < north;
  const splitLon = midLon > west && midLon < east;
  if (!splitLat && !splitLon) return [];

  const latRanges: Array<[number, number]> = splitLat
    ? [[south, midLat], [midLat, north]]
    : [[south, north]];
  const lonRanges: Array<[number, number]> = splitLon
    ? [[west, midLon], [midLon, east]]
    : [[west, east]];

  const tiles: MapViewport[] = [];
  for (const [s, n] of latRanges) {
    for (const [w, e] of lonRanges) {
      tiles.push({ south: rounded(s), west: rounded(w), north: rounded(n), east: rounded(e) });
    }
  }
  return tiles;
}

/**
 * Scanning the whole viewport burns OpenCelliD credits very quickly (~37
 * credits per ~3 km² request). Instead, scan one focused box at the map
 * centre and let the user pan/zoom to scan another spot.
 */
function initialSections(bounds: MapViewport): { sections: MapViewport[]; coverage: number } {
  const normalized = bounds.west > bounds.east ? { ...bounds, east: 180 } : bounds;
  const centerLat = (normalized.south + normalized.north) / 2;
  const centerLon =
    normalized.west > normalized.east
      ? (normalized.west + 180) / 2
      : (normalized.west + normalized.east) / 2;

  const halfLat = Math.min(normalized.north - normalized.south, MAX_SCAN_BOX_SIDE_M / METRES_PER_DEG_LAT) / 2;
  const halfLon =
    Math.min(normalized.east - normalized.west, MAX_SCAN_BOX_SIDE_M / metresPerDegreeLon(centerLat)) / 2;

  const section: MapViewport = {
    south: rounded(Math.max(normalized.south, centerLat - halfLat)),
    north: rounded(Math.min(normalized.north, centerLat + halfLat)),
    west: rounded(Math.max(normalized.west, centerLon - halfLon)),
    east: rounded(Math.min(normalized.east, centerLon + halfLon)),
  };
  if (section.north <= section.south || section.east <= section.west) {
    return { sections: [normalized], coverage: 1 };
  }

  const viewportArea = areaKm2(normalized);
  const coverage = viewportArea > 0 ? Math.min(1, areaKm2(section) / viewportArea) : 1;
  return { sections: [section], coverage };
}

function deduplicate(records: CellRecord[]): CellRecord[] {
  const unique = new Map<string, CellRecord>();
  for (const record of records) {
    const key = `${record.mcc}-${record.mnc}-${record.tac}-${record.cellId}`;
    const existing = unique.get(key);
    if (!existing || record.samples > existing.samples) unique.set(key, record);
  }
  return [...unique.values()];
}

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Scan a credit-conscious area around the map centre, paginating the result.
 * A rejected section is subdivided; every other failure is surfaced to the UI.
 */
export async function scanOpenCellIdArea(
  bounds: MapViewport,
  apiKey: string,
  externalSignal?: AbortSignal,
  onProgress?: (progress: ScanProgress) => void,
): Promise<ScanResult> {
  const cleanBounds = sanitizeBounds(bounds);
  if (!cleanBounds) throw new ScanError('Invalid map bounds', 'Zoom in a little and try again.');
  if (!apiKey.trim()) throw new ScanError('API key required', 'Enter an OpenCelliD API key in the top bar to scan.');

  const initial = initialSections(cleanBounds);
  const queue = initial.sections.map((section) => ({ section, depth: 1 }));
  const records: CellRecord[] = [];
  const warnings: string[] = [];
  const focused = initial.coverage < 0.999;
  let sections = 0;
  let emptySections = 0;
  let rawCells = 0;
  let attempts = 0;
  let estimatedCredits = 0;
  let partial = focused;

  while (queue.length > 0) {
    if (externalSignal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (attempts >= MAX_REQUESTS_PER_SCAN || estimatedCredits >= MAX_CREDITS_PER_SCAN) {
      partial = true;
      warnings.push(`Scan stopped at ${estimatedCredits} estimated credits to protect your daily allowance.`);
      break;
    }

    const { section, depth } = queue.shift()!;
    const tileRecords: CellRecord[] = [];
    let subdivide = false;
    let stop = false;
    let sectionOk = true;

    for (let page = 0; page < MAX_PAGES_PER_SECTION; page += 1) {
      const pageCredits = estimateCredits(section);
      if (
        attempts >= MAX_REQUESTS_PER_SCAN ||
        estimatedCredits + pageCredits > MAX_CREDITS_PER_SCAN
      ) {
        partial = true;
        stop = true;
        break;
      }
      attempts += 1;
      estimatedCredits += pageCredits;
      try {
        const response = await fetchCellArea(section, apiKey, page * PAGE_SIZE, externalSignal);
        tileRecords.push(...response.records);
        rawCells += response.rawCount;
        onProgress?.({ completed: attempts, records: records.length + tileRecords.length });
        if (response.rawCount < PAGE_SIZE) break;
        if (page + 1 < MAX_PAGES_PER_SECTION) await pause(REQUEST_SPACING_MS, externalSignal);
      } catch (error) {
        if (isAbort(error)) throw error;

        // Only an oversized BBOX is recoverable by subdividing. Every other
        // failure (bad key, quota, CORS, bad payload) must reach the UI —
        // otherwise it looks like an empty area with no cells.
        if (error instanceof ScanError && error.status === 400) {
          const canSplit =
            page === 0 &&
            depth < MAX_SUBDIVISION_DEPTH &&
            attempts + queue.length + 4 <= MAX_REQUESTS_PER_SCAN;
          if (canSplit) {
            const children = splitBounds(section);
            if (children.length > 0) {
              queue.unshift(...children.map((child) => ({ section: child, depth: depth + 1 })));
              subdivide = true;
              break;
            }
          }
          partial = true;
          sectionOk = false;
          warnings.push(`${error.message}${error.detail ? ` (${error.detail})` : ''}`);
          break;
        }

        throw error;
      }
    }

    if (subdivide) continue;
    records.push(...tileRecords);
    if (sectionOk) {
      sections += 1;
      if (tileRecords.length === 0) emptySections += 1;
    }
    if (stop) break;
    if (queue.length > 0) await pause(REQUEST_SPACING_MS, externalSignal);
  }

  return {
    records: deduplicate(records),
    sections,
    emptySections,
    requests: attempts,
    rawCells,
    estimatedCredits,
    focused,
    coverage: initial.coverage,
    partial,
    warnings: [...new Set(warnings)],
  };
}
