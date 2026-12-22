import type { PhysicalTower, TowerStatus } from '../types/telecom';

export const ACTIVE_WINDOWS = [
  { days: 180, label: '6 months' },
  { days: 365, label: '1 year' },
] as const;

const DAY_MS = 86_400_000;

/**
 * Why a tower was classified:
 * - `retired-id` comes from the PLMN embedded in the cell's MCC/MNC.
 * - `aged-update` comes from the newest source `updated`/`created` date.
 * - `retired-tech-undated` applies when there is no date at all and every band
 *   uses a technology the operator no longer runs (or never ran).
 * - `unknown-date` means the source omitted timestamps and the technology is
 *   plausible; the tower is kept visible but clearly marked undated.
 */
export type TowerStatusReason =
  | 'retired-id'
  | 'aged-update'
  | 'recent-update'
  | 'unknown-date'
  | 'retired-tech-undated';

/** Newest date wins; rows without any date fall back to tech plausibility. */
export function getTowerStatusReason(
  tower: PhysicalTower,
  activeWindowDays: number,
  now: number = Date.now(),
): TowerStatusReason {
  if (tower.operator.historical) return 'retired-id';
  if (tower.lastSeenAt != null) {
    return now - tower.lastSeenAt > activeWindowDays * DAY_MS ? 'aged-update' : 'recent-update';
  }
  if (tower.likelyStale) return 'retired-tech-undated';
  return 'unknown-date';
}

export function getTowerStatus(
  tower: PhysicalTower,
  activeWindowDays: number,
  now: number = Date.now(),
): TowerStatus {
  const reason = getTowerStatusReason(tower, activeWindowDays, now);
  if (reason === 'retired-id' || reason === 'aged-update') return 'historical';
  if (reason === 'retired-tech-undated') return 'likely-stale';
  if (reason === 'unknown-date') return 'undated';
  return 'active';
}

/** Ordering for site history/switchers: confirmed first, retired last. */
export const TOWER_STATUS_RANK: Record<TowerStatus, number> = {
  active: 0,
  undated: 1,
  'likely-stale': 2,
  historical: 3,
};

export function towerStatusRank(status: TowerStatus): number {
  return TOWER_STATUS_RANK[status];
}

/** Compact UI label for a tower status reason. */
export function describeStatusReason(reason: TowerStatusReason): string {
  switch (reason) {
    case 'retired-id':
      return 'Retired MCC/MNC';
    case 'aged-update':
      return 'Update outside window';
    case 'recent-update':
      return 'Updated in window';
    case 'unknown-date':
      return 'Date not supplied by source API';
    case 'retired-tech-undated':
      return 'Undated row uses retired technology for this operator';
  }
}

/** Compact status label used in pills, switchers and marker titles. */
export function describeTowerStatus(status: TowerStatus): string {
  switch (status) {
    case 'active':
      return 'Active';
    case 'undated':
      return 'Undated';
    case 'likely-stale':
      return 'Likely stale';
    case 'historical':
      return 'Historical';
  }
}

/** Short human-readable version of a tower's newest measurement date. */
export function formatLastSeen(timestamp: number | null, now: number = Date.now()): string {
  if (timestamp == null || !Number.isFinite(timestamp)) return 'Not supplied';
  const days = Math.floor((now - timestamp) / DAY_MS);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 30) return `${days} days ago`;
  return new Date(timestamp).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}
