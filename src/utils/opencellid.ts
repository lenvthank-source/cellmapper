import { parseRadio } from '../data/telecomDictionary';
import type { CellRecord, MapViewport } from '../types/telecom';
import { sanitizeBounds } from './geoMath';
import { describeScanArea, SCAN_BOX_SIDE_M } from './scanArea';

const API_ENDPOINT = 'https://opencellid.org/cell/getInArea';
const SIZE_ENDPOINT = 'https://opencellid.org/cell/getInAreaSize';
const REQUEST_TIMEOUT_MS = 25_000;

/**
 * OpenCelliD bills the Area API **per returned cell** (1 credit each), not by
 * BBOX area. `getInAreaSize` pre-counts a box for a flat 2 credits, which lets
 * the app show the exact cost — and skip empty boxes entirely — before any
 * cell rows are fetched.
 */
export const CREDITS_PER_CELL = 1;
export const SIZE_CHECK_CREDITS = 2;

const MAX_CREDITS_PER_SCAN = 180;
const MAX_REQUESTS_PER_SCAN = 12;

const PAGE_SIZE = 50;
const MAX_PAGES_PER_SECTION = 3;
const MAX_SUBDIVISION_DEPTH = 2;
const REQUEST_SPACING_MS = 250;

/** Hard ceiling on cells fetched per scan (3 pages × 50 rows). */
export const MAX_SCAN_CELLS = MAX_PAGES_PER_SECTION * PAGE_SIZE;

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
  /** True while the `getInAreaSize` pre-count request is in flight. */
  counting?: boolean;
}

export interface ScanResult {
  records: CellRecord[];
  /** Exact 1.5 km × 1.5 km box that was scanned. */
  scanBox: MapViewport;
  /** Number of successfully scanned BBOX sections (normally 1). */
  sections: number;
  /** Number of successful sections that returned zero cells. */
  emptySections: number;
  /** Total API requests sent, including pagination and retries. */
  requests: number;
  /** Raw cell rows returned by the API before identifier validation. */
  rawCells: number;
  /** Credits actually billed for the fetched pages (1 credit per returned cell). */
  creditsBilled: number;
  /** True when at least one part of the scan box could not be fetched. */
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

function rounded(value: number): number {
  return Math.round(value * 1e5) / 1e5;
}

interface AreaPage {
  records: CellRecord[];
  /** Raw rows returned by OpenCelliD before identifier validation. */
  rawCount: number;
}

/** Map an OpenCelliD HTTP failure onto a user-facing ScanError. */
function httpErrorToScanError(status: number, body: string): ScanError {
  if (status === 400) {
    return new ScanError('Bounding box rejected', 'Section exceeds OpenCelliD area limit.', status);
  }
  if (status === 429) {
    return new ScanError(
      'OpenCelliD daily limit reached',
      'Your daily credit allowance is used up. Wait for the daily reset before scanning again.',
      status,
    );
  }
  if (status === 401 || status === 403) {
    return new ScanError('API key rejected', 'Check the key in the top bar and try again.', status);
  }
  return new ScanError(`OpenCelliD returned HTTP ${status}`, body.slice(0, 180) || undefined, status);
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

    if (!response.ok) throw httpErrorToScanError(response.status, text);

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

/**
 * Pre-count the cells in one BBOX via `getInAreaSize` (flat 2 credits).
 * Returns the exact number of cells OpenCelliD has for the box.
 */
async function fetchCellAreaSize(
  bounds: MapViewport,
  apiKey: string,
  externalSignal?: AbortSignal,
): Promise<number> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const abortFromExternal = () => controller.abort();
  externalSignal?.addEventListener('abort', abortFromExternal, { once: true });

  const bbox = `${bounds.south},${bounds.west},${bounds.north},${bounds.east}`;
  const url = new URL(SIZE_ENDPOINT);
  url.searchParams.set('key', apiKey.trim());
  url.searchParams.set('BBOX', bbox);
  url.searchParams.set('format', 'json');

  try {
    const response = await fetch(url.toString(), { signal: controller.signal });
    const text = await response.text();

    if (!response.ok) throw httpErrorToScanError(response.status, text);

    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new ScanError('Invalid response from OpenCelliD', 'The counter returned non-JSON data.');
    }

    if (Array.isArray(payload)) return payload.length;
    const count = (payload as { count?: unknown })?.count;
    const parsed = Number(count);
    if (Number.isFinite(parsed) && parsed >= 0) return Math.trunc(parsed);

    const message =
      payload && typeof payload === 'object' && 'error' in payload
        ? String((payload as { error: unknown }).error)
        : undefined;
    throw new ScanError('Unexpected counter response', message?.slice(0, 180));
  } catch (error) {
    if (error instanceof ScanError || isAbort(error)) throw error;
    if (error instanceof TypeError) {
      throw new ScanError('Network / CORS error', 'The browser could not reach OpenCelliD. Check your connection or CORS policy.');
    }
    throw new ScanError('Cell count failed', error instanceof Error ? error.message : String(error));
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener('abort', abortFromExternal);
  }
}

