import type { CellRecord, MapViewport } from '../types/telecom';
import { haversineDistance } from './geoMath';
import { scanBoxKey } from './scanArea';

const CACHE_STORAGE_KEY = 'cellscope.scanCache.v1';
/** Keep enough scans to cover a city tour without risking the ~5 MB localStorage limit. */
export const MAX_CACHED_SCANS = 24;
/**
 * Treat a scan saved within ~75 m of the requested box centre as the same
 * area (the boxes then overlap by ~90%, so tiny pan jitter does not re-spend
 * credits).
 */
const CACHE_MATCH_RADIUS_M = 75;

export interface CachedScan {
  id: string;
  /** Exact BBOX that was scanned. */
  box: MapViewport;
  fetchedAt: number;
  records: CellRecord[];
  sections: number;
  emptySections: number;
  requests: number;
}

export interface NewCachedScan {
  box: MapViewport;
  fetchedAt: number;
  records: CellRecord[];
  sections: number;
  emptySections: number;
  requests: number;
}

export interface ScanCache {
  version: 1;
  activeId: string | null;
  scans: CachedScan[];
}

function emptyScanCache(): ScanCache {
  return { version: 1, activeId: null, scans: [] };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isViewport(value: unknown): value is MapViewport {
  if (!value || typeof value !== 'object') return false;
  const box = value as Record<string, unknown>;
  return (
    isFiniteNumber(box.south) &&
    isFiniteNumber(box.west) &&
    isFiniteNumber(box.north) &&
    isFiniteNumber(box.east) &&
    box.north > box.south &&
    box.east > box.west
  );
}

function isCellRecord(value: unknown): value is CellRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === 'string' &&
    isFiniteNumber(record.mcc) &&
    isFiniteNumber(record.mnc) &&
    isFiniteNumber(record.tac) &&
    isFiniteNumber(record.cellId) &&
    isFiniteNumber(record.lat) &&
    isFiniteNumber(record.lon) &&
    isFiniteNumber(record.samples) &&
    (record.radio === 'NR' || record.radio === 'LTE' || record.radio === 'UMTS' || record.radio === 'GSM') &&
    record.source === 'opencellid'
  );
}

/** Read saved scans from localStorage, dropping malformed entries. */
export function loadScanCache(): ScanCache {
  try {
    if (typeof localStorage === 'undefined') return emptyScanCache();
    const raw = localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return emptyScanCache();
    const parsed = JSON.parse(raw) as Partial<ScanCache> | null;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.scans)) return emptyScanCache();

    const byId = new Map<string, CachedScan>();
    for (const item of parsed.scans) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as Partial<CachedScan>;
      if (!isViewport(entry.box) || !isFiniteNumber(entry.fetchedAt) || !Array.isArray(entry.records)) {
        continue;
      }
      const id = scanBoxKey(entry.box);
      const scan: CachedScan = {
        id,
        box: entry.box,
        fetchedAt: entry.fetchedAt,
        records: entry.records.filter(isCellRecord),
        sections: isFiniteNumber(entry.sections) ? entry.sections : 1,
        emptySections: isFiniteNumber(entry.emptySections) ? entry.emptySections : 0,
        requests: isFiniteNumber(entry.requests) ? entry.requests : 0,
      };
      const existing = byId.get(id);
      if (!existing || scan.fetchedAt > existing.fetchedAt) byId.set(id, scan);
    }

    const scans = [...byId.values()].sort((a, b) => b.fetchedAt - a.fetchedAt).slice(0, MAX_CACHED_SCANS);
    const activeId =
      typeof parsed.activeId === 'string' && scans.some((scan) => scan.id === parsed.activeId)
        ? parsed.activeId
        : null;
    return { version: 1, activeId, scans };
  } catch {
    return emptyScanCache();
  }
}

/** Persist the cache; returns false when storage is unavailable or full. */
export function persistScanCache(cache: ScanCache): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(cache));
    return true;
  } catch {
    return false;
  }
}

export function getActiveCachedScan(cache: ScanCache): CachedScan | null {
  if (!cache.activeId) return null;
  return cache.scans.find((scan) => scan.id === cache.activeId) ?? null;
}

/**
 * Find a previously saved scan for this box: an exact match first, then the
 * closest box centre within the small jitter tolerance.
 */
export function findCachedScan(cache: ScanCache, box: MapViewport): CachedScan | null {
  const id = scanBoxKey(box);
  const exact = cache.scans.find((scan) => scan.id === id);
  if (exact) return exact;

  const centerOf = (bounds: MapViewport) => ({
    lat: (bounds.north + bounds.south) / 2,
    lon: (bounds.west + bounds.east) / 2,
  });
  const target = centerOf(box);
  let best: CachedScan | null = null;
  let bestDistance = Infinity;
  for (const scan of cache.scans) {
    const distance = haversineDistance(target, centerOf(scan.box));
    if (distance <= CACHE_MATCH_RADIUS_M && distance < bestDistance) {
      best = scan;
      bestDistance = distance;
    }
  }
  return best;
}

/** Save (or replace) a scan and mark it as the active dataset. */
export function upsertCachedScan(cache: ScanCache, input: NewCachedScan): ScanCache {
  const id = scanBoxKey(input.box);
  const entry: CachedScan = { ...input, id };
  const scans = [entry, ...cache.scans.filter((scan) => scan.id !== id)].slice(0, MAX_CACHED_SCANS);
  return { version: 1, activeId: id, scans };
}

/** Change which saved scan is active without touching the saved records. */
export function setActiveCachedScan(cache: ScanCache, id: string | null): ScanCache {
  const activeId = id && cache.scans.some((scan) => scan.id === id) ? id : null;
  return activeId === cache.activeId ? cache : { ...cache, activeId };
}
