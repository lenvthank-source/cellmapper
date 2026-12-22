/** Core domain types for CellScope RF. */

export type RadioTech = 'NR' | 'LTE' | 'UMTS' | 'GSM';

export type RecordSource = 'opencellid';

export type AzimuthSource = 'inferred' | 'measured';

/** A single raw radio record, as returned by OpenCelliD. */
export interface CellRecord {
  /** Stable identity, unique per source row. */
  id: string;
  mcc: number;
  mnc: number;
  /** TAC for LTE/NR, LAC for UMTS/GSM. */
  tac: number;
  /** Raw cell identity: ECI for LTE, NCI for NR, CID for 2G/3G. */
  cellId: number;
  lat: number;
  lon: number;
  radio: RadioTech;
  samples: number;
  source: RecordSource;
  /** Extra measurements when the source provides them (absent on public API rows). */
  earfcn?: number;
  nrarfcn?: number;
  pci?: number;
  rsrp?: number;
  sinr?: number;
  /** Optional empirical azimuth from a GPS-tagged field measurement. */
  azimuthDeg?: number;
  /** Radio string as supplied by the source, e.g. "nr", "lte", "5G SA". */
  radioLabel?: string;
  /** When the cell was first added to the source database, if supplied. */
  createdAt?: number;
  /** When the cell was last observed/updated by the source, if supplied. */
  updatedAt?: number;
}

export interface OperatorInfo {
  key: string;
  mcc: number;
  mnc: number;
  name: string;
  shortName: string;
  color: string;
  circle: string;
  brand: string;
  /** True for brands that have been shut down or merged (Aircel, Uninor, etc.). */
  historical: boolean;
}

export interface BandInfo {
  id: string;
  label: string;
  radio: RadioTech;
  frequencyMHz: number;
  duplex: 'FDD' | 'TDD' | 'SDL' | 'unknown';
  channelBandwidthMHz: number;
  maxBandwidthMHz: number;
  /** True when the band was guessed from a technology string rather than an ARFCN. */
  approximate?: boolean;
}

export interface Sector {
  /** Dedupe key: node + sector id + radio + band. */
  id: string;
  /** Source tower/node label, set when an operator's multiple nodes are combined. */
  nodeLabel?: string;
  sectorId: number;
  radio: RadioTech;
  radioLabel: string;
  bandId: string;
  bandLabel: string;
  frequencyMHz: number;
  bandwidthMHz: number;
  duplex: BandInfo['duplex'];
  channel: number | null;
  channelType: 'NRARFCN' | 'EARFCN' | 'ARFCN' | null;
  pci: number | null;
  rsrp: number | null;
  sinr: number | null;
  samples: number;
  azimuthDeg: number;
  azimuthSource: AzimuthSource;
  /** Number of raw source rows merged into this sector/band. */
  rawRowCount: number;
  /** Number of those rows classified as likely stale. */
  staleRowCount: number;
  /** True when every contributing row is undated and uses retired tech for the operator. */
  likelyStale: boolean;
  /** Human-readable explanation when `likelyStale` is true. */
  staleReason?: string;
}

/** One physical mast after clustering raw radio records. */
export interface PhysicalTower {
  id: string;
  lat: number;
  lon: number;
  mcc: number;
  mnc: number;
  operator: OperatorInfo;
  tac: number;
  /** eNB / gNB identity, or a fallback cell identity for 2G/3G. */
  nodeId: string;
  nodeKind: 'gNB' | 'eNB' | 'Cell';
  sectors: Sector[];
  totalSamples: number;
  rawRecordCount: number;
  sources: RecordSource[];
  bandIds: string[];
  radioTechs: RadioTech[];
  bestRsrp: number | null;
  bestSinr: number | null;
  /** Newest source `updated`/`created` timestamp among the merged rows, if known. */
  lastSeenAt: number | null;
  /** Number of raw source rows classified as likely stale (undated + retired/implausible tech). */
  staleRowCount: number;
  /** True when every merged sector is likely stale. */
  likelyStale: boolean;
}

export type TowerStatus = 'active' | 'undated' | 'likely-stale' | 'historical';

export type SiteHostCompanyId = 'indus' | 'jio-altius' | 'bsnl' | 'unknown';

export type SiteHostConfidence = 'high' | 'medium' | 'low';

/** One distinct current operator reported at a physical site. */
export interface SiteTenant {
  key: string;
  /** Brand used to deduplicate multiple PLMNs of the same operator (e.g. Airtel 404-10 + 405-51). */
  brand: string;
  name: string;
  shortName: string;
  color: string;
}

/**
 * Passive-infrastructure host for a physical site. OpenCelliD does not publish
 * tower ownership, so a named host is an estimate inferred from the operator
 * tenancy mix (and never presented as confirmed).
 */
export interface SiteHostInfo {
  companyId: SiteHostCompanyId;
  /** Display name of the inferred host, or null when no host can be inferred. */
  name: string | null;
  source: 'inferred' | 'none';
  confidence: SiteHostConfidence | null;
  /** Distinct current operators present at the physical site (ignores sidebar filters). */
  tenants: SiteTenant[];
  /** One- or two-sentence explanation shown in the inspector. */
  reason: string;
}

/** One operator's claim on a physical site, used for the site's history list. */
export interface TowerHistoryEntry {
  tower: PhysicalTower;
  status: TowerStatus;
  latestSeenAt: number | null;
}

/**
 * All of one operator's cells at a single physical site. A real scan often
 * reports several eNB/gNB identities of the same brand on one mast (e.g. three
 * Vi rows within 75 m); they collapse into one selectable operator chip and
 * one combined inspector view.
 */
export interface SiteOperatorGroup {
  /** Stable per-site key: brand for the four main operators, otherwise PLMN. */
  key: string;
  operator: OperatorInfo;
  /** Towers of this operator at the site, best status/samples first. */
  towers: PhysicalTower[];
  /** Representative tower used for coordinates and the primary node chip. */
  primary: PhysicalTower;
  /** All sectors from this operator's towers at the site, with a stable id. */
  combined: PhysicalTower;
  status: TowerStatus;
  latestSeenAt: number | null;
}

/**
 * Several operator towers clustered at one physical location. The map draws a
 * single compact multi-logo marker for the site instead of stacking pins or a
 * large card.
 */
export interface TowerSite {
  id: string;
  lat: number;
  lon: number;
  towers: PhysicalTower[];
  primary: PhysicalTower;
  history: TowerHistoryEntry[];
  /** One entry per distinct operator, each covering all of its towers here. */
  operators: SiteOperatorGroup[];
  status: TowerStatus | 'mixed';
  latestSeenAt: number | null;
  /** Inferred passive-infrastructure host and tenancy mix. */
  host: SiteHostInfo;
}

export interface HomePin {
  lat: number;
  lon: number;
  label: string;
}

export interface MapViewport {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface TowerFilters {
  operators: Record<string, boolean>;
  radios: Record<RadioTech, boolean>;
  bands: Record<string, boolean>;
  showCones: boolean;
  showHomeLine: boolean;
  /** Only treat rows newer than this many days as active. */
  activeWindowDays: number;
  /** Reveal retired operators and towers whose last update is outside the window. */
  showHistorical: boolean;
  /** Reveal undated rows that use retired radio technology for their operator. */
  showLikelyStale: boolean;
  /** Show OpenStreetMap-mapped communication towers (Overpass overlay). */
  showOsmTowers: boolean;
}

export type ToastKind = 'success' | 'error' | 'info' | 'warning';

export interface ToastMessage {
  id: string;
  kind: ToastKind;
  title: string;
  detail?: string;
}