/**
 * Count the cells in the fixed scan box for the current viewport before any
 * cell rows are fetched. Costs `SIZE_CHECK_CREDITS` and lets the UI show the
 * exact scan price (1 credit per returned cell) — or skip empty boxes.
 */
export async function countCellsInArea(
  bounds: MapViewport,
  apiKey: string,
  externalSignal?: AbortSignal,
): Promise<number> {
  const cleanBounds = sanitizeBounds(bounds);
  if (!cleanBounds) throw new ScanError('Invalid map bounds', 'Zoom in a little and try again.');

  const scanArea = describeScanArea(cleanBounds);
  if (!scanArea.ready) {
    throw new ScanError(
      'Choose a specific area',
      `This view is too broad to scan. Zoom in until the scan box turns green (about ${
        SCAN_BOX_SIDE_M / 1000
      } km across). Whole cities or countries cannot be scanned in one request.`,
    );
  }
  if (!apiKey.trim()) throw new ScanError('API key required', 'Enter an OpenCelliD API key in the top bar to scan.');

  return fetchCellAreaSize(scanArea.box, apiKey, externalSignal);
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
 * Scan the fixed 1.5 km × 1.5 km box at the map centre, paginating the result.
 * If the current view is too broad (whole city / country), the scan is refused
 * before any request is sent. A rejected BBOX is subdivided; every other
 * failure is surfaced to the UI.
 */
export async function scanOpenCellIdArea(
  bounds: MapViewport,
  apiKey: string,
  externalSignal?: AbortSignal,
  onProgress?: (progress: ScanProgress) => void,
): Promise<ScanResult> {
  const cleanBounds = sanitizeBounds(bounds);
  if (!cleanBounds) throw new ScanError('Invalid map bounds', 'Zoom in a little and try again.');

  const scanArea = describeScanArea(cleanBounds);
  if (!scanArea.ready) {
    throw new ScanError(
      'Choose a specific area',
      `This view is too broad to scan. Zoom in until the scan box turns green (about ${
        SCAN_BOX_SIDE_M / 1000
      } km across). Whole cities or countries cannot be scanned in one request.`,
    );
  }
  if (!apiKey.trim()) throw new ScanError('API key required', 'Enter an OpenCelliD API key in the top bar to scan.');

  const queue = [{ section: scanArea.box, depth: 1 }];
  const records: CellRecord[] = [];
  const warnings: string[] = [];
  let sections = 0;
  let emptySections = 0;
  let rawCells = 0;
  let attempts = 0;
  let creditsBilled = 0;
  let partial = false;

  while (queue.length > 0) {
    if (externalSignal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (attempts >= MAX_REQUESTS_PER_SCAN || creditsBilled >= MAX_CREDITS_PER_SCAN) {
      partial = true;
      warnings.push(`Scan stopped at ${creditsBilled} credits to protect your daily allowance.`);
      break;
    }

    const { section, depth } = queue.shift()!;
    const tileRecords: CellRecord[] = [];
    let subdivide = false;
    let stop = false;
    let sectionOk = true;

    for (let page = 0; page < MAX_PAGES_PER_SECTION; page += 1) {
      // Billing is per returned cell, so reserve the worst-case next page
      // (50 cells) before sending the request.
      if (
        attempts >= MAX_REQUESTS_PER_SCAN ||
        creditsBilled + PAGE_SIZE * CREDITS_PER_CELL > MAX_CREDITS_PER_SCAN
      ) {
        partial = true;
        stop = true;
        break;
      }
      attempts += 1;
      try {
        const response = await fetchCellArea(section, apiKey, page * PAGE_SIZE, externalSignal);
        tileRecords.push(...response.records);
        rawCells += response.rawCount;
        creditsBilled += response.rawCount * CREDITS_PER_CELL;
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
    scanBox: scanArea.box,
    sections,
    emptySections,
    requests: attempts,
    rawCells,
    creditsBilled,
    partial,
    warnings: [...new Set(warnings)],
  };
}
