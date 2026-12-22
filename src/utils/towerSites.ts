import type {
  PhysicalTower,
  SiteHostInfo,
  SiteOperatorGroup,
  TowerHistoryEntry,
  TowerSite,
  TowerStatus,
} from '../types/telecom';
import { RADIO_ORDER } from './towerAggregator';
import { haversineDistance } from './geoMath';
import { inferSiteHost, operatorGroupKey } from './towerCompanies';
import { getTowerStatus, towerStatusRank } from './towerStatus';

/** Operators sharing a mast are usually reported within a few tens of metres. */
const SITE_RADIUS_M = 75;
const BRAND_ORDER = ['Jio', 'Airtel', 'Vi', 'BSNL'];

function brandRank(brand: string): number {
  const index = BRAND_ORDER.indexOf(brand);
  return index === -1 ? BRAND_ORDER.length : index;
}

class DisjointSet {
  private parent: number[];

  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, index) => index);
  }

  find(index: number): number {
    let root = index;
    while (this.parent[root] !== root) root = this.parent[root];
    while (this.parent[index] !== index) {
      const next = this.parent[index];
      this.parent[index] = root;
      index = next;
    }
    return root;
  }

  union(a: number, b: number): void {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA !== rootB) this.parent[rootB] = rootA;
  }
}

function compareTowers(
  a: PhysicalTower,
  b: PhysicalTower,
  activeWindowDays: number,
  now: number,
): number {
  const rankDiff =
    towerStatusRank(getTowerStatus(a, activeWindowDays, now)) -
    towerStatusRank(getTowerStatus(b, activeWindowDays, now));
  if (rankDiff !== 0) return rankDiff;
  return (
    b.totalSamples - a.totalSamples ||
    a.operator.key.localeCompare(b.operator.key) ||
    a.id.localeCompare(b.id)
  );
}

function buildHistory(
  towers: PhysicalTower[],
  activeWindowDays: number,
  now: number,
): TowerHistoryEntry[] {
  return towers
    .map((tower) => ({
      tower,
      status: getTowerStatus(tower, activeWindowDays, now),
      latestSeenAt: tower.lastSeenAt,
    }))
    .sort((a, b) => compareTowers(a.tower, b.tower, activeWindowDays, now));
}

/**
 * Combine every tower of one operator at a site into a single inspector view.
 * A single-node operator reuses its tower's cells; a multi-node operator gets
 * its sectors concatenated with a `nodeLabel` per row so the inspector can
 * tell which eNB/gNB each cell belongs to.
 */
function combineOperatorTowers(
  siteId: string,
  key: string,
  towers: PhysicalTower[],
): PhysicalTower {
  const primary = towers[0];
  const multiNode = towers.length > 1;
  const sectors = (
    multiNode
      ? towers.flatMap((tower) => {
          const nodeLabel = `${tower.nodeKind} ${tower.nodeId.replace(/^\w+-/, '')}`;
          return tower.sectors.map((sector) => ({
            ...sector,
            id: `${tower.id}::${sector.id}`,
            nodeLabel,
          }));
        })
      : primary.sectors.slice()
  ).sort(
    (a, b) =>
      RADIO_ORDER[a.radio] - RADIO_ORDER[b.radio] ||
      b.frequencyMHz - a.frequencyMHz ||
      (a.nodeLabel ?? '').localeCompare(b.nodeLabel ?? '') ||
      a.sectorId - b.sectorId,
  );

  const rsrps = sectors.map((sector) => sector.rsrp).filter((value): value is number => value != null);
  const sinrs = sectors.map((sector) => sector.sinr).filter((value): value is number => value != null);
  const timestamps = towers
    .map((tower) => tower.lastSeenAt)
    .filter((value): value is number => value != null && Number.isFinite(value));

  return {
    ...primary,
    id: `${siteId}::${key}`,
    sectors,
    totalSamples: towers.reduce((sum, tower) => sum + tower.totalSamples, 0),
    rawRecordCount: towers.reduce((sum, tower) => sum + tower.rawRecordCount, 0),
    sources: [...new Set(towers.flatMap((tower) => tower.sources))],
    bandIds: [...new Set(sectors.map((sector) => sector.bandId))],
    radioTechs: [...new Set(sectors.map((sector) => sector.radio))].sort(
      (a, b) => RADIO_ORDER[a] - RADIO_ORDER[b],
    ),
    bestRsrp: rsrps.length ? Math.max(...rsrps) : null,
    bestSinr: sinrs.length ? Math.max(...sinrs) : null,
    lastSeenAt: timestamps.length ? Math.max(...timestamps) : null,
    staleRowCount: towers.reduce((sum, tower) => sum + tower.staleRowCount, 0),
    likelyStale: sectors.length > 0 && sectors.every((sector) => sector.likelyStale),
  };
}

