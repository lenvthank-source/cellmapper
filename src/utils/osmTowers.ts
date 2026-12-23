import type { MapViewport } from '../types/telecom';

/**
 * OpenStreetMap cell-tower overlay via the Overpass API.
 *
 * Free, keyless and CORS-enabled, but the public instances are rate-limited,
 * so results are cached per ~400 m grid cell in localStorage for a week and
 * requests are debounced by the caller. This complements OpenCelliD: OSM shows
 * mapped communication masts (often with `operator=*` tags) that community
 * cell databases may not have observed.
 */
const CACHE_STORAGE_KEY = 'cellscope.osmTowers.v1';
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_CACHED_BOXES = 30;
/** Cache grid step in degrees (~350–450 m); adjacent boxes share one entry. */
const GRID_DEG = 0.004;
/** Extra margin added around the scan box so edge masts are included. */
const BUFFER_M = 250;
const QUERY_TIMEOUT_MS = 15_000;
const MAX_ELEMENTS = 50;

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const METRES_PER_DEG_LAT = 110_574;

export interface OsmTower {
  id: string;
  lat: number;
  lon: number;
  operator?: string;
  name?: string;
  kind: string;
  mobilePhone?: string;
}

interface OsmCacheEntry {
  fetchedAt: number;
  towers: OsmTower[];
}

type OsmCache = {
  version: 1;
  boxes: Record<string, OsmCacheEntry>;
};

function emptyCache(): OsmCache {
  return { version: 1, boxes: {} };
}

function metresPerDegreeLon(latitude: number): number {
  return Math.max(111_320 * Math.cos((latitude * Math.PI) / 180), 1_000);
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

/** Expand a box by the buffer, then snap outward to the shared cache grid. */
export function snapBoxToGrid(box: MapViewport): MapViewport {
  const centerLat = (box.south + box.north) / 2;
  const latPad = BUFFER_M / METRES_PER_DEG_LAT;
  const lonPad = BUFFER_M / metresPerDegreeLon(centerLat);
  const south = box.south - latPad;
  const north = box.north + latPad;
  const west = box.west - lonPad;
  const east = box.east + lonPad;
  return {
    south: round6(Math.floor(south / GRID_DEG) * GRID_DEG),
    west: round6(Math.floor(west / GRID_DEG) * GRID_DEG),
    north: round6(Math.ceil(north / GRID_DEG) * GRID_DEG),
    east: round6(Math.ceil(east / GRID_DEG) * GRID_DEG),
  };
}

function cacheKey(box: MapViewport): string {
  return `${box.south},${box.west},${box.north},${box.east}`;
}

export function loadOsmCache(): OsmCache {
  try {
    if (typeof localStorage === 'undefined') return emptyCache();
    const raw = localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return emptyCache();
    const parsed = JSON.parse(raw) as Partial<OsmCache> | null;
    if (!parsed || parsed.version !== 1 || !parsed.boxes || typeof parsed.boxes !== 'object') {
      return emptyCache();
    }
    return { version: 1, boxes: parsed.boxes as Record<string, OsmCacheEntry> };
  } catch {
    return emptyCache();
  }
}

function persistOsmCache(cache: OsmCache): void {
  try {
    // Drop the oldest entries when the cap is exceeded.
    const entries = Object.entries(cache.boxes).sort((a, b) => b[1].fetchedAt - a[1].fetchedAt);
    const boxes: Record<string, OsmCacheEntry> = {};
    for (const [key, entry] of entries.slice(0, MAX_CACHED_BOXES)) boxes[key] = entry;
    localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify({ version: 1, boxes }));
  } catch {
    /* storage unavailable or full — the overlay simply refetches next time */
  }
}

function buildQuery(box: MapViewport): string {
  const bbox = `(${box.south},${box.west},${box.north},${box.east})`;
  return `[out:json][timeout:20];
(
  nwr["man_made"="tower"]["tower:type"="communication"]${bbox};
  nwr["man_made"="communications_tower"]${bbox};
  nwr["man_made"="mast"]["tower:communication"="yes"]${bbox};
  nwr["man_made"="tower"]["communication:mobile_phone"]${bbox};
);
out center ${MAX_ELEMENTS};`;
}

function toOsmTower(element: Record<string, unknown>): OsmTower | null {
  const type = typeof element.type === 'string' ? element.type : '';
  const id = typeof element.id === 'number' || typeof element.id === 'string' ? String(element.id) : '';
  if (!type || !id) return null;

  const lat = typeof element.lat === 'number' ? element.lat : undefined;
  const lon = typeof element.lon === 'number' ? element.lon : undefined;
  const center = element.center as { lat?: number; lon?: number } | undefined;
  const finalLat = lat ?? center?.lat;
  const finalLon = lon ?? center?.lon;
  if (typeof finalLat !== 'number' || typeof finalLon !== 'number') return null;
  if (!Number.isFinite(finalLat) || !Number.isFinite(finalLon)) return null;

  const tags = (element.tags ?? {}) as Record<string, unknown>;
  const tagString = (key: string): string | undefined => {
    const value = tags[key];
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
  };

  const towerType = tagString('tower:type');
  const made = tagString('man_made');
  const kind =
    towerType === 'communication'
      ? 'Communication tower'
      : made === 'mast'
        ? 'Communication mast'
        : made === 'communications_tower'
          ? 'Communication tower'
          : 'Tower';

  return {
    id: `${type}/${id}`,
    lat: finalLat,
    lon: finalLon,
    operator: tagString('operator'),
    name: tagString('name'),
    kind,
    mobilePhone: tagString('communication:mobile_phone'),
  };
}

async function queryOverpass(box: MapViewport, signal?: AbortSignal): Promise<OsmTower[]> {
  const query = buildQuery(box);
  let lastError: unknown = null;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), QUERY_TIMEOUT_MS);
    const abortFromExternal = () => controller.abort();
    signal?.addEventListener('abort', abortFromExternal, { once: true });

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(query),
        signal: controller.signal,
      });
      const text = await response.text();
      if (!response.ok || !text.trimStart().startsWith('{')) {
        // Public instances answer with HTML capacity/maintenance pages when busy.
        lastError = new Error(`Overpass returned a non-JSON response (HTTP ${response.status})`);
        continue;
      }
      const payload = JSON.parse(text) as { elements?: unknown[] };
      if (!Array.isArray(payload.elements)) {
        lastError = new Error('Overpass returned no elements array');
        continue;
      }
      const seen = new Set<string>();
      const towers: OsmTower[] = [];
      for (const element of payload.elements) {
        if (!element || typeof element !== 'object') continue;
        const tower = toOsmTower(element as Record<string, unknown>);
        if (!tower || seen.has(tower.id)) continue;
        seen.add(tower.id);
        towers.push(tower);
      }
      return towers;
    } catch (error) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      lastError = error;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abortFromExternal);
    }
  }

  throw lastError instanceof Error ? lastError : new Error('OSM tower overlay unavailable');
}

/**
 * Return the OSM-mapped communication towers for a scan box, using the local
 * grid cache when fresh and querying Overpass (with endpoint fallback) when
 * not.
 */
export async function fetchOsmTowersForBox(box: MapViewport, signal?: AbortSignal): Promise<OsmTower[]> {
  const snapped = snapBoxToGrid(box);
  const key = cacheKey(snapped);
  const cache = loadOsmCache();
  const cached = cache.boxes[key];
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.towers;
  }

  const towers = await queryOverpass(snapped, signal);
  const next = loadOsmCache();
  next.boxes[key] = { fetchedAt: Date.now(), towers };
  persistOsmCache(next);
  return towers;
}
