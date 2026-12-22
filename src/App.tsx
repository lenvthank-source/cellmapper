import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, MapPin, Radar } from 'lucide-react';
import { Header, type Theme } from './components/Header';
import { InspectorHint, MapPinHint, TowerInspector } from './components/TowerInspector';
import { Sidebar } from './components/Sidebar';
import { Toasts } from './components/Toasts';
import {
  type FocusRequest,
  type FitRequest,
  TowerMap,
} from './components/TowerMap';
import { BAND_OPTIONS, PRIMARY_OPERATORS } from './data/telecomDictionary';
import type {
  CellRecord,
  HomePin,
  MapViewport,
  PhysicalTower,
  ToastKind,
  ToastMessage,
  TowerFilters,
  TowerSite,
} from './types/telecom';
import { ScanError, scanOpenCellIdArea, type ScanProgress } from './utils/opencellid';
import { aggregateTowers, projectTowerSectors } from './utils/towerAggregator';
import { groupTowersIntoSites, projectSiteToTowers } from './utils/towerSites';
import { getTowerStatus } from './utils/towerStatus';

const API_KEY_STORAGE = 'cellscope.opencellid.apikey';
const HOME_STORAGE = 'cellscope.homepin';
const CREDITS_STORAGE = 'cellscope.credits';
/** v2 starts on the light theme instead of following the OS preference. */
const THEME_STORAGE = 'cellscope.theme.v2';
/** OpenCelliD free allowance; the API does not expose the exact balance. */
const DAILY_CREDIT_ALLOWANCE = 1000;
const DEFAULT_VIEWPORT: MapViewport = {
  south: 28.5163,
  west: 77.0098,
  north: 28.5763,
  east: 77.0498,
};

function defaultFilters(): TowerFilters {
  return {
    operators: Object.fromEntries(PRIMARY_OPERATORS.map((operator) => [operator.key, true])),
    radios: { NR: true, LTE: true, UMTS: true, GSM: true },
    bands: Object.fromEntries(BAND_OPTIONS.map((band) => [band.id, true])),
    showCones: true,
    showHomeLine: true,
    activeWindowDays: 365,
    showHistorical: false,
    showLikelyStale: false,
  };
}

/**
 * Apply operator, history, plausibility, radio and band filters to one tower.
 * Stale bands are dropped individually when the stale toggle is off, so a
 * live tower keeps its current bands instead of showing dead ones alongside.
 */
function filterTowerForDisplay(tower: PhysicalTower, filters: TowerFilters, now: number): PhysicalTower | null {
  if (filters.operators[tower.operator.key] === false) return null;
  if (!filters.showHistorical && getTowerStatus(tower, filters.activeWindowDays, now) === 'historical') {
    return null;
  }
  const sectors = tower.sectors.filter((sector) => {
    if (!filters.showLikelyStale && sector.likelyStale) return false;
    if (filters.radios[sector.radio] === false) return false;
    if (filters.bands[sector.bandId] === false) return false;
    return true;
  });
  return projectTowerSectors(tower, sectors);
}