/**
 * One selectable entry per distinct operator at the site, ordered active
 * first and then Jio, Airtel, Vi, BSNL, other operators, retired brands last.
 */
function buildSiteOperators(
  siteId: string,
  towers: PhysicalTower[],
  activeWindowDays: number,
  now: number,
): SiteOperatorGroup[] {
  const byKey = new Map<string, PhysicalTower[]>();
  for (const tower of towers) {
    const key = operatorGroupKey(tower.operator);
    const members = byKey.get(key);
    if (members) members.push(tower);
    else byKey.set(key, [tower]);
  }

  const groups: SiteOperatorGroup[] = [];
  for (const [key, members] of byKey) {
    members.sort((a, b) => compareTowers(a, b, activeWindowDays, now));
    const combined = combineOperatorTowers(siteId, key, members);
    groups.push({
      key,
      operator: members[0].operator,
      towers: members,
      primary: members[0],
      combined,
      status: getTowerStatus(combined, activeWindowDays, now),
      latestSeenAt: combined.lastSeenAt,
    });
  }

  return groups.sort((a, b) => {
    const rankDiff = towerStatusRank(a.status) - towerStatusRank(b.status);
    if (rankDiff !== 0) return rankDiff;
    const brandDiff = brandRank(a.operator.brand) - brandRank(b.operator.brand);
    if (brandDiff !== 0) return brandDiff;
    return b.combined.totalSamples - a.combined.totalSamples || a.key.localeCompare(b.key);
  });
}

function siteStatusFromHistory(history: TowerHistoryEntry[]): TowerStatus | 'mixed' {
  const statuses = new Set(history.map((entry) => entry.status));
  return statuses.size === 1 ? history[0].status : 'mixed';
}

function assembleSite(
  id: string,
  lat: number,
  lon: number,
  history: TowerHistoryEntry[],
  host: SiteHostInfo,
  activeWindowDays: number,
  now: number,
): TowerSite {
  const primary = history[0].tower;
  const towers = history.map((entry) => entry.tower);
  const timestamps = history
    .map((entry) => entry.latestSeenAt)
    .filter((value): value is number => value != null);

  return {
    id,
    lat,
    lon,
    towers,
    primary,
    history,
    operators: buildSiteOperators(id, towers, activeWindowDays, now),
    status: siteStatusFromHistory(history),
    latestSeenAt: timestamps.length > 0 ? Math.max(...timestamps) : null,
    host,
  };
}

/**
 * Collapse operator towers at the same physical location into sites so the map
 * can draw one multi-operator marker instead of several stacked pins.
 */
export function groupTowersIntoSites(
  towers: PhysicalTower[],
  activeWindowDays: number,
  now: number = Date.now(),
  radiusM: number = SITE_RADIUS_M,
): TowerSite[] {
  const set = new DisjointSet(towers.length);
  for (let i = 0; i < towers.length; i += 1) {
    for (let j = i + 1; j < towers.length; j += 1) {
      if (haversineDistance(towers[i], towers[j]) <= radiusM) set.union(i, j);
    }
  }

  const clusters = new Map<number, PhysicalTower[]>();
  towers.forEach((tower, index) => {
    const root = set.find(index);
    const members = clusters.get(root);
    if (members) members.push(tower);
    else clusters.set(root, [tower]);
  });

  const sites: TowerSite[] = [];
  for (const cluster of clusters.values()) {
    const history = buildHistory(cluster, activeWindowDays, now);
    const primary = history[0].tower;
    const id = `site-${primary.lat.toFixed(5)}-${primary.lon.toFixed(5)}-${primary.id}`;
    // Host inference sees every tower clustered here (including retired brands,
    // which it excludes) so operator/radio filters in the sidebar never change
    // who is reported as a tenant.
    const host = inferSiteHost(cluster);
    sites.push(assembleSite(id, primary.lat, primary.lon, history, host, activeWindowDays, now));
  }

  return sites.sort(
    (a, b) => b.primary.totalSamples - a.primary.totalSamples || a.lat - b.lat || a.lon - b.lon,
  );
}

/**
 * Re-project a site onto the subset of its towers that survive the current
 * filters. Keeps the site id, coordinates and inferred host stable while
 * recomputing primary/history/operators/status.
 */
export function projectSiteToTowers(
  site: TowerSite,
  visibleTowers: PhysicalTower[],
  activeWindowDays: number,
  now: number = Date.now(),
): TowerSite | null {
  if (visibleTowers.length === 0) return null;
  const history = buildHistory(visibleTowers, activeWindowDays, now);
  return assembleSite(site.id, site.lat, site.lon, history, site.host, activeWindowDays, now);
}
