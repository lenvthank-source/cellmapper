import type { ReactNode } from 'react';
import { Compass, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { BAND_OPTIONS, PRIMARY_OPERATORS, radioDisplayName } from '../data/telecomDictionary';
import { OperatorLogo } from './OperatorLogo';
import type { OperatorInfo, PhysicalTower, RadioTech, TowerFilters } from '../types/telecom';

interface SidebarProps {
  towers: PhysicalTower[];
  visibleCount: number;
  totalSites: number;
  hiddenHistoricalCount: number;
  /** Stale bands hidden across non-historical towers. */
  hiddenStaleBandCount: number;
  filters: TowerFilters;
  /** Live status of the OpenStreetMap tower overlay. */
  osmInfo: { loading: boolean; error: boolean; count: number };
  open: boolean;
  onChange: (filters: TowerFilters) => void;
  onClose: () => void;
  onReset: () => void;
}

function CheckRow({
  checked,
  onToggle,
  label,
  count,
  color,
  glyph,
  muted = false,
}: {
  checked: boolean;
  onToggle: () => void;
  label: string;
  count: number;
  color?: string;
  /** Custom icon (e.g. an operator logo) shown instead of the colour bar. */
  glyph?: ReactNode;
  muted?: boolean;
}) {
  return (
    <label
      className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 transition hover:bg-wash/5 ${
        muted ? 'opacity-60' : ''
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={onToggle}
        className="h-4 w-4 shrink-0 cursor-pointer rounded border-line2 bg-raised accent-sky-500"
      />
      {glyph ??
        (color && (
          <span className="h-3.5 w-1.5 shrink-0 rounded-full" style={{ background: color, boxShadow: `0 0 8px ${color}66` }} />
        ))}
      <span className="min-w-0 flex-1 truncate text-xs text-secondary">{label}</span>
      <span className="shrink-0 rounded-md bg-wash/5 px-1.5 py-0.5 font-mono text-[10px] text-tertiary">{count}</span>
    </label>
  );
}

function ToggleRow({
  checked,
  onToggle,
  label,
  hint,
}: {
  checked: boolean;
  onToggle: () => void;
  label: string;
  hint: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left transition hover:bg-wash/5"
    >
      <span>
        <span className="block text-xs font-medium text-secondary">{label}</span>
        <span className="block text-[10px] leading-snug text-tertiary">{hint}</span>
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

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-1.5 px-2 text-[10px] font-bold uppercase tracking-[0.16em] text-tertiary">{children}</h3>
  );
}

export function Sidebar({
  towers,
  visibleCount,
  totalSites,
  hiddenHistoricalCount,
  hiddenStaleBandCount,
  filters,
  osmInfo,
  open,
  onChange,
  onClose,
  onReset,
}: SidebarProps) {
  const operatorCounts = new Map<string, number>();
  const radioCounts = new Map<RadioTech, number>();
  const bandCounts = new Map<string, number>();
  for (const tower of towers) {
    operatorCounts.set(tower.operator.key, (operatorCounts.get(tower.operator.key) ?? 0) + 1);
    for (const radio of tower.radioTechs) radioCounts.set(radio, (radioCounts.get(radio) ?? 0) + 1);
    for (const band of tower.bandIds) bandCounts.set(band, (bandCounts.get(band) ?? 0) + 1);
  }

  const knownKeys = new Set(PRIMARY_OPERATORS.map((operator) => operator.key));
  const extraOperators: OperatorInfo[] = [];
  const seen = new Set<string>();
  for (const tower of towers) {
    if (knownKeys.has(tower.operator.key) || seen.has(tower.operator.key)) continue;
    seen.add(tower.operator.key);
    extraOperators.push(tower.operator);
  }
  const operators = [...PRIMARY_OPERATORS, ...extraOperators];

  const toggleOperator = (key: string) =>
    onChange({ ...filters, operators: { ...filters.operators, [key]: !filters.operators[key] } });
  const toggleRadio = (radio: RadioTech) =>
    onChange({ ...filters, radios: { ...filters.radios, [radio]: !filters.radios[radio] } });
  const toggleBand = (id: string) =>
    onChange({ ...filters, bands: { ...filters.bands, [id]: !filters.bands[id] } });

  return (
    <aside
      className={`absolute inset-y-0 left-0 z-[1200] flex flex-col border-r border-line bg-panel shadow-panel backdrop-blur-xl transition-[width,transform] duration-200 md:static md:z-auto md:shadow-none ${
        open
          ? 'w-[min(88vw,320px)] translate-x-0 md:w-[272px]'
          : 'w-[min(88vw,320px)] -translate-x-full md:w-0 md:translate-x-0 md:overflow-hidden md:border-r-0'
      }`}
      aria-label="Filters and legend"
      aria-hidden={!open}
    >
      <div className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3.5">
        <div className="flex items-center gap-2">
          <SlidersHorizontal size={16} className="text-accent-text" />
          <h2 className="text-sm font-bold text-primary">Filters &amp; Legend</h2>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onReset}
            title="Reset all filters"
            className="grid h-8 w-8 place-items-center rounded-lg text-tertiary transition hover:bg-wash/5 hover:text-accent-text sm:h-7 sm:w-7"
          >
            <RotateCcw size={14} />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Collapse sidebar"
            className="grid h-8 w-8 place-items-center rounded-lg text-tertiary transition hover:bg-wash/5 hover:text-accent-text sm:h-7 sm:w-7"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-2 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="mx-2 rounded-xl bg-wash/[0.04] px-3 py-2.5">
          <div className="font-mono text-xl font-bold text-accent-text">{visibleCount}</div>
          <div className="text-[10px] uppercase tracking-wider text-tertiary">
            of {totalSites} physical sites shown
          </div>
        </div>

        <section>
          <SectionTitle>Tower status</SectionTitle>
          <div className="space-y-1 px-2">
            <div className="flex items-center justify-between gap-2 py-1">
              <span className="text-xs text-secondary">Active within</span>
              <select
                aria-label="Active tower window"
                value={filters.activeWindowDays}
                onChange={(event) => onChange({ ...filters, activeWindowDays: Number(event.target.value) })}
                className="rounded-lg border border-line2 bg-raised px-2 py-1 text-base text-secondary outline-none focus:border-accent sm:text-[11px]"
              >
                <option value={180}>6 months</option>
                <option value={365}>1 year</option>
              </select>
            </div>
            <CheckRow
              checked={filters.showHistorical}
              onToggle={() => onChange({ ...filters, showHistorical: !filters.showHistorical })}
              label="Show historical towers"
              count={hiddenHistoricalCount}
              color="#F59E0B"
            />
            <CheckRow
              checked={filters.showLikelyStale}
              onToggle={() => onChange({ ...filters, showLikelyStale: !filters.showLikelyStale })}
              label="Show likely-stale bands"
              count={hiddenStaleBandCount}
              color="#F97316"
            />
            <p className="pt-1 text-[10px] leading-snug text-tertiary">
              Retired PLMNs (from MCC/MNC) and dated rows older than the window are hidden unless enabled.
              The live API omits dates, so undated rows using retired tech — Jio 2G/3G, Airtel/Vi 3G or
              off-profile Jio bands — are hidden as likely stale. Undated plausible rows stay visible as
              <span className="text-secondary"> Undated</span>.
            </p>
            <p className="rounded-lg bg-wash/[0.04] px-2 py-1.5 text-[10px] leading-snug text-tertiary">
              <span className="font-semibold text-secondary">Shared mast:</span> a slim rail of operator logos —
              hover a logo for its name, tap it to inspect only that operator.
            </p>
          </div>
        </section>

        <section>
          <SectionTitle>Operators</SectionTitle>
          <div className="space-y-0.5">
            {operators.map((operator) => (
              <CheckRow
                key={operator.key}
                checked={filters.operators[operator.key] !== false}
                onToggle={() => toggleOperator(operator.key)}
                label={`${operator.shortName} · ${operator.mcc}-${operator.mnc}${
                  operator.historical ? ' · inactive' : ''
                }`}
                glyph={<OperatorLogo shortName={operator.shortName} size={16} />}
                count={operatorCounts.get(operator.key) ?? 0}
                muted={operator.historical}
              />
            ))}
          </div>
        </section>

        <section>
          <SectionTitle>Radio technology &amp; bands</SectionTitle>
          <div className="space-y-1">
            {(['NR', 'LTE', 'UMTS', 'GSM'] as RadioTech[]).map((radio) => {
              const bands = BAND_OPTIONS.filter((band) => band.radio === radio);
              return (
                <div key={radio}>
                  <CheckRow
                    checked={filters.radios[radio] !== false}
                    onToggle={() => toggleRadio(radio)}
                    label={radioDisplayName(radio)}
                    color={radio === 'NR' ? '#38bdf8' : radio === 'LTE' ? '#818cf8' : '#64748b'}
                    count={radioCounts.get(radio) ?? 0}
                  />
                  {bands.length > 0 && (
                    <div className="ml-3 space-y-0.5 border-l border-line pl-2">
                      {bands.map((band) => (
                        <CheckRow
                          key={band.id}
                          checked={filters.bands[band.id] !== false}
                          onToggle={() => toggleBand(band.id)}
                          label={band.label}
                          count={bandCounts.get(band.id) ?? 0}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <section>
          <SectionTitle>Map overlays</SectionTitle>
          <div className="space-y-0.5">
            <ToggleRow
              checked={filters.showCones}
              onToggle={() => onChange({ ...filters, showCones: !filters.showCones })}
              label="Show inferred sector cones"
              hint="120° wedges from each mast"
            />
            <ToggleRow
              checked={filters.showHomeLine}
              onToggle={() => onChange({ ...filters, showHomeLine: !filters.showHomeLine })}
              label="Show distance from home pin"
              hint="Dashed line to selected tower"
            />
            <ToggleRow
              checked={filters.showOsmTowers}
              onToggle={() => onChange({ ...filters, showOsmTowers: !filters.showOsmTowers })}
              label="Show OSM mapped towers"
              hint="OpenStreetMap cell masts via Overpass (free, no key)"
            />
            {filters.showOsmTowers && (
              <p className="px-2 text-[10px] leading-snug text-tertiary">
                {osmInfo.loading
                  ? 'Loading OSM towers for this area…'
                  : osmInfo.error
                    ? 'OSM overlay unavailable right now (Overpass is shared and rate-limited). It will retry as you move the scan box.'
                    : osmInfo.count > 0
                      ? `${osmInfo.count} OSM tower${osmInfo.count === 1 ? '' : 's'} near this scan box · cached for 7 days`
                      : 'No OSM-mapped communication towers near this scan box yet.'}
              </p>
            )}
          </div>
        </section>

        <section className="mx-2 rounded-xl bg-wash/[0.03] p-3">
          <div className="flex items-center gap-2 text-[11px] font-semibold text-secondary">
            <Compass size={13} className="text-amber-500" /> Azimuth legend
          </div>
          <ul className="mt-2 space-y-1.5 text-[10px] text-tertiary">
            <li><span className="font-mono text-secondary">20°</span> — sector 1 · NNE</li>
            <li><span className="font-mono text-secondary">140°</span> — sector 2 · SE</li>
            <li><span className="font-mono text-secondary">260°</span> — sector 3 · W</li>
          </ul>
          <p className="mt-2 border-t border-line pt-2 text-[10px] leading-snug text-tertiary">
            Cones are inferred from a standard 3-sector layout unless GPS-measured offsets are imported. Right-click the
            map to place a rooftop pin.
          </p>
        </section>
      </div>
    </aside>
  );
}