function loadStoredHome(): HomePin | null {
  try {
    const raw = localStorage.getItem(HOME_STORAGE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HomePin;
    if (Number.isFinite(parsed.lat) && Number.isFinite(parsed.lon)) return parsed;
  } catch {
    /* ignore corrupt storage */
  }
  return null;
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function loadTheme(): Theme {
  const stored = localStorage.getItem(THEME_STORAGE);
  if (stored === 'light' || stored === 'dark') return stored;
  return 'light';
}

/** Local estimate of credits spent today; OpenCelliD has no balance endpoint. */
function loadCreditsUsed(): number {
  try {
    const raw = localStorage.getItem(CREDITS_STORAGE);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { date?: string; used?: number };
    const used = parsed.used;
    if (parsed.date === todayKey() && typeof used === 'number' && Number.isFinite(used)) {
      return Math.max(0, used);
    }
  } catch {
    /* ignore corrupt storage */
  }
  return 0;
}

export default function App() {
  const [records, setRecords] = useState<CellRecord[]>([]);
  const [apiKey, setApiKey] = useState(() => localStorage.getItem(API_KEY_STORAGE) ?? '');
  const [viewport, setViewport] = useState<MapViewport>(DEFAULT_VIEWPORT);
  const [filters, setFilters] = useState<TowerFilters>(defaultFilters);
  const [selectedSiteId, setSelectedSiteId] = useState<string | null>(null);
  const [selectedOperatorKey, setSelectedOperatorKey] = useState<string | null>(null);
  const [homePin, setHomePin] = useState<HomePin | null>(loadStoredHome);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  const [datasetLabel, setDatasetLabel] = useState('No towers · scan an area');
  const [locating, setLocating] = useState(false);
  const [creditsUsed, setCreditsUsed] = useState(loadCreditsUsed);
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const [homeMode, setHomeMode] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 768);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const [fitRequest, setFitRequest] = useState<FitRequest | null>(null);

  const viewportRef = useRef(viewport);
  const scanAbortRef = useRef<AbortController | null>(null);
  const toastSeq = useRef(0);
  const requestSeq = useRef(0);

  const nextRequest = useCallback(() => {
    requestSeq.current += 1;
    return requestSeq.current;
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const notify = useCallback(
    (kind: ToastKind, title: string, detail?: string) => {
      const id = `toast-${++toastSeq.current}`;
      setToasts((current) => [...current.slice(-3), { id, kind, title, detail }]);
      window.setTimeout(() => dismissToast(id), kind === 'error' ? 8000 : 5000);
    },
    [dismissToast],
  );

  useEffect(() => {
    localStorage.setItem(API_KEY_STORAGE, apiKey);
  }, [apiKey]);

  useEffect(() => {
    localStorage.setItem(CREDITS_STORAGE, JSON.stringify({ date: todayKey(), used: creditsUsed }));
  }, [creditsUsed]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    localStorage.setItem(THEME_STORAGE, theme);
  }, [theme]);

  useEffect(() => {
    if (homePin) localStorage.setItem(HOME_STORAGE, JSON.stringify(homePin));
    else localStorage.removeItem(HOME_STORAGE);
  }, [homePin]);

  const towers = useMemo(() => aggregateTowers(records), [records]);
  // Group the full tower set first so a site's inferred host and tenant list
  // stay stable no matter which sidebar filters are active.
  const allSites = useMemo(
    () => groupTowersIntoSites(towers, filters.activeWindowDays),
    [towers, filters.activeWindowDays],
  );
  const sites = useMemo(() => {
    const now = Date.now();
    return allSites
      .map((site) => {
        const visible = site.towers
          .map((tower) => filterTowerForDisplay(tower, filters, now))
          .filter((tower): tower is PhysicalTower => tower != null);
        return projectSiteToTowers(site, visible, filters.activeWindowDays, now);
      })
      .filter((site): site is TowerSite => site != null);
  }, [allSites, filters]);
  const totalSiteCount = allSites.length;
  const hiddenHistoricalCount = useMemo(() => {
    const now = Date.now();
    return towers.filter(
      (tower) => getTowerStatus(tower, filters.activeWindowDays, now) === 'historical',
    ).length;
  }, [towers, filters.activeWindowDays]);
  const hiddenStaleBandCount = useMemo(() => {
    const now = Date.now();
    return towers.reduce((sum, tower) => {
      if (getTowerStatus(tower, filters.activeWindowDays, now) === 'historical') return sum;
      return sum + tower.sectors.filter((sector) => sector.likelyStale).length;
    }, 0);
  }, [towers, filters.activeWindowDays]);

  const selectedSite = sites.find((site) => site.id === selectedSiteId) ?? null;
  const selectedGroup =
    selectedSite?.operators.find((group) => group.key === selectedOperatorKey) ??
    selectedSite?.operators[0] ??
    null;
  const resolvedOperatorKey = selectedGroup?.key ?? null;

  useEffect(() => {
    if (selectedSiteId && !selectedSite) {
      setSelectedSiteId(null);
      setSelectedOperatorKey(null);
    }
  }, [selectedSiteId, selectedSite]);

  // If a filter hides the selected operator, fall back to whatever is still
  // visible at the same site rather than highlighting a different operator.
  useEffect(() => {
    if (selectedSite && resolvedOperatorKey && selectedOperatorKey !== resolvedOperatorKey) {
      setSelectedOperatorKey(resolvedOperatorKey);
    }
  }, [selectedSite, selectedOperatorKey, resolvedOperatorKey]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setSelectedSiteId(null);
      setSelectedOperatorKey(null);
      setHomeMode(false);
      setSidebarOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleViewportChange = useCallback((next: MapViewport) => {
    viewportRef.current = next;
    setViewport(next);
  }, []);

  const handleScan = useCallback(async () => {
    if (!apiKey.trim()) {
      notify('warning', 'API key required', 'Enter your OpenCelliD key in the top bar, then scan this area.');
      return;
    }
    scanAbortRef.current?.abort();
    const controller = new AbortController();
    scanAbortRef.current = controller;
    setScanning(true);
    setScanProgress(null);
    setScanNotice(null);
    try {
      const result = await scanOpenCellIdArea(viewportRef.current, apiKey, controller.signal, setScanProgress);
      if (result.estimatedCredits > 0) {
        setCreditsUsed((used) => used + result.estimatedCredits);
      }
      const creditNote = `~${result.estimatedCredits} estimated credits`;
      const coverageNote = `~2 km box at the map centre (${Math.round(result.coverage * 100)}% of this view)`;
      if (result.focused) {
        notify(
          'info',
          'Focused scan',
          `OpenCelliD bills by area, so only ${coverageNote} was scanned. Pan or zoom and rescan for another spot.`,
        );
      }
      if (result.records.length === 0) {
        setDatasetLabel('OpenCelliD · no cells in scan');
        const detail =
          result.rawCells > 0
            ? `OpenCelliD returned ${result.rawCells.toLocaleString()} cells, but none had usable identifiers. This looks like a parsing issue, not an empty area.`
            : result.focused
              ? `${result.requests} request(s) in ${coverageNote} returned zero cells (${creditNote}). OpenCelliD coverage varies by country and operator.`
              : `${result.requests} request(s) · ${result.emptySections} of ${result.sections} sections returned zero cells (${creditNote}).`;
        setScanNotice(
          result.rawCells > 0
            ? `Scan issue · ${result.rawCells} API cells had no usable IDs`
            : `No community cells · ${result.emptySections}/${result.sections} sections empty`,
        );
        notify('info', 'No cells in this view', detail);
        return;
      }
      const merged = aggregateTowers(result.records);
      setScanNotice(
        result.focused
          ? `Focused scan · ${coverageNote} · ${creditNote}`
          : null,
      );
      setRecords(result.records);
      setDatasetLabel(`OpenCelliD · ${result.records.length.toLocaleString()} cell records`);
      setSelectedSiteId(null);
      setSelectedOperatorKey(null);
      setFitRequest({ seq: nextRequest() });
      notify(
        'success',
        `Scanned ${result.records.length.toLocaleString()} cell records`,
        `Merged into ${merged.length} physical towers · ${creditNote}${result.focused ? ` · ${coverageNote}` : ''}.`,
      );
      if (result.warnings.length > 0) {
        notify('warning', 'Scan warnings', result.warnings.join(' '));
      } else if (result.partial && !result.focused) {
        notify('warning', 'Partial scan', 'Some sections could not be scanned. Zoom in for full coverage.');
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      const message = error instanceof ScanError || error instanceof Error ? error.message : 'Scan failed';
      const detail = error instanceof ScanError ? error.detail : undefined;
      notify('error', message, detail);
    } finally {
      setScanning(false);
      setScanProgress(null);
      scanAbortRef.current = null;
    }
  }, [apiKey, nextRequest, notify]);

  const handleLocate = useCallback(() => {
    if (!navigator.geolocation) {
      notify('error', 'Geolocation unavailable', 'This browser does not expose location services. Right-click the map instead.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const pin: HomePin = {
          lat: position.coords.latitude,
          lon: position.coords.longitude,
          label: 'My location',
        };
        setHomePin(pin);
        setFocusRequest({ lat: pin.lat, lon: pin.lon, seq: nextRequest() });
        setLocating(false);
        notify('success', 'Rooftop pin placed', `${pin.lat.toFixed(5)}, ${pin.lon.toFixed(5)} — select a tower for bearing and path loss.`);
      },
      (error) => {
        setLocating(false);
        notify('warning', 'Location not available', error.message || 'Check browser permission or right-click the map to set the pin manually.');
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 },
    );
  }, [nextRequest, notify]);

  const handleHomePinSet = useCallback(
    (position: { lat: number; lon: number }) => {
      setHomePin({ ...position, label: 'Rooftop pin' });
      setHomeMode(false);
      notify('success', 'Rooftop pin placed', `${position.lat.toFixed(5)}, ${position.lon.toFixed(5)} — right-click again to move it.`);
    },
    [notify],
  );

  const clearSelection = useCallback(() => {
    setSelectedSiteId(null);
    setSelectedOperatorKey(null);
  }, []);

  /**
   * Select one operator at a site (all of that operator's cells there).
   * Clicking the same operator again closes the inspector and clears focus.
   */
  const handleSelectOperator = useCallback(
    (site: TowerSite, operatorKey: string) => {
      if (selectedSiteId === site.id && selectedOperatorKey === operatorKey) {
        clearSelection();
        return;
      }
      setSelectedSiteId(site.id);
      setSelectedOperatorKey(operatorKey);
    },
    [selectedSiteId, selectedOperatorKey, clearSelection],
  );

  const handleSelectInspectorOperator = useCallback((operatorKey: string) => {
    setSelectedOperatorKey(operatorKey);
  }, []);

  const handleFocus = useCallback(() => {
    if (!selectedSite) return;
    setFocusRequest({ lat: selectedSite.lat, lon: selectedSite.lon, seq: nextRequest() });
  }, [selectedSite, nextRequest]);

  const handleResetFilters = useCallback(() => setFilters(defaultFilters()), []);

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-app text-secondary">
      <Header
        apiKey={apiKey}
        scanning={scanning}
        locating={locating}
        homePin={homePin}
        creditsUsed={creditsUsed}
        creditAllowance={DAILY_CREDIT_ALLOWANCE}
        theme={theme}
        onToggleTheme={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))}
        onApiKeyChange={setApiKey}
        onScan={handleScan}
        onLocate={handleLocate}
        onClearHome={() => {
          setHomePin(null);
          notify('info', 'Home pin removed', 'Distance and bearing overlays are hidden.');
        }}
        onToggleSidebar={() => setSidebarOpen((open) => !open)}
      />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          towers={towers}
          visibleCount={sites.length}
          totalSites={totalSiteCount}
          hiddenHistoricalCount={hiddenHistoricalCount}
          hiddenStaleBandCount={hiddenStaleBandCount}
          filters={filters}
          open={sidebarOpen}
          onChange={setFilters}
          onClose={() => setSidebarOpen(false)}
          onReset={handleResetFilters}
        />

        {sidebarOpen && (
          <button
            type="button"
            aria-label="Close filters"
            onClick={() => setSidebarOpen(false)}
            className="absolute inset-0 z-[1150] bg-black/60 backdrop-blur-[2px] md:hidden"
          />
        )}

        <main className="relative min-w-0 flex-1">
          <TowerMap
            sites={sites}
            selectedSite={selectedSite}
            selectedOperator={selectedGroup}
            homePin={homePin}
            showCones={filters.showCones}
            showHomeLine={filters.showHomeLine}
            homeMode={homeMode}
            focusRequest={focusRequest}
            fitRequest={fitRequest}
            onViewportChange={handleViewportChange}
            onSelectOperator={handleSelectOperator}
            onHomePinSet={handleHomePinSet}
            onHomePinClear={() => setHomePin(null)}
          />

          <div className="absolute left-3 top-3 z-[900] flex flex-col items-start gap-2">
            <div className="flex w-[148px] flex-col overflow-hidden rounded-xl border border-line bg-panel/80 shadow-lg backdrop-blur-md">
              <button
                type="button"
                onClick={() => setHomeMode((active) => !active)}
                title={homeMode ? 'Click anywhere on the map to place the rooftop pin' : 'Place a rooftop pin to measure distance and bearing'}
                className={`flex h-9 items-center gap-2 px-3 text-left text-xs font-medium transition ${
                  homeMode ? 'bg-sky-500/20 text-accent-text' : 'text-secondary hover:bg-wash/5 hover:text-accent-text'
                }`}
              >
                <MapPin size={14} className="shrink-0" />
                <span className="truncate">{homeMode ? 'Tap map…' : 'Set Home Pin'}</span>
              </button>
              <div className="h-px bg-line" />
              <button
                type="button"
                onClick={() => setFitRequest({ seq: nextRequest() })}
                title="Fit all visible towers"
                className="flex h-9 items-center gap-2 px-3 text-left text-xs font-medium text-secondary transition hover:bg-wash/5 hover:text-accent-text"
              >
                <Maximize2 size={14} className="shrink-0" />
                <span className="truncate">Fit Towers</span>
              </button>
            </div>

            <div
              className="flex items-center gap-1.5 pl-1 text-[10px] text-tertiary"
              title="Current dataset source"
            >
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  records.length === 0 ? 'bg-slate-400' : 'bg-emerald-500'
                }`}
              />
              <span className="max-w-[210px] truncate">{datasetLabel}</span>
            </div>

            {scanNotice != null && !scanning && (
              <p className="max-w-[220px] pl-1 text-[10px] leading-snug text-amber-500 animate-fade-up">
                {scanNotice}
              </p>
            )}
          </div>

          {!selectedSite && <InspectorHint hasSites={sites.length > 0} />}
          <MapPinHint homePin={homePin} />

          {scanning && (
            <div className="absolute bottom-4 left-1/2 z-[950] flex -translate-x-1/2 items-center gap-2 rounded-full bg-panel/85 px-4 py-2 text-[11px] text-accent-text shadow-lg backdrop-blur-md animate-fade-up">
              <Radar size={14} className="animate-pulse" />
              {scanProgress && scanProgress.completed > 1
                ? `Scanning section ${scanProgress.completed} · ${scanProgress.records} cells found…`
                : 'Querying OpenCelliD for this viewport…'}
            </div>
          )}

          {selectedSite && selectedGroup ? (
            <TowerInspector
              site={selectedSite}
              operatorGroup={selectedGroup}
              activeWindowDays={filters.activeWindowDays}
              homePin={homePin}
              showCones={filters.showCones}
              showHomeLine={filters.showHomeLine}
              onToggleCones={() => setFilters((current) => ({ ...current, showCones: !current.showCones }))}
              onToggleHomeLine={() => setFilters((current) => ({ ...current, showHomeLine: !current.showHomeLine }))}
              onSelectOperator={handleSelectInspectorOperator}
              onClose={clearSelection}
              onFocus={handleFocus}
            />
          ) : null}
        </main>
      </div>

      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
