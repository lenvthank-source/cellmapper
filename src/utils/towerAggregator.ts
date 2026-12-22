import {
  checkOperatorBandPlausibility,
  decodeBand,
  extractNodeInfo,
  getOperator,
  inferAzimuth,
  radioDisplayName,
} from '../data/telecomDictionary';
import type {
  CellRecord,
  OperatorInfo,
  PhysicalTower,
  RadioTech,
  Sector,
} from '../types/telecom';
import { haversineDistance, weightedCentroid } from './geoMath';

export interface AggregationOptions {
  /** gNB identifier length used for 36-bit NR cell identities. */
  gnbBits?: number;
  /** Maximum separation for the spatial part of the merge rule, in metres. */
  mergeRadiusM?: number;
}

export const RADIO_ORDER: Record<RadioTech, number> = { NR: 0, LTE: 1, UMTS: 2, GSM: 3 };

/** Union-find over records inside a single MCC/MNC/TAC bucket. */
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

function hasSourceDate(record: CellRecord): boolean {
  return (
    (record.updatedAt != null && Number.isFinite(record.updatedAt)) ||
    (record.createdAt != null && Number.isFinite(record.createdAt))
  );
}

/**
 * An undated row is flagged as likely stale when its operator/technology/band
 * combination is retired or implausible (e.g. Jio 2G/3G, Airtel/Vi 3G, or an
 * LTE/NR band the operator does not hold in India). Dated rows are left to the
 * age-window filter so a source timestamp always wins over the heuristic.
 */
function staleReasonForRecord(record: CellRecord, operator: OperatorInfo, bandId: string): string | null {
  if (hasSourceDate(record)) return null;
  const check = checkOperatorBandPlausibility(operator, record.radio, bandId);
  return check.plausible ? null : `${check.reason ?? 'Retired technology'} (undated row)`;
}

function buildSectors(records: CellRecord[], gnbBits: number, operator: OperatorInfo): Sector[] {
  const byKey = new Map<string, Sector>();

  for (const record of records) {
    const band = decodeBand(record);
    const node = extractNodeInfo(record.cellId, record.radio, gnbBits);
    const azimuth = inferAzimuth(node.sectorId, record.pci ?? null, record.azimuthDeg);
    const staleReason = staleReasonForRecord(record, operator, band.id);
    const isStale = staleReason != null;
    const channel =
      record.radio === 'NR'
        ? record.nrarfcn ?? null
        : record.radio === 'LTE'
          ? record.earfcn ?? null
          : null;
    const channelType =
      record.radio === 'NR'
        ? channel != null
          ? 'NRARFCN'
          : null
        : record.radio === 'LTE'
          ? channel != null
            ? 'EARFCN'
            : null
          : null;
    const key = `${node.sectorId}|${record.radio}|${band.id}`;
    const existing = byKey.get(key);

    if (!existing) {
      byKey.set(key, {
        id: key,
        sectorId: node.sectorId,
        radio: record.radio,
        radioLabel: record.radioLabel?.trim() || radioDisplayName(record.radio),
        bandId: band.id,
        bandLabel: band.label,
        frequencyMHz: band.frequencyMHz,
        bandwidthMHz: band.channelBandwidthMHz,
        duplex: band.duplex,
        channel,
        channelType,
        pci: record.pci ?? null,
        rsrp: record.rsrp ?? null,
        sinr: record.sinr ?? null,
        samples: Math.max(0, record.samples),
        azimuthDeg: azimuth.azimuthDeg,
        azimuthSource: azimuth.source,
        rawRowCount: 1,
        staleRowCount: isStale ? 1 : 0,
        likelyStale: isStale,
        staleReason: isStale ? staleReason ?? undefined : undefined,
      });
      continue;
    }

    existing.rawRowCount += 1;
    if (isStale) existing.staleRowCount += 1;
    existing.likelyStale = existing.staleRowCount === existing.rawRowCount;
    if (existing.likelyStale) {
      existing.staleReason ??= staleReason ?? undefined;
    } else {
      existing.staleReason = undefined;
    }

    existing.samples += Math.max(0, record.samples);
    existing.channel ??= channel;
    existing.pci ??= record.pci ?? null;
    existing.rsrp =
      record.rsrp != null && (existing.rsrp == null || record.rsrp > existing.rsrp)
        ? record.rsrp
        : existing.rsrp;
    existing.sinr =
      record.sinr != null && (existing.sinr == null || record.sinr > existing.sinr)
        ? record.sinr
        : existing.sinr;
    if (azimuth.source === 'measured') {
      existing.azimuthDeg = azimuth.azimuthDeg;
      existing.azimuthSource = 'measured';
    }
    if (existing.channelType == null && channelType != null) existing.channelType = channelType;
  }

  return [...byKey.values()].sort(
    (a, b) =>
      RADIO_ORDER[a.radio] - RADIO_ORDER[b.radio] ||
      b.frequencyMHz - a.frequencyMHz ||
      a.sectorId - b.sectorId,
  );
}

/**
 * Merge raw radio rows into physical towers.
 *
 * Records are grouped by MCC + MNC + TAC/LAC, then unioned when they share an
 * eNB/gNB identity OR are within `mergeRadiusM` (250 m by default). The
 * cluster centroid is sample-weighted; sectors are deduplicated by sector ID
 * and radio/band.
 */
