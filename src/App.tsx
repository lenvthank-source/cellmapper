import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Maximize2, MapPin, Radar, ZoomIn } from 'lucide-react';
import { Header, type Theme } from './components/Header';
import { LocationPrompt, LocationSuggestion } from './components/LocationPrompt';
import { InspectorHint, MapPinHint, TowerInspector } from './components/TowerInspector';
import { Sidebar } from './components/Sidebar';
import { Toasts } from './components/Toasts';
import {
  type FocusRequest,
  type FitRequest,
  type MapResetRequest,
  type ScanBoxRequest,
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
import {
  countCellsInArea,
  CREDITS_PER_CELL,
  MAX_SCAN_CELLS,
  ScanError,
  scanOpenCellIdArea,
  SIZE_CHECK_CREDITS,
  type ScanProgress,
} from './utils/opencellid';
import { fetchOsmTowersForBox, type OsmTower } from './utils/osmTowers';
import { describeScanArea, SCAN_BOX_SIDE_M } from './utils/scanArea';
import {
  findCachedScan,
  getActiveCachedScan,
  loadScanCache,
  persistScanCache,
  setActiveCachedScan,
  upsertCachedScan,
  type CachedScan,
  type NewCachedScan,
  type ScanCache,
} from './utils/scanCache';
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
    showOsmTowers: true,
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

const SCAN_BOX_LABEL = `${(SCAN_BOX_SIDE_M / 1000).toFixed(1)} × ${(SCAN_BOX_SIDE_M / 1000).toFixed(1)} km`;

function cachedDatasetLabel(scan: CachedScan | null): string {
  if (!scan) return 'No towers · scan an area';
  return scan.records.length > 0
    ? `Saved scan · ${scan.records.length.toLocaleString()} cells`
    : 'Saved scan · no cells';
}

function formatSavedAt(timestamp: number): string {
  return new Date(timestamp).toLocaleString([], {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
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
  const [restore] = useState(() => {
    const cache = loadScanCache();
    return { cache, active: getActiveCachedScan(cache) };
  });
  const initialActive = restore.active;
  const [records, setRecords] = useState<CellRecord[]>(() => initialActive?.records ?? []);
  const [scanCache, setScanCache] = useState<ScanCache>(restore.cache);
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
  const [datasetLabel, setDatasetLabel] = useState(() => cachedDatasetLabel(initialActive));
  const [locating, setLocating] = useState(false);
  /** Ask explicitly on every page load; “Not now” falls back to the standard Delhi map. */
  const [locationPromptOpen, setLocationPromptOpen] = useState(true);
  const [locationSuggestionOpen, setLocationSuggestionOpen] = useState(false);
  const [creditsUsed, setCreditsUsed] = useState(loadCreditsUsed);
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const [homeMode, setHomeMode] = useState(false);
  const [osmTowers, setOsmTowers] = useState<OsmTower[]>([]);
  const [osmLoading, setOsmLoading] = useState(false);
  const [osmError, setOsmError] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 768);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const [fitRequest, setFitRequest] = useState<FitRequest | null>(null);
  const [resetRequest, setResetRequest] = useState<MapResetRequest | null>(null);
  const [scanBoxRequest, setScanBoxRequest] = useState<ScanBoxRequest | null>(() =>
    initialActive ? { box: initialActive.box, seq: 1 } : null,
  );

  const standardCenter = useMemo<[number, number]>(
    () => [(DEFAULT_VIEWPORT.south + DEFAULT_VIEWPORT.north) / 2, (DEFAULT_VIEWPORT.west + DEFAULT_VIEWPORT.east) / 2],
    [],
  );
  const initialCenter = useMemo<[number, number]>(() => {
    const box = initialActive?.box ?? DEFAULT_VIEWPORT;
    return [(box.south + box.north) / 2, (box.west + box.east) / 2];
  }, [initialActive]);

  const viewportRef = useRef(viewport);
  const scanAbortRef = useRef<AbortController | null>(null);
  const toastSeq = useRef(0);
  const requestSeq = useRef(initialActive ? 1 : 0);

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

  useEffect(() => {
    persistScanCache(scanCache);
  }, [scanCache]);

  const scanArea = useMemo(() => describeScanArea(viewport), [viewport]);
  const activeCachedScan = useMemo(() => getActiveCachedScan(scanCache), [scanCache]);

  // Fetch OSM-mapped towers for the current scan box while the overlay is on.
  // The debounce coalesces pan/zoom settles; the grid cache in localStorage
  // keeps repeated Overpass requests away from the rate-limited public API.
  useEffect(() => {
    if (!filters.showOsmTowers) return;
    const box = scanArea.box;
    let cancelled = false;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setOsmLoading(true);
      try {
        const towers = await fetchOsmTowersForBox(box, controller.signal);
        if (!cancelled) {
          setOsmTowers(towers);
          setOsmError(false);
        }
      } catch (error) {
        if (cancelled || (error instanceof DOMException && error.name === 'AbortError')) return;
        // Overpass is shared and rate-limited: fail quietly and retry on the
        // next box change instead of spamming toasts.
        setOsmError(true);
      } finally {
        if (!cancelled) setOsmLoading(false);
      }
    }, 1_200);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [filters.showOsmTowers, scanArea.box]);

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

  const activateCachedScan = useCallback(
    (scan: CachedScan, announce: boolean) => {
      setScanCache((current) => setActiveCachedScan(current, scan.id));
      setRecords(scan.records);
      setDatasetLabel(cachedDatasetLabel(scan));
      setScanNotice(null);
      setSelectedSiteId(null);
      setSelectedOperatorKey(null);
      setScanBoxRequest({ box: scan.box, seq: nextRequest() });
      if (announce) {
        notify(
          'info',
          'Loaded from browser storage',
          `${
            scan.records.length > 0
              ? `${scan.records.length.toLocaleString()} saved cell records`
              : 'This saved scan found no cells'
          } · ${formatSavedAt(scan.fetchedAt)}. No OpenCelliD request or credits used.`,
        );
      }
    },
    [nextRequest, notify],
  );

  const handleZoomToScanBox = useCallback(() => {
    setScanBoxRequest({ box: scanArea.box, seq: nextRequest() });
  }, [nextRequest, scanArea.box]);

  const handleScan = useCallback(async () => {
    const area = describeScanArea(viewportRef.current);
    if (!area.ready) {
      notify(
        'warning',
        'Please choose a specific area',
        `This view is too broad to scan — a whole city or country cannot be fetched at once. Zoom in until the scan box turns green (it covers ${SCAN_BOX_LABEL}), or press “Zoom to scan box”.`,
      );
      return;
    }
    const cached = findCachedScan(scanCache, area.box);
    if (cached) {
      activateCachedScan(cached, true);
      return;
    }
    if (!apiKey.trim()) {
      notify('warning', 'API key required', 'Enter your OpenCelliD key in the top bar, then scan this area.');
      return;
    }
    scanAbortRef.current?.abort();
    const controller = new AbortController();
    scanAbortRef.current = controller;
    setScanning(true);
    setScanProgress({ completed: 0, records: 0, counting: true });
    setScanNotice(null);
    try {
      // 1) Pre-count the box with getInAreaSize (flat 2 credits). This shows
      //    the exact price before spending anything and lets an empty box be
      //    skipped entirely — OpenCelliD bills 1 credit per returned cell.
      const cellCount = await countCellsInArea(viewportRef.current, apiKey, controller.signal);
      setCreditsUsed((used) => used + SIZE_CHECK_CREDITS);
      setScanProgress({ completed: 0, records: 0 });

      if (cellCount === 0) {
        setRecords([]);
        setSelectedSiteId(null);
        setSelectedOperatorKey(null);
        const entry: NewCachedScan = {
          box: area.box,
          fetchedAt: Date.now(),
          records: [],
          sections: 1,
          emptySections: 1,
          requests: 1,
        };
        setScanCache((current) => upsertCachedScan(current, entry));
        setDatasetLabel('Saved scan · no cells');
        setScanNotice('No community cells · counter found 0');
        setScanBoxRequest({ box: area.box, seq: nextRequest() });
        notify(
          'info',
          'No cells in this scan box',
          `OpenCelliD's counter found 0 cells in the ${SCAN_BOX_LABEL} box, so the scan was skipped — only the ${SIZE_CHECK_CREDITS}-credit count was used. Saved, so re-scanning this area stays free.`,
        );
        return;
      }

      const expectedCredits = Math.min(cellCount, MAX_SCAN_CELLS) * CREDITS_PER_CELL;
      const creditsLeftToday = DAILY_CREDIT_ALLOWANCE - (creditsUsed + SIZE_CHECK_CREDITS);
      if (expectedCredits > creditsLeftToday) {
        notify(
          'warning',
          'Not enough credits today',
          `This box has ${cellCount.toLocaleString()} cells (~${expectedCredits} credits to fetch), but today's local estimate has only ~${Math.max(0, creditsLeftToday).toLocaleString()} credits left. Wait for the daily reset or try a sparser area.`,
        );
        return;
      }

      // 2) Fetch the cell rows (1 credit per returned cell, capped per scan).
      const result = await scanOpenCellIdArea(viewportRef.current, apiKey, controller.signal, setScanProgress);
      if (result.creditsBilled > 0) {
        setCreditsUsed((used) => used + result.creditsBilled);
      }
      const creditNote = `~${result.creditsBilled} credits billed`;
      const countNote =
        cellCount > MAX_SCAN_CELLS
          ? `box has ${cellCount.toLocaleString()} cells · fetched first ${MAX_SCAN_CELLS}`
          : `${cellCount.toLocaleString()} cell${cellCount === 1 ? '' : 's'} in box`;
      const partialNote = result.partial ? ' · partial (not saved)' : '';

      if (result.records.length === 0) {
        setRecords([]);
        setSelectedSiteId(null);
        setSelectedOperatorKey(null);
        if (result.partial) {
          setScanCache((current) => setActiveCachedScan(current, null));
          setDatasetLabel('OpenCelliD · no cells in scan');
        } else {
          const entry: NewCachedScan = {
            box: result.scanBox,
            fetchedAt: Date.now(),
            records: [],
            sections: result.sections,
            emptySections: result.emptySections,
            requests: result.requests,
          };
          setScanCache((current) => upsertCachedScan(current, entry));
          setDatasetLabel('Saved scan · no cells');
        }
        setScanBoxRequest({ box: result.scanBox, seq: nextRequest() });
        const detail =
          result.rawCells > 0
            ? `OpenCelliD counted ${cellCount} cells but returned ${result.rawCells.toLocaleString()} rows without usable identifiers. This looks like a parsing issue, not an empty area.`
            : `OpenCelliD counted ${cellCount.toLocaleString()} cells, but the fetch returned zero usable rows (${creditNote}).${
                result.partial ? '' : ' Saved so re-scanning this area will not spend credits again.'
              }`;
        setScanNotice(
          result.rawCells > 0
            ? `Scan issue · ${result.rawCells} API cells had no usable IDs`
            : `No community cells · ${result.emptySections}/${result.sections} sections empty${partialNote}`,
        );
        notify('info', 'No cells in this scan box', detail);
        if (result.warnings.length > 0) notify('warning', 'Scan warnings', result.warnings.join(' '));
        return;
      }

      if (result.partial) {
        setScanCache((current) => setActiveCachedScan(current, null));
      } else {
        const entry: NewCachedScan = {
          box: result.scanBox,
          fetchedAt: Date.now(),
          records: result.records,
          sections: result.sections,
          emptySections: result.emptySections,
          requests: result.requests,
        };
        setScanCache((current) => upsertCachedScan(current, entry));
      }
      const merged = aggregateTowers(result.records);
      setScanNotice(result.partial ? 'Partial scan · not saved to browser storage' : null);
      setRecords(result.records);
      setDatasetLabel(
        `OpenCelliD · ${result.records.length.toLocaleString()} cell records${result.partial ? ' (partial)' : ''}`,
      );
      setSelectedSiteId(null);
      setSelectedOperatorKey(null);
      setScanBoxRequest({ box: result.scanBox, seq: nextRequest() });
      notify(
        'success',
        `Scanned ${result.records.length.toLocaleString()} cell records`,
        `Merged into ${merged.length} physical towers · ${countNote} · ${creditNote}${
          result.partial ? partialNote : ' · saved in this browser'
        }.`,
      );
      if (result.warnings.length > 0) {
        notify('warning', 'Scan warnings', result.warnings.join(' '));
      } else if (result.partial) {
        notify('warning', 'Partial scan', 'Some parts of the scan box could not be fetched. Try again or move the box slightly.');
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
  }, [activateCachedScan, apiKey, creditsUsed, nextRequest, notify, scanCache]);

  const handleLocate = useCallback(
    (source: 'header' | 'prompt' | 'suggestion' = 'header') => {
      const closePromptForFailure = () => {
        if (source === 'header') return;
        setLocationPromptOpen(false);
        setLocationSuggestionOpen(true);
      };

      if (!navigator.geolocation) {
        closePromptForFailure();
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
          setLocationPromptOpen(false);
          setLocationSuggestionOpen(false);
          notify(
            'success',
            'Location found',
            `Map centred on your area and rooftop pin set at ${pin.lat.toFixed(5)}, ${pin.lon.toFixed(5)}. Press Scan Area to find nearby towers.`,
          );
        },
        (error) => {
          setLocating(false);
          closePromptForFailure();
          notify(
            'warning',
            'Location not available',
            error.message || 'Check browser permission or right-click the map to set the pin manually.',
          );
        },
        { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 },
      );
    },
    [nextRequest, notify],
  );

  const handleUseLocationFromPrompt = useCallback(() => {
    handleLocate('prompt');
  }, [handleLocate]);

  const handleLocationNotNow = useCallback(() => {
    setLocationPromptOpen(false);
    setLocationSuggestionOpen(true);
    setResetRequest({ seq: nextRequest() });
    notify(
      'info',
      'Standard Delhi map',
      'Location was not shared. Use “Find towers nearby” or the header location button to centre the map on your area.',
    );
  }, [nextRequest, notify]);

  const handleEnableLocationSuggestion = useCallback(() => {
    handleLocate('suggestion');
  }, [handleLocate]);

  const handleDismissLocationSuggestion = useCallback(() => {
    setLocationSuggestionOpen(false);
  }, []);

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
  const bottomPillPosition =
    selectedSite && selectedGroup ? 'left-1/2 sm:left-[calc(50%-210px)]' : 'left-1/2';

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-app text-secondary">
      <Header
        apiKey={apiKey}
        scanning={scanning}
        locating={locating}
        homePin={homePin}
        creditsUsed={creditsUsed}
        creditAllowance={DAILY_CREDIT_ALLOWANCE}
        theme={theme}
        scanReady={scanArea.ready}
        onToggleTheme={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))}
        onApiKeyChange={setApiKey}
        onScan={handleScan}
        onLocate={() => handleLocate('header')}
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
          osmInfo={{ loading: osmLoading, error: osmError, count: osmTowers.length }}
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
            scanArea={scanArea}
            osmTowers={filters.showOsmTowers ? osmTowers : []}
            initialCenter={initialCenter}
            standardCenter={standardCenter}
            focusRequest={focusRequest}
            fitRequest={fitRequest}
            resetRequest={resetRequest}
            scanBoxRequest={scanBoxRequest}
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
              title={
                activeCachedScan
                  ? `Current dataset source · saved in this browser ${formatSavedAt(activeCachedScan.fetchedAt)}`
                  : 'Current dataset source'
              }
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

          {locationSuggestionOpen && !locationPromptOpen && (
            <LocationSuggestion
              locating={locating}
              onEnable={handleEnableLocationSuggestion}
              onDismiss={handleDismissLocationSuggestion}
            />
          )}

          {locationPromptOpen && (
            <LocationPrompt
              locating={locating}
              onUseLocation={handleUseLocationFromPrompt}
              onNotNow={handleLocationNotNow}
            />
          )}

          {scanning ? (
            <div
              className={`absolute bottom-[calc(1rem+env(safe-area-inset-bottom))] ${bottomPillPosition} z-[950] flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full bg-panel/85 px-4 py-2 text-[11px] text-accent-text shadow-lg backdrop-blur-md animate-fade-up`}
            >
              <Radar size={14} className="animate-pulse" />
              {scanProgress?.counting
                ? 'Counting cells in the scan box…'
                : scanProgress && scanProgress.completed > 1
                  ? `Scanning section ${scanProgress.completed} · ${scanProgress.records} cells found…`
                  : `Querying OpenCelliD · ${SCAN_BOX_LABEL} scan box…`}
            </div>
          ) : scanArea.ready ? (
            <div
              className={`pointer-events-none absolute bottom-[calc(1rem+env(safe-area-inset-bottom))] ${bottomPillPosition} z-[950] flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-emerald-500/25 bg-panel/85 px-3.5 py-1.5 text-[10px] text-secondary shadow-lg backdrop-blur-md`}
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
              <span className="font-semibold text-primary">Scan box ready</span>
              <span className="hidden text-tertiary sm:inline">
                · {SCAN_BOX_LABEL} · 1 credit per cell
              </span>
            </div>
          ) : (
            <div
              className={`absolute bottom-[calc(1rem+env(safe-area-inset-bottom))] ${bottomPillPosition} z-[950] flex w-max max-w-[calc(100%-7.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-2xl border border-amber-500/35 bg-panel/90 px-3 py-2 text-[11px] text-secondary shadow-lg backdrop-blur-md animate-fade-up sm:max-w-[calc(100%-9rem)] sm:rounded-full`}
            >
              <span className="flex items-center gap-1.5">
                <AlertTriangle size={13} className="shrink-0 text-amber-500" />
                <span>
                  <span className="font-semibold text-primary">Choose a specific area</span>
                  <span className="hidden sm:inline"> — zoom in until the scan box turns green</span>
                  <span className="sm:hidden"> — zoom in</span>
                </span>
              </span>
              <button
                type="button"
                onClick={handleZoomToScanBox}
                className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-[10px] font-semibold text-amber-600 transition hover:bg-amber-500/25"
              >
                <ZoomIn size={12} />
                Zoom to scan box
              </button>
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
