import {
  Activity,
  AlertTriangle,
  Building2,
  Crosshair,
  Info,
  Layers3,
  MapPin,
  Navigation,
  Ruler,
  Signal,
  Users,
  X,
} from 'lucide-react';
import { formatChannel, radioDisplayName } from '../data/telecomDictionary';
import type {
  HomePin,
  SiteHostInfo,
  SiteOperatorGroup,
  TowerSite,
  TowerStatus,
} from '../types/telecom';
import {
  bearingDegrees,
  compassPoint,
  formatBearing,
  formatDistance,
  freeSpacePathLossDb,
  haversineDistance,
} from '../utils/geoMath';
import { describeHostConfidence } from '../utils/towerCompanies';
import {
  describeStatusReason,
  describeTowerStatus,
  formatLastSeen,
  getTowerStatus,
  getTowerStatusReason,
} from '../utils/towerStatus';
import { OperatorLogo } from './OperatorLogo';

interface TowerInspectorProps {
  site: TowerSite;
  operatorGroup: SiteOperatorGroup;
  activeWindowDays: number;
  homePin: HomePin | null;
  showCones: boolean;
  showHomeLine: boolean;
  onToggleCones: () => void;
  onToggleHomeLine: () => void;
  onSelectOperator: (operatorKey: string) => void;
  onClose: () => void;
  onFocus: () => void;
}

function Stat({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-wash/[0.03] px-3 py-2">
      <div className="truncate text-[10px] font-semibold uppercase tracking-wider text-tertiary">{label}</div>
      <div className={`mt-1 truncate text-[13px] text-primary ${mono ? 'font-mono' : 'font-semibold'}`} title={value}>
        {value}
      </div>
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  hint?: string;
}) {
  return (
    <button
      type="button"
      onClick={onChange}
      className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left transition hover:bg-wash/5"
    >
      <span>
        <span className="block text-xs font-medium text-secondary">{label}</span>
        {hint && <span className="block text-[10px] text-tertiary">{hint}</span>}
      </span>
      <span
        className={`relative h-5 w-9 shrink-0 rounded-full transition ${checked ? 'bg-sky-500' : 'bg-line2'}`}
        aria-hidden="true"
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`}
        />
      </span>
    </button>
  );
}

const STATUS_PILL: Record<TowerStatus, string> = {
  active: 'bg-emerald-500/15 text-emerald-500',
  undated: 'bg-wash/10 text-secondary',
  'likely-stale': 'bg-orange-500/15 text-orange-500',
  historical: 'bg-amber-500/15 text-amber-500',
};

function StatusPill({ status, reason }: { status: TowerStatus; reason: string }) {
  return (
    <span
      title={reason}
      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_PILL[status]}`}
    >
      {describeTowerStatus(status)}
    </span>
  );
}

/**
 * Compact switcher: just logo + name buttons for the distinct operators on
 * this mast. A brand with several eNB/gNB identities is one button (×N), and
 * all of its cells are combined in the inspector instead of dumping every
 * operator's cells into one list.
 */