export function aggregateTowers(
  records: CellRecord[],
  options: AggregationOptions = {},
): PhysicalTower[] {
  const gnbBits = options.gnbBits ?? 24;
  const radius = options.mergeRadiusM ?? 250;
  const buckets = new Map<string, CellRecord[]>();

  for (const record of records) {
    if (!Number.isFinite(record.lat) || !Number.isFinite(record.lon)) continue;
    const key = `${record.mcc}-${record.mnc}-${record.tac}`;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(record);
    else buckets.set(key, [record]);
  }

  const towers: PhysicalTower[] = [];

  for (const [key, bucket] of buckets) {
    const nodes = bucket.map((record) => extractNodeInfo(record.cellId, record.radio, gnbBits));
    const set = new DisjointSet(bucket.length);

    for (let i = 0; i < bucket.length; i += 1) {
      for (let j = i + 1; j < bucket.length; j += 1) {
        const sameNode = nodes[i].nodeId === nodes[j].nodeId;
        const nearby =
          haversineDistance(bucket[i], bucket[j]) <= radius;
        if (sameNode || nearby) set.union(i, j);
      }
    }

    const clusters = new Map<number, number[]>();
    bucket.forEach((_, index) => {
      const root = set.find(index);
      const members = clusters.get(root);
      if (members) members.push(index);
      else clusters.set(root, [index]);
    });

    let clusterIndex = 0;
    for (const memberIndices of clusters.values()) {
      const clusterRecords = memberIndices.map((index) => bucket[index]);
      const centroid = weightedCentroid(
        clusterRecords.map((record) => ({
          lat: record.lat,
          lon: record.lon,
          weight: Math.max(record.samples, 1),
        })),
      );
      const operator = getOperator(clusterRecords[0].mcc, clusterRecords[0].mnc);
      const sectors = buildSectors(clusterRecords, gnbBits, operator);
      const primaryNode =
        nodes[memberIndices.find((index) => nodes[index].nodeKind !== 'Cell') ?? memberIndices[0]];
      const totalSamples = clusterRecords.reduce((sum, record) => sum + Math.max(0, record.samples), 0);
      const bandIds = [...new Set(sectors.map((sector) => sector.bandId))];
      const radioTechs = [...new Set(sectors.map((sector) => sector.radio))].sort(
        (a, b) => RADIO_ORDER[a] - RADIO_ORDER[b],
      );
      const sourceSet = [...new Set(clusterRecords.map((record) => record.source))];
      const rsrps = sectors.map((s) => s.rsrp).filter((v): v is number => v != null);
      const sinrs = sectors.map((s) => s.sinr).filter((v): v is number => v != null);
      const timestamps = clusterRecords
        .flatMap((record) => [record.updatedAt, record.createdAt])
        .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
      const lastSeenAt = timestamps.length > 0 ? Math.max(...timestamps) : null;
      const staleRowCount = sectors.reduce((sum, sector) => sum + sector.staleRowCount, 0);

      towers.push({
        id: `${key}-${primaryNode.nodeId}-${clusterIndex++}`,
        lat: centroid.lat,
        lon: centroid.lon,
        mcc: clusterRecords[0].mcc,
        mnc: clusterRecords[0].mnc,
        operator,
        tac: clusterRecords[0].tac,
        nodeId: primaryNode.nodeId,
        nodeKind: primaryNode.nodeKind,
        sectors,
        totalSamples,
        rawRecordCount: clusterRecords.length,
        sources: sourceSet,
        bandIds,
        radioTechs,
        bestRsrp: rsrps.length ? Math.max(...rsrps) : null,
        bestSinr: sinrs.length ? Math.max(...sinrs) : null,
        lastSeenAt,
        staleRowCount,
        likelyStale: sectors.length > 0 && sectors.every((sector) => sector.likelyStale),
      });
    }
  }

  return towers;
}

/**
 * Narrow a tower to a subset of its sectors (after radio/band/staleness
 * filters) and recompute the derived totals. Returns null when nothing is left.
 */
export function projectTowerSectors(tower: PhysicalTower, sectors: Sector[]): PhysicalTower | null {
  if (sectors.length === 0) return null;
  if (sectors.length === tower.sectors.length) return tower;

  const bandIds = [...new Set(sectors.map((sector) => sector.bandId))];
  const radioTechs = [...new Set(sectors.map((sector) => sector.radio))].sort(
    (a, b) => RADIO_ORDER[a] - RADIO_ORDER[b],
  );
  const rsrps = sectors.map((s) => s.rsrp).filter((v): v is number => v != null);
  const sinrs = sectors.map((s) => s.sinr).filter((v): v is number => v != null);
  const totalSamples = sectors.reduce((sum, sector) => sum + sector.samples, 0);
  const rawRecordCount = sectors.reduce((sum, sector) => sum + sector.rawRowCount, 0);
  const staleRowCount = sectors.reduce((sum, sector) => sum + sector.staleRowCount, 0);

  return {
    ...tower,
    sectors,
    totalSamples,
    rawRecordCount,
    bandIds,
    radioTechs,
    bestRsrp: rsrps.length ? Math.max(...rsrps) : null,
    bestSinr: sinrs.length ? Math.max(...sinrs) : null,
    staleRowCount,
    likelyStale: sectors.every((sector) => sector.likelyStale),
  };
}

/** Count how many raw rows each operator contributed. */
export function countRecordsByOperator(records: CellRecord[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const record of records) {
    const key = `${record.mcc}-${record.mnc}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}
