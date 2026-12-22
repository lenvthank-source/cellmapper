import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { operatorLogoUrl } from '../data/operatorLogos';
import { operatorGlyphMarkup } from '../data/operatorGlyphs';
import type {
  HomePin,
  MapViewport,
  OperatorInfo,
  PhysicalTower,
  Sector,
  SiteOperatorGroup,
  TowerSite,
  TowerStatus,
} from '../types/telecom';
import {
  bearingDegrees,
  compassPoint,
  formatDistance,
  haversineDistance,
  sectorWedgePoints,
  wedgesOverlap,
  type Wedge,
} from '../utils/geoMath';
import { type OsmTower } from '../utils/osmTowers';
import type { ScanArea } from '../utils/scanArea';
import { describeTowerStatus } from '../utils/towerStatus';

export interface FocusRequest {
  lat: number;
  lon: number;
  seq: number;
}

export interface FitRequest {
  seq: number;
}

export interface MapResetRequest {
  seq: number;
}

export interface ScanBoxRequest {
  box: MapViewport;
  seq: number;
}

interface TowerMapProps {
  sites: TowerSite[];
  selectedSite: TowerSite | null;
  selectedOperator: SiteOperatorGroup | null;
  homePin: HomePin | null;
  showCones: boolean;
  showHomeLine: boolean;
  homeMode: boolean;
  /** Scan box at the current map centre; drawn amber (blocked) or green (ready). */
  scanArea: ScanArea;
  /** OpenStreetMap-mapped communication towers (Overpass overlay). */
  osmTowers: OsmTower[];
  initialCenter: [number, number];
  standardCenter: [number, number];
  focusRequest: FocusRequest | null;
  fitRequest: FitRequest | null;
  resetRequest: MapResetRequest | null;
  scanBoxRequest: ScanBoxRequest | null;
  onViewportChange: (viewport: MapViewport) => void;
  onSelectOperator: (site: TowerSite, operatorKey: string) => void;
  onHomePinSet: (position: { lat: number; lon: number }) => void;
  onHomePinClear: () => void;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function operatorIconMarkup(operator: OperatorInfo, className: string): string {
  const logo = operatorLogoUrl(operator.shortName);
  if (logo) {
    return `<img src="${logo}" alt="" class="${className}" />`;
  }
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class="${className}" style="color:${operator.color}">${operatorGlyphMarkup(operator.shortName)}</svg>`;
}

/**
 * Zoom at or above which a shared mast shows one compact logo button per
 * operator. Below it the site collapses to a count circle that zooms in when
 * clicked, so overlapping masts stay legible.
 */
const EXPAND_ZOOM = 15;

const STATUS_DOT_COLOR: Record<'likely-stale' | 'historical', string> = {
  'likely-stale': '#f97316',
  historical: '#f59e0b',
};

/** Text used for a button's accessible name and hover detail. */
function operatorHoverTitle(group: SiteOperatorGroup): string {
  const tower = group.combined;
  const parts = [group.operator.name];
  if (group.towers.length > 1) parts.push(`${group.towers.length} nodes`);
  parts.push(`${tower.sectors.length} ${tower.sectors.length === 1 ? 'sector' : 'sectors'}`);
  parts.push(tower.bandIds.join(', ') || 'no bands');
  parts.push(`${tower.totalSamples.toLocaleString()} samples`);
  if (group.status !== 'active') parts.push(describeTowerStatus(group.status));
  return parts.join(' · ');
}

/** Keep operator colour for ordinary/undated rows; flag retired/stale ones. */
function statusDotColor(status: TowerStatus, fallback: string): string {
  return status === 'historical' || status === 'likely-stale' ? STATUS_DOT_COLOR[status] : fallback;
}

/**
 * One marker per physical site, sized to leave the map readable:
 * - Single operator: a classic logo pin as a real button.
 * - Shared mast, zoomed in: a slim horizontal rail of logo buttons, one per
 *   distinct operator. Every logo is an independent click target with a hover
 *   name tip; there is no large card covering the map.
 * - Shared mast, zoomed out: a neutral count circle; clicking zooms in.
 */
function siteIcon(
  site: TowerSite,
  selected: boolean,
  selectedOperatorId: string | null,
  faded: boolean,
  expanded: boolean,
): L.DivIcon {
  const entries = site.operators;
  const count = entries.length;

  const classes = [
    'tower-marker',
    count === 1 || !expanded ? 'tower-marker--single' : 'tower-marker--shared',
    count > 1 && !expanded ? 'tower-marker--count' : '',
    selected ? 'tower-marker--selected' : '',
    faded ? 'tower-marker--faded' : '',
    count > 1 ? 'tower-marker--multi' : '',
    site.status === 'historical' ? 'tower-marker--historical' : '',
    site.status === 'likely-stale' ? 'tower-marker--likely-stale' : '',
    site.status === 'mixed' ? 'tower-marker--mixed' : '',
  ]
    .filter(Boolean)
    .join(' ');

  let body: string;

  if (count === 1) {
    const group = entries[0];
    const tower = group.combined;
    const operator = group.operator;
    const color = operator.color;
    const sectorCount = tower.sectors.length;
    const label = `${escapeHtml(operator.shortName)} · ${sectorCount} ${sectorCount === 1 ? 'Sector' : 'Sectors'}`;
    body = `
      <button type="button" class="tower-marker__single" data-op-key="${escapeHtml(group.key)}" data-site-id="${escapeHtml(site.id)}" aria-pressed="${selected}" aria-label="${escapeHtml(operatorHoverTitle(group))}" title="${escapeHtml(operatorHoverTitle(group))}">
        <span class="tower-marker__halo" style="background:${color}"></span>
        <span class="tower-marker__pin" style="border-color:${color}">
          ${operatorIconMarkup(operator, 'tower-marker__logo')}
        </span>
        <span class="tower-marker__label">
          <span style="color:${statusDotColor(group.status, color)}">●</span> ${label}
        </span>
      </button>`;
  } else if (!expanded) {
    const names = entries.map((group) => group.operator.shortName).join(', ');
    const title = `${count} operators share this mast (${names}). Click to zoom in and choose one.`;
    body = `
      <button type="button" class="tower-marker__single" data-action="zoom-site" data-site-id="${escapeHtml(site.id)}" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}">
        <span class="tower-marker__halo" style="background:#38bdf8"></span>
        <span class="tower-marker__pin" style="border-color:#38bdf8">
          <span class="tower-marker__count">${count}</span>
        </span>
        <span class="tower-marker__label">
          <span style="color:#38bdf8">●</span> ${count} ops · zoom in
        </span>
      </button>`;
  } else {
    const buttons = entries
      .map((group) => {
        const tower = group.combined;
        const operator = group.operator;
        const isSelected = tower.id === selectedOperatorId;
        const stateClass =
          group.status === 'historical'
            ? ' shared-op--historical'
            : group.status === 'likely-stale'
              ? ' shared-op--likely-stale'
              : '';
        const dot =
          group.status === 'historical' || group.status === 'likely-stale'
            ? `<span class="shared-op__status" style="background:${STATUS_DOT_COLOR[group.status]}"></span>`
            : '';
        // Duplicate nodes of one brand collapse into a single chip; the tip
        // calls out how many eNB/gNB identities it covers.
        const tip =
          group.towers.length > 1
            ? `${operator.shortName} · ${group.towers.length} nodes`
            : operator.shortName;
        return `<button type="button" class="shared-op${isSelected ? ' shared-op--selected' : ''}${stateClass}" style="--op-color:${operator.color}" data-op-key="${escapeHtml(group.key)}" data-site-id="${escapeHtml(site.id)}" aria-label="${escapeHtml(operatorHoverTitle(group))}" aria-pressed="${isSelected}">
            <span class="shared-op__logo-tile">${operatorIconMarkup(operator, 'shared-op__logo')}</span>
            ${dot}
            <span class="shared-op__tip" role="tooltip">${escapeHtml(tip)}</span>
          </button>`;
      })
      .join('');

    body = `
      <div class="shared-rail" role="group" aria-label="Shared mast — ${count} operators, choose one to inspect">
        ${buttons}
      </div>
      <span class="tower-marker__stem"></span>
      <span class="tower-marker__base"></span>`;
  }

  const html = `<div class="${classes}">${body}</div>`;
  return L.divIcon({ className: 'tower-marker-anchor', html, iconSize: [1, 1], iconAnchor: [0, 0] });
}

function homeIcon(): L.DivIcon {
  return L.divIcon({
    className: 'home-marker-anchor',
    html: '<div class="home-marker"><div class="home-marker__dot"></div></div>',
    iconSize: [1, 1],
    iconAnchor: [0, 0],
  });
}

/** Small dashed slate badge for OpenStreetMap-mapped masts (not operator pins). */
const OSM_TOWER_GLYPH =
  '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21V9"/><path d="M7.5 21h9"/><path d="M12 9 8.5 21M12 9l3.5 12"/><path d="M8.8 6.3a4.5 4.5 0 0 1 6.4 0"/><path d="M6.2 3.8a8 8 0 0 1 11.6 0"/></svg>';

function osmTowerIcon(): L.DivIcon {
  return L.divIcon({
    className: 'osm-tower-marker-anchor',
    html: `<div class="osm-tower">${OSM_TOWER_GLYPH}</div>`,
    iconSize: [1, 1],
    iconAnchor: [0, 0],
  });
}

function osmTowerTooltip(tower: OsmTower): string {
  const parts = [`<strong>OSM mapped ${escapeHtml(tower.kind.toLowerCase())}</strong>`];
  if (tower.operator) parts.push(`Operator: ${escapeHtml(tower.operator)}`);
  if (tower.name) parts.push(escapeHtml(tower.name));
  if (tower.mobilePhone) parts.push(`Mobile phone: ${escapeHtml(tower.mobilePhone)}`);
  parts.push('© OpenStreetMap contributors');
  return parts.join('<br/>');
}

/** Hover card for one direction; multiple bands on the same azimuth are listed together. */
function sectorTooltip(tower: PhysicalTower, sectors: Sector[]): string {
  const first = sectors[0];
  const bands = sectors
    .map((sector) => `${escapeHtml(sector.bandLabel)} · ${Math.round(sector.frequencyMHz)} MHz`)
    .join('<br/>');
  const sectorIds = [...new Set(sectors.map((sector) => sector.sectorId))].join(', ');
  return [
    `<strong>${escapeHtml(tower.operator.name)}</strong>`,
    `Direction: ${first.azimuthDeg}° ${compassPoint(first.azimuthDeg)}`,
    bands,
    `${escapeHtml(first.radio)} · sector ${sectorIds} · ${
      sectors.every((sector) => sector.azimuthSource === 'measured')
        ? 'GPS-measured azimuth'
        : 'Estimated (3-Sector Standard)'
    }`,
  ].join('<br/>');
}

export function TowerMap({
  sites,
  selectedSite,
  selectedOperator,
  homePin,
  showCones,
  showHomeLine,
  homeMode,
  scanArea,
  osmTowers,
  initialCenter,
  standardCenter,
  focusRequest,
  fitRequest,
  resetRequest,
  scanBoxRequest,
  onViewportChange,
  onSelectOperator,
  onHomePinSet,
  onHomePinClear,
}: TowerMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const scanBoxLayerRef = useRef<L.LayerGroup | null>(null);
  const osmLayerRef = useRef<L.LayerGroup | null>(null);
  const markerLayerRef = useRef<L.LayerGroup | null>(null);
  const coneLayerRef = useRef<L.LayerGroup | null>(null);
  const homeLayerRef = useRef<L.LayerGroup | null>(null);
  const lineLayerRef = useRef<L.LayerGroup | null>(null);
  const callbacksRef = useRef({ onViewportChange, onSelectOperator, onHomePinSet, onHomePinClear });
  callbacksRef.current = { onViewportChange, onSelectOperator, onHomePinSet, onHomePinClear };
  const sitesRef = useRef(sites);
  sitesRef.current = sites;
  const [hoveredOperatorIds, setHoveredOperatorIds] = useState<string[]>([]);
  const hoverClearRef = useRef<number | null>(null);
  const [mapZoom, setMapZoom] = useState(15);
  const expanded = mapZoom >= EXPAND_ZOOM;
  const selectedTower = selectedOperator?.combined ?? null;
  const selectedOperatorId = selectedTower?.id ?? null;

  /* Create the map once. */
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const container = containerRef.current;
    const map = L.map(container, {
      center: initialCenter,
      zoom: 15,
      zoomControl: false,
      attributionControl: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    // Draw the scan box under markers so masts and cones stay readable.
    scanBoxLayerRef.current = L.layerGroup().addTo(map);
    osmLayerRef.current = L.layerGroup().addTo(map);
    markerLayerRef.current = L.layerGroup().addTo(map);
    coneLayerRef.current = L.layerGroup().addTo(map);
    lineLayerRef.current = L.layerGroup().addTo(map);
    homeLayerRef.current = L.layerGroup().addTo(map);

    const emitViewport = () => {
      const bounds = map.getBounds();
      callbacksRef.current.onViewportChange({
        south: bounds.getSouth(),
        west: bounds.getWest(),
        north: bounds.getNorth(),
        east: bounds.getEast(),
      });
    };
    map.on('moveend zoomend', emitViewport);
    const syncZoom = () => setMapZoom(map.getZoom());
    map.on('zoomend', syncZoom);
    syncZoom();
    map.on('click', (event: L.LeafletMouseEvent) => {
      if (container.dataset.homeMode === 'true') {
        callbacksRef.current.onHomePinSet({ lat: event.latlng.lat, lon: event.latlng.lng });
      }
    });
    map.on('contextmenu', (event: L.LeafletMouseEvent) => {
      L.DomEvent.preventDefault(event.originalEvent);
      callbacksRef.current.onHomePinSet({ lat: event.latlng.lat, lon: event.latlng.lng });
    });

    mapRef.current = map;
    emitViewport();

    // Keep Leaflet's internal size in sync when the header, sidebar, keyboard
    // or mobile browser viewport changes the container size.
    let resizeFrame = 0;
    const resizeObserver = new ResizeObserver(() => {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => map.invalidateSize());
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      cancelAnimationFrame(resizeFrame);
      if (hoverClearRef.current !== null) {
        window.clearTimeout(hoverClearRef.current);
        hoverClearRef.current = null;
      }
      map.off();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  /* Toggle crosshair cursor for the home-pin tool. */
  useEffect(() => {
    if (containerRef.current) containerRef.current.dataset.homeMode = String(homeMode);
    const map = mapRef.current;
    if (map) map.getContainer().style.cursor = homeMode ? 'crosshair' : '';
  }, [homeMode]);

  useEffect(() => {
    if (fitRequest && sites.length && mapRef.current) {
      const bounds = L.latLngBounds(sites.map((site) => [site.lat, site.lon] as [number, number]));
      mapRef.current.fitBounds(bounds, { padding: [64, 64], maxZoom: 16, animate: true });
    }
    // Only re-fit when explicitly requested (new scan / reset view).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitRequest?.seq]);

  /* Return to the standard Delhi map when the user skips the location prompt. */
  useEffect(() => {
    if (!resetRequest || !mapRef.current) return;
    mapRef.current.setView(standardCenter, 15, { animate: true });
    // Only re-center when explicitly requested.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetRequest?.seq]);

  /* Draw the fixed-size scan box at the current map centre. */
  useEffect(() => {
    const layer = scanBoxLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    const { south, west, north, east } = scanArea.box;
    const rectangle = L.rectangle(
      [
        [south, west],
        [north, east],
      ],
      {
        interactive: false,
        className: `scan-area-box ${scanArea.ready ? 'scan-area-box--ready' : 'scan-area-box--blocked'}`,
        weight: 2,
      },
    );
    rectangle.addTo(layer);
  }, [scanArea]);

  /* OpenStreetMap-mapped communication towers (separate slate badges). */
  useEffect(() => {
    const layer = osmLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    for (const tower of osmTowers) {
      const marker = L.marker([tower.lat, tower.lon], {
        icon: osmTowerIcon(),
        zIndexOffset: -300,
        keyboard: false,
      });
      marker.bindTooltip(osmTowerTooltip(tower), {
        direction: 'top',
        className: 'tower-tooltip osm-tooltip',
        opacity: 1,
      });
      marker.addTo(layer);
    }
  }, [osmTowers]);

  /* Fit the view to the scan box when explicitly requested (scan / zoom helper). */
  useEffect(() => {
    if (!scanBoxRequest || !mapRef.current) return;
    const box = scanBoxRequest.box;
    const bounds = L.latLngBounds([box.south, box.west], [box.north, box.east]);
    mapRef.current.fitBounds(bounds, { padding: [36, 36], maxZoom: 17, animate: true });
    // Only re-fit when explicitly requested.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanBoxRequest?.seq]);

  useEffect(() => {
    if (!focusRequest || !mapRef.current) return;
    const map = mapRef.current;
    map.flyTo([focusRequest.lat, focusRequest.lon], Math.max(map.getZoom(), 15), { duration: 0.7 });
  }, [focusRequest?.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Rebuild markers whenever data, selection or zoom level changes. */
  useEffect(() => {
    const layer = markerLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    // Removing a hovered marker skips its mouseout event, so clear any stale
    // hover here to avoid cones lingering after a filter/selection rebuild.
    if (hoverClearRef.current !== null) {
      window.clearTimeout(hoverClearRef.current);
      hoverClearRef.current = null;
    }
    setHoveredOperatorIds([]);

    const map = mapRef.current;
    const interactiveSelector = '[data-op-key], [data-action]';
    const closestControl = (event: Event): HTMLElement | null => {
      const target = event.target;
      if (!(target instanceof Element)) return null;
      return target.closest<HTMLElement>(interactiveSelector);
    };

    const attachMarkerListeners = (element: HTMLElement) => {
      // Keep map drag, click and context-menu handlers away from the marker UI.
      // These listeners sit on the marker root, after the real button target.
      for (const type of ['mousedown', 'touchstart', 'dblclick', 'contextmenu']) {
        element.addEventListener(type, (event) => {
          event.stopPropagation();
          if (type === 'contextmenu') event.preventDefault();
        });
      }

      element.addEventListener('click', (event) => {
        event.stopPropagation();
        const control = closestControl(event);
        if (!control) return;
        const sitesNow = sitesRef.current;
        const targetSite = sitesNow.find((candidate) => candidate.id === control.dataset.siteId);
        if (!targetSite) return;

        if (control.dataset.action === 'zoom-site') {
          map?.flyTo([targetSite.lat, targetSite.lon], EXPAND_ZOOM, { duration: 0.45 });
          return;
        }

        const operatorKey = control.dataset.opKey;
        if (operatorKey && targetSite.operators.some((group) => group.key === operatorKey)) {
          callbacksRef.current.onSelectOperator(targetSite, operatorKey);
        }
      });

      element.addEventListener('mouseover', (event) => {
        const control = closestControl(event);
        if (!control) return;
        if (hoverClearRef.current !== null) {
          window.clearTimeout(hoverClearRef.current);
          hoverClearRef.current = null;
        }
        const sitesNow = sitesRef.current;
        const targetSite = sitesNow.find((candidate) => candidate.id === control.dataset.siteId);
        if (!targetSite) return;

        if (control.dataset.opKey) {
          const group = targetSite.operators.find((candidate) => candidate.key === control.dataset.opKey);
          if (group) setHoveredOperatorIds([group.combined.id]);
          return;
        }
        if (control.dataset.action === 'zoom-site') {
          setHoveredOperatorIds(targetSite.operators.map((group) => group.combined.id));
        }
      });

      element.addEventListener('mouseout', (event) => {
        const control = closestControl(event);
        if (!control) return;
        const related = event.relatedTarget;
        if (related instanceof Node && control.contains(related)) return;
        if (hoverClearRef.current !== null) window.clearTimeout(hoverClearRef.current);
        hoverClearRef.current = window.setTimeout(() => {
          hoverClearRef.current = null;
          setHoveredOperatorIds([]);
        }, 110);
      });
    };

    for (const site of sites) {
      const selected = site.id === selectedSite?.id;
      const faded = !!selectedSite && !selected;
      const samples = site.towers.reduce((sum, tower) => sum + tower.totalSamples, 0);
      const marker = L.marker([site.lat, site.lon], {
        icon: siteIcon(site, selected, selectedOperatorId, faded, expanded),
        zIndexOffset: selected ? 1000 : faded ? -100 : samples > 150 ? 100 : 0,
        interactive: false,
        keyboard: false,
      });
      marker.addTo(layer);
      const element = marker.getElement();
      if (element) attachMarkerListeners(element);
    }
  }, [sites, selectedSite?.id, selectedOperatorId, expanded]);

  /*
   * 120° sector wedges for the selected operator and hovered operators.
   * Multiple bands sharing one azimuth are merged into a single cone —
   * otherwise Jio's n78 + n28 + B40 rows stack three blue fills on the same
   * sector and turn nearly black. Remaining overlaps use light shades.
   */
  useEffect(() => {
    const layer = coneLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!showCones) return;

    const activeIds = new Set<string>(hoveredOperatorIds);
    if (selectedTower) activeIds.add(selectedTower.id);
    const visibleOperators = sites.flatMap((site) =>
      site.operators.map((group) => group.combined),
    );
    const activeTowers = visibleOperators.filter((tower) => activeIds.has(tower.id));
    if (activeTowers.length === 0) return;

    interface Cone {
      tower: PhysicalTower;
      azimuthDeg: number;
      sectors: Sector[];
      radius: number;
      wedge: Wedge;
    }
    const grouped = new Map<string, Cone>();
    for (const tower of activeTowers) {
      for (const sector of tower.sectors) {
        const azimuthDeg = Math.round(sector.azimuthDeg);
        const key = `${tower.id}-${azimuthDeg}`;
        const existing = grouped.get(key);
        if (existing) {
          existing.sectors.push(sector);
          if (sector.radio === 'NR') existing.radius = 420;
          existing.wedge.radiusM = existing.radius;
          continue;
        }
        const radius = sector.radio === 'NR' ? 420 : 330;
        grouped.set(key, {
          tower,
          azimuthDeg,
          sectors: [sector],
          radius,
          wedge: {
            center: { lat: tower.lat, lon: tower.lon },
            azimuthDeg,
            radiusM: radius,
            halfAngleDeg: 60,
          },
        });
      }
    }
    const cones = [...grouped.values()];

    // Pairwise overlap detection between the deduplicated wedges.
    const neighbours: number[][] = cones.map(() => []);
    for (let i = 0; i < cones.length; i += 1) {
      for (let j = i + 1; j < cones.length; j += 1) {
        if (wedgesOverlap(cones[i].wedge, cones[j].wedge)) {
          neighbours[i].push(j);
          neighbours[j].push(i);
        }
      }
    }

    // Light, transparent shades. Even three stacked wedges stay readable.
    const SHADES = [0.06, 0.1, 0.14];
    const assigned = new Array<number>(cones.length).fill(-1);
    for (let i = 0; i < cones.length; i += 1) {
      if (neighbours[i].length === 0) continue;
      const used = new Set<number>();
      for (const j of neighbours[i]) {
        if (j < i) used.add(assigned[j] === -1 ? 1 : assigned[j]);
      }
      let shade = 0;
      while (used.has(shade)) shade += 1;
      assigned[i] = Math.min(shade, SHADES.length - 1);
    }

    cones.forEach((cone, index) => {
      const { tower, azimuthDeg, sectors, radius } = cone;
      const fill = assigned[index] === -1 ? 0.09 : SHADES[assigned[index]];
      const color = tower.operator.color;
      const ring = L.polygon(
        sectorWedgePoints(tower, azimuthDeg, radius).map((p) => [p.lat, p.lon] as [number, number]),
        {
          color,
          weight: 1.5,
          opacity: 0.85,
          fillColor: color,
          fillOpacity: fill,
          dashArray: '5 5',
          interactive: !homeMode,
        },
      );
      ring.bindTooltip(sectorTooltip(tower, sectors), { sticky: true, className: 'tower-tooltip', opacity: 1 });
      ring.on('mouseover', () => {
        if (hoverClearRef.current !== null) {
          window.clearTimeout(hoverClearRef.current);
          hoverClearRef.current = null;
        }
        setHoveredOperatorIds([tower.id]);
        ring.setStyle({ fillOpacity: Math.min(0.28, fill + 0.14), weight: 2.5, opacity: 1 });
        ring.bringToFront();
      });
      ring.on('mouseout', () => {
        if (hoverClearRef.current !== null) window.clearTimeout(hoverClearRef.current);
        hoverClearRef.current = window.setTimeout(() => {
          hoverClearRef.current = null;
          setHoveredOperatorIds([]);
        }, 110);
        ring.setStyle({ fillOpacity: fill, weight: 1.5, opacity: 0.85 });
      });
      ring.addTo(layer);
    });
  }, [sites, selectedTower?.id, hoveredOperatorIds, showCones, homeMode]);

  /* Rooftop pin and dashed line-of-sight link. */
  useEffect(() => {
    const homeLayer = homeLayerRef.current;
    const lineLayer = lineLayerRef.current;
    if (!homeLayer || !lineLayer) return;
    homeLayer.clearLayers();
    lineLayer.clearLayers();

    if (homePin) {
      const marker = L.marker([homePin.lat, homePin.lon], {
        icon: homeIcon(),
        zIndexOffset: 900,
        title: 'Rooftop pin — click to remove',
      });
      marker.bindTooltip('<strong>Home / Rooftop</strong><br/>Click to remove', {
        direction: 'top',
        offset: [0, -14],
        className: 'home-tooltip',
        opacity: 1,
      });
      marker.on('click', (event: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(event.originalEvent);
        callbacksRef.current.onHomePinClear();
      });
      marker.addTo(homeLayer);
    }

    if (homePin && selectedTower && showHomeLine) {
      const distance = haversineDistance(homePin, selectedTower);
      const bearing = bearingDegrees(homePin, selectedTower);
      const line = L.polyline(
        [
          [homePin.lat, homePin.lon],
          [selectedTower.lat, selectedTower.lon],
        ],
        {
          color: '#38bdf8',
          weight: 2,
          opacity: 0.9,
          dashArray: '9 8',
          interactive: false,
        },
      );
      line.bindTooltip(
        `<strong>${escapeHtml(formatDistance(distance))}</strong> · ${Math.round(bearing)}° ${compassPoint(bearing)}`,
        { permanent: true, direction: 'top', className: 'home-tooltip', opacity: 1 },
      );
      line.addTo(lineLayer);
    }
  }, [homePin, selectedTower, showHomeLine]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" aria-label="Interactive tower map" />
      <div className="pointer-events-none absolute bottom-3 left-3 z-[500] hidden rounded-lg border border-line bg-panel/75 px-2.5 py-1.5 text-[10px] text-tertiary backdrop-blur sm:block">
        OpenStreetMap tiles · OpenCelliD cells · 3GPP TS 36.101 / 38.104 decoding
      </div>
    </div>
  );
}