function OperatorSwitcher({
  site,
  selectedOperatorKey,
  activeWindowDays,
  onSelectOperator,
}: {
  site: TowerSite;
  selectedOperatorKey: string;
  activeWindowDays: number;
  onSelectOperator: (operatorKey: string) => void;
}) {
  if (site.operators.length <= 1) return null;

  return (
    <section aria-label="Operators on this mast">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-secondary">
          <Users size={14} className="text-accent-text" /> Operators on this mast
        </h3>
        <span className="text-[10px] text-tertiary">Tap to switch operator</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {site.operators.map((group) => {
          const selected = group.key === selectedOperatorKey;
          const reason = describeStatusReason(getTowerStatusReason(group.combined, activeWindowDays));
          const nodeNote = group.towers.length > 1 ? ` · ${group.towers.length} nodes` : '';
          const dotClass =
            group.status === 'likely-stale'
              ? 'bg-orange-500'
              : group.status === 'historical'
                ? 'bg-amber-500'
                : 'bg-slate-400';
          return (
            <button
              key={group.key}
              type="button"
              onClick={() => onSelectOperator(group.key)}
              aria-pressed={selected}
              title={`${group.operator.name} · ${describeTowerStatus(group.status)}${nodeNote} — ${reason}`}
              style={selected ? { boxShadow: `inset 3px 0 0 ${group.operator.color}` } : undefined}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition ${
                selected
                  ? 'border-accent bg-accent/10 text-primary'
                  : 'border-line bg-raised/50 text-secondary hover:border-accent/40 hover:bg-wash/5 hover:text-primary'
              }`}
            >
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded bg-white p-0.5">
                <OperatorLogo shortName={group.operator.shortName} size={14} />
              </span>
              <span>{group.operator.shortName}</span>
              {group.towers.length > 1 && (
                <span className="text-[9px] font-bold text-tertiary">×{group.towers.length}</span>
              )}
              {group.status !== 'active' && (
                <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} aria-hidden="true" />
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Tower host card. OpenCelliD never supplies ownership, so every named host
 * carries an "Estimated" badge, a confidence level and an explicit caveat.
 */
function HostCard({ host }: { host: SiteHostInfo }) {
  const inferred = host.source === 'inferred' && host.name != null;

  return (
    <section className="rounded-xl border border-line bg-wash/[0.02] p-3.5" aria-label="Tower host and tenants">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-secondary">
          <Building2 size={14} className="text-accent-text" /> Tower host &amp; tenants
        </h3>
        <span
          title={
            inferred
              ? `Inferred from operator tenancy (${describeHostConfidence(host.confidence).toLowerCase()}). Not a confirmed ownership record.`
              : 'Not enough tenancy information to infer a host.'
          }
          className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide ${
            inferred ? 'bg-amber-500/15 text-amber-500' : 'bg-wash/10 text-tertiary'
          }`}
        >
          {inferred ? `Estimated · ${host.confidence ?? 'low'}` : 'Not identified'}
        </span>
      </div>

      <div className="mt-2.5 flex items-start gap-3">
        <div
          className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${
            inferred ? 'bg-amber-500/10 text-amber-500' : 'bg-raised text-tertiary'
          }`}
        >
          <Building2 size={17} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h4 className="text-sm font-bold leading-tight text-primary">
              {host.name ?? 'Host not identifiable'}
            </h4>
            {inferred && (
              <span className="text-[10px] text-tertiary">{describeHostConfidence(host.confidence)}</span>
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] text-tertiary">
              {host.tenants.length === 1 ? 'Tenant:' : 'Tenants:'}
            </span>
            {host.tenants.map((tenant) => (
              <span
                key={tenant.key}
                className="inline-flex items-center gap-1 rounded-md border border-line bg-raised/70 py-0.5 pl-1 pr-1.5 text-[10px] font-semibold text-secondary"
              >
                <span className="grid h-4 w-4 place-items-center rounded bg-white p-0.5">
                  <OperatorLogo shortName={tenant.shortName} size={11} />
                </span>
                {tenant.shortName}
              </span>
            ))}
          </div>
        </div>
      </div>

      <p className="mt-2.5 text-[10px] leading-snug text-secondary">{host.reason}</p>
      <p className="mt-2 flex items-start gap-1.5 border-t border-line pt-2 text-[10px] leading-snug text-amber-500">
        <Info size={11} className="mt-px shrink-0" />
        <span>
          {inferred
            ? 'OpenCelliD does not publish tower ownership. This host is inferred from the operators present and is not confirmed.'
            : 'OpenCelliD does not publish tower ownership, and the operator mix here was not enough to name a host.'}
        </span>
      </p>
    </section>
  );
}

export function TowerInspector({
  site,
  operatorGroup,
  activeWindowDays,
  homePin,
  showCones,
  showHomeLine,
  onToggleCones,
  onToggleHomeLine,
  onSelectOperator,
  onClose,
  onFocus,
}: TowerInspectorProps) {
  const tower = operatorGroup.combined;
  const primary = operatorGroup.primary;
  const primaryNodeValue = primary.nodeId.replace(/^\w+-/, '');
  const nodeIds = operatorGroup.towers.map((entry) => `${entry.nodeKind} ${entry.nodeId.replace(/^\w+-/, '')}`);
  const nodeCount = operatorGroup.towers.length;
  const color = tower.operator.color;
  const distance = homePin ? haversineDistance(homePin, tower) : null;
  const bearing = homePin ? bearingDegrees(homePin, tower) : null;
  const peakFrequency = tower.sectors.length
    ? Math.max(...tower.sectors.map((sector) => sector.frequencyMHz))
    : null;
  const fspl = distance != null && peakFrequency != null ? freeSpacePathLossDb(peakFrequency, distance) : null;
  const inferredCount = tower.sectors.filter((sector) => sector.azimuthSource === 'inferred').length;
  const staleSectors = tower.sectors.filter((sector) => sector.likelyStale);
  const staleSectorCount = staleSectors.length;
  const staleReasons = [
    ...new Set(staleSectors.map((sector) => sector.staleReason).filter((reason): reason is string => !!reason)),
  ];
  const status = getTowerStatus(tower, activeWindowDays);
  const statusReason = getTowerStatusReason(tower, activeWindowDays);

  return (
    <aside
      key={tower.id}
      className="pointer-events-auto absolute inset-x-0 bottom-0 z-[1100] flex max-h-[78%] w-full flex-col overflow-hidden rounded-t-2xl border border-line bg-panel/97 shadow-panel backdrop-blur-xl animate-slide-in sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none sm:w-[420px] sm:rounded-none sm:rounded-l-2xl sm:border-y-0 sm:border-r-0"
      aria-label="Tower inspector"
    >
      <div className="h-1 w-full shrink-0" style={{ background: `linear-gradient(90deg, ${color}, transparent)` }} />

      <header className="shrink-0 border-b border-line px-4 pb-3 pt-3 sm:px-5 sm:pt-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <div className="relative grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line bg-raised/70">
              <OperatorLogo shortName={tower.operator.shortName} size={30} />
              <span
                className="absolute -bottom-1 -right-1 h-3 w-3 rounded-full border-2 border-panel"
                style={{ background: color }}
              />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-base font-bold text-primary sm:text-lg">{tower.operator.name}</h2>
                <StatusPill status={status} reason={describeStatusReason(statusReason)} />
              </div>
              <p className="mt-0.5 truncate text-xs text-tertiary">
                {tower.operator.circle}
                {site.operators.length > 1 && ` · shared mast (${site.operators.length} operators)`}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 gap-1">
            <button
              type="button"
              onClick={onFocus}
              title="Center tower on map"
              className="grid h-8 w-8 place-items-center rounded-lg border border-line text-secondary transition hover:border-accent hover:text-accent-text"
            >
              <Crosshair size={15} />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close inspector"
              className="grid h-8 w-8 place-items-center rounded-lg border border-line text-secondary transition hover:border-rose-500 hover:text-rose-500"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          <span
            className="rounded-md border border-accent/30 bg-accent/10 px-2 py-1 font-mono text-[11px] text-accent-text"
            title={nodeCount > 1 ? `Nodes combined here: ${nodeIds.join(', ')}` : undefined}
          >
            {primary.nodeKind} {primaryNodeValue}
          </span>
          {nodeCount > 1 && (
            <span
              className="rounded-md border border-accent/30 bg-accent/10 px-2 py-1 font-mono text-[11px] text-accent-text"
              title={`Nodes combined here: ${nodeIds.join(', ')}`}
            >
              +{nodeCount - 1} {nodeCount === 2 ? 'node' : 'nodes'}
            </span>
          )}
          <span className="rounded-md border border-line bg-raised px-2 py-1 font-mono text-[11px] text-secondary">
            MCC-MNC {tower.mcc}-{tower.mnc}
          </span>
          <span className="rounded-md border border-line bg-raised px-2 py-1 font-mono text-[11px] text-secondary">
            TAC {tower.tac}
          </span>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
        <OperatorSwitcher
          site={site}
          selectedOperatorKey={operatorGroup.key}
          activeWindowDays={activeWindowDays}
          onSelectOperator={onSelectOperator}
        />

        <HostCard host={site.host} />

        <section className="grid grid-cols-2 gap-2">
          <Stat label="Combined measurements" value={tower.totalSamples.toLocaleString()} />
          <Stat label="Merged radio rows" value={String(tower.rawRecordCount)} />
          <Stat label="Latitude / Longitude" value={`${tower.lat.toFixed(5)}, ${tower.lon.toFixed(5)}`} mono />
          <Stat label="Distinct bands" value={tower.bandIds.join(', ') || '—'} mono />
          <Stat label="Last cell update" value={formatLastSeen(tower.lastSeenAt)} />
          <Stat label="Cell identity" value={`${tower.mcc}-${tower.mnc} · ${primaryNodeValue}`} mono />
        </section>

        <section className="rounded-xl border border-accent/25 bg-gradient-to-br from-sky-500/10 to-transparent p-3.5">
          <div className="flex items-center gap-2 text-accent-text">
            <Navigation size={14} />
            <h3 className="text-[11px] font-bold uppercase tracking-wider">Rooftop line of sight</h3>
          </div>
          {homePin && distance != null && bearing != null ? (
            <>
              <div className="mt-3 flex items-center gap-4">
                <div className="relative grid h-[68px] w-[68px] shrink-0 place-items-center rounded-full border border-line2 bg-raised">
                  <span className="absolute -top-2 text-[9px] font-bold text-tertiary">N</span>
                  <div className="absolute inset-0" style={{ transform: `rotate(${bearing}deg)` }}>
                    <div className="absolute left-1/2 top-2 h-6 w-0.5 -translate-x-1/2 rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.8)]" />
                    <div className="absolute left-1/2 top-1 h-2 w-2 -translate-x-1/2 rotate-45 border-l-2 border-t-2 border-sky-300" />
                  </div>
                  <span className="text-[9px] font-bold tracking-wide text-tertiary">CPE</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-extrabold text-primary">{formatDistance(distance)}</span>
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-accent-text">{formatBearing(bearing)}</div>
                  <p className="mt-1 text-[11px] leading-snug text-tertiary">
                    Aim the outdoor CPE toward <strong className="text-secondary">{compassPoint(bearing)}</strong> at{' '}
                    {Math.round(bearing)}° true.
                  </p>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-accent/15 pt-3">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-tertiary">Carrier used</div>
                  <div className="font-mono text-xs text-secondary">{peakFrequency ? `${peakFrequency} MHz` : '—'}</div>
                </div>
                <div>
                  <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-tertiary">
                    <Ruler size={10} /> Free-space loss
                  </div>
                  <div className="font-mono text-xs text-secondary">{fspl != null ? `${fspl.toFixed(1)} dB` : '—'}</div>
                </div>
              </div>
              <p className="mt-2 text-[10px] leading-snug text-tertiary">
                FSPL assumes clear air; buildings, foliage and antenna height add real-world loss.
              </p>
            </>
          ) : (
            <p className="mt-2 text-xs leading-relaxed text-tertiary">
              No rooftop pin set. Use <strong className="text-secondary">My Location</strong> in the header or right-click the
              map to place one, then aim your CPE with a precise bearing.
            </p>
          )}
        </section>

        <section>
          <div className="mb-2 flex items-end justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-secondary">
                <Layers3 size={14} className="text-accent-text" /> Merged sectors &amp; bands
              </h3>
              <p className="mt-1 text-[10px] text-tertiary">
                Azimuths marked <span className="text-amber-500">*</span> are Estimated (3-Sector Standard).
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {staleSectorCount > 0 && (
                <span className="rounded-md bg-orange-500/15 px-2 py-1 text-[10px] font-semibold text-orange-500">
                  {staleSectorCount} stale
                </span>
              )}
              <span className="rounded-md bg-raised px-2 py-1 font-mono text-[10px] text-secondary">
                {tower.sectors.length} total
              </span>
            </div>
          </div>

          {staleSectorCount > 0 && (
            <p className="mb-2 flex items-start gap-1.5 rounded-lg border border-orange-500/25 bg-orange-500/[0.07] px-2.5 py-2 text-[10px] leading-snug text-orange-500">
              <AlertTriangle size={12} className="mt-px shrink-0" />
              <span>
                Shown only because “Show likely-stale bands” is on
                {staleReasons.length > 0 ? `: ${staleReasons.join('; ')}` : '.'}
              </span>
            </p>
          )}

          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full min-w-[560px] border-collapse text-left text-[11px]">
              <thead className="bg-raised text-[9px] uppercase tracking-wider text-tertiary">
                <tr>
                  <th className="px-2.5 py-2 font-semibold">Radio</th>
                  <th className="px-2.5 py-2 font-semibold">Band</th>
                  <th className="px-2.5 py-2 font-semibold">Channel</th>
                  <th className="px-2.5 py-2 font-semibold">PCI</th>
                  <th className="px-2.5 py-2 font-semibold">Azimuth</th>
                  <th className="px-2.5 py-2 font-semibold">RSRP / SINR</th>
                  <th className="px-2.5 py-2 font-semibold">Samples</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {tower.sectors.map((sector) => (
                  <tr
                    key={sector.id}
                    title={sector.likelyStale ? sector.staleReason : undefined}
                    className={
                      sector.likelyStale
                        ? 'bg-orange-500/[0.05]'
                        : 'transition hover:bg-wash/[0.04]'
                    }
                  >
                    <td className="px-2.5 py-2.5 align-top">
                      <span
                        className={`rounded px-1.5 py-0.5 font-semibold ${
                          sector.radio === 'NR'
                            ? 'bg-sky-500/15 text-accent-text'
                            : sector.radio === 'LTE'
                              ? 'bg-indigo-500/15 text-indigo-500'
                              : 'bg-wash/10 text-secondary'
                        }`}
                      >
                        {radioDisplayName(sector.radio)}
                      </span>
                      <div className="mt-1 text-[9px] text-tertiary">{sector.radioLabel}</div>
                      {sector.nodeLabel && (
                        <div className="mt-0.5 font-mono text-[9px] text-secondary">{sector.nodeLabel}</div>
                      )}
                      {sector.likelyStale && (
                        <div
                          className="mt-1 inline-flex items-center gap-1 rounded bg-orange-500/15 px-1.5 py-0.5 text-[9px] font-bold text-orange-500"
                          title={sector.staleReason}
                        >
                          <AlertTriangle size={9} /> Likely stale
                        </div>
                      )}
                    </td>
                    <td className="px-2.5 py-2.5 align-top">
                      <div className="font-mono font-semibold text-secondary">{sector.bandId}</div>
                      <div className="mt-0.5 text-[9px] text-tertiary">
                        {Math.round(sector.frequencyMHz)} MHz · {sector.duplex}
                      </div>
                      <div className="mt-0.5 text-[9px] text-placeholder">≤{sector.bandwidthMHz} MHz typical</div>
                    </td>
                    <td className="px-2.5 py-2.5 align-top font-mono text-secondary">{formatChannel(sector)}</td>
                    <td className="px-2.5 py-2.5 align-top font-mono text-secondary">{sector.pci ?? '—'}</td>
                    <td className="px-2.5 py-2.5 align-top">
                      <div className="font-mono font-semibold text-primary">
                        {sector.azimuthDeg}°
                        {sector.azimuthSource === 'inferred' && <span className="text-amber-500">*</span>}
                      </div>
                      <div className="text-[9px] text-tertiary">{compassPoint(sector.azimuthDeg)}</div>
                    </td>
                    <td className="px-2.5 py-2.5 align-top font-mono text-secondary">
                      <div>{sector.rsrp != null ? `${sector.rsrp} dBm` : '—'}</div>
                      <div className="text-[9px] text-tertiary">{sector.sinr != null ? `${sector.sinr} dB` : '—'}</div>
                    </td>
                    <td className="px-2.5 py-2.5 align-top font-mono text-secondary">{sector.samples}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="flex flex-wrap items-center gap-2 text-[10px] text-tertiary">
          <Activity size={12} />
          <span>Merged from {tower.rawRecordCount} rows</span>
          {tower.sources.map((source) => (
            <span key={source} className="rounded border border-line px-1.5 py-0.5 uppercase tracking-wide">
              {source}
            </span>
          ))}
          {staleSectorCount > 0 && (
            <span className="text-orange-500">
              {staleSectorCount} likely-stale {staleSectorCount === 1 ? 'band' : 'bands'} shown
            </span>
          )}
          {inferredCount > 0 && <span className="text-amber-500/90">{inferredCount} estimated bearing(s)</span>}
        </section>

        <section className="rounded-xl border border-line bg-wash/[0.02] p-2">
          <Toggle checked={showCones} onChange={onToggleCones} label="Show sector cones (120°)" hint="Overlay estimated coverage wedges" />
          <Toggle checked={showHomeLine} onChange={onToggleHomeLine} label="Show rooftop distance line" hint="Dashed bearing line to this mast" />
        </section>
      </div>
    </aside>
  );
}

export function InspectorHint({ hasSites = true }: { hasSites?: boolean }) {
  return (
    <div className="pointer-events-none absolute left-1/2 top-4 z-[900] -translate-x-1/2 rounded-full border border-line bg-panel/85 px-4 py-2 text-[11px] text-secondary shadow-lg backdrop-blur animate-fade-up">
      <span className="inline-flex items-center gap-2">
        <Signal size={13} className="text-accent-text" />
        {hasSites
          ? 'Click a tower — or a specific operator on a shared mast — to inspect its cells'
          : 'No towers loaded — enter your OpenCelliD key above and click Scan Area'}
      </span>
    </div>
  );
}

export function MapPinHint({ homePin }: { homePin: HomePin | null }) {
  if (!homePin) return null;
  return (
    <div className="pointer-events-none absolute bottom-3 right-3 z-[500] hidden items-center gap-1.5 rounded-lg border border-accent/25 bg-panel/80 px-2.5 py-1.5 text-[10px] text-accent-text backdrop-blur sm:flex">
      <MapPin size={11} /> Home pin set · {homePin.label}
    </div>
  );
}
