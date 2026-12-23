<div align="center">

# CellScope RF

**Map cellular towers, decode 4G/5G radio identifiers, and explore spectrum coverage from your browser.**

[![React](https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-3-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Leaflet](https://img.shields.io/badge/Leaflet-1.9-199900?style=flat-square&logo=leaflet&logoColor=white)](https://leafletjs.com/)
[![Static Site](https://img.shields.io/badge/deploy-static%20site-10B981?style=flat-square&logo=netlify&logoColor=white)](#deploying)

</div>

CellScope RF is a static single-page app for exploring cellular infrastructure. It scans live
[OpenCelliD](https://opencellid.org/) data from a fixed 1.5 km × 1.5 km box at the map centre, merges raw
cell rows into physical towers, and turns 3GPP identifiers into readable operators, bands, channels,
sectors and estimated site hosts. Completed scans are cached in the browser, so reloading or revisiting
an area does not spend OpenCelliD credits again.

There is **no backend and no database** — everything runs in the browser and deploys to any static host.

## Contents

- [Highlights](#highlights)
- [Quick start](#quick-start)
- [Using the app](#using-the-app)
- [How it works](#how-it-works)
- [Project structure](#project-structure)
- [Deploying](#deploying)
- [Accuracy and limitations](#accuracy-and-limitations)
- [Scripts](#scripts)
- [Attribution](#attribution)

## Highlights

- **Credit-conscious live scan** — queries `GET /cell/getInArea` for a fixed **1.5 km × 1.5 km box** at
  the map centre. OpenCelliD bills **1 credit per returned cell**, so the app first pre-counts the box
  with `getInAreaSize` (flat 2 credits): you see the exact cell count and price before any rows are
  fetched, and empty boxes are skipped entirely (only the 2-credit count is spent). A visible scan box
  turns **amber** when the view is too broad and **green** when it is ready to scan. Scans are capped at
  150 cells / 12 requests per box.
- **Browser scan cache** — successful scans are saved in `localStorage` and restored after reload or a
  return visit. Rescanning an area already saved in this browser reuses the local records instead of
  spending credits again.
- **OpenStreetMap tower overlay** — a free, keyless layer (Overpass API) shows communication masts
  mapped in OpenStreetMap near the scan box, with operator tags where available. Results are cached per
  ~400 m grid cell for 7 days to stay polite to the rate-limited public instances.
- **Telecom dictionary** — maps public Indian MCC/MNC assignments (213 across MCC 404 and 405) plus
  selected global pairs to real operators, circles and brand colours. Retired brands such as Aircel,
  Uninor, Tata Docomo, Idea, Vodafone, Loop, S Tel and Reliance Communications keep their real names
  instead of showing as "Other".
- **Radio decoder** — converts EARFCN / NRARFCN to LTE and NR bands using 3GPP TS 36.101 / 38.104,
  extracts eNB (28-bit ECI) and gNB (36-bit NCI, 22–28-bit gNB lengths), labels radio technology and
  fills missing sectors with the standard 3-sector azimuth layout (20° / 140° / 260°).
- **Tower aggregation** — groups records by MCC + MNC + TAC/LAC, shared eNB/gNB identity or 250 m
  proximity, uses a sample-weighted centroid and de-duplicates sectors by sector ID + radio + band.
- **Shared masts, one operator at a time** — towers within 75 m form one physical site. Zoomed out, a
  shared mast is a count circle; at zoom 15+ it expands to a slim rail of circular operator logos. Each
  logo is its own button: hover/focus for the operator name, click to inspect only that operator's
  cells, and click again to close. Multiple eNB/gNB identities of one brand combine into one view.
- **Estimated tower host & tenants** — the inspector names the likely passive-infrastructure host
  (for example **Indus Towers**) with a confidence level, tenant chips and a clear **Estimated** badge.
  OpenCelliD does not publish ownership, so this is always shown as an inference, never a fact.
- **History & likely-stale filtering** — retired PLMNs and dated rows outside the 6-month / 1-year
  window are hidden behind **Show historical towers**. Undated rows using retired technology or
  implausible bands (Jio 2G/3G, Airtel/Vi 3G, non-Jio bands for Jio) are dropped per sector behind
  **Show likely-stale bands**. Plausible undated towers stay visible and are labelled **Undated**.
- **Sector cones** — transparent 120° wedges are drawn only for the selected or hovered mast. Bands
  sharing an azimuth merge into one cone, and hovering a wedge lists its bands and frequencies.
- **Rooftop tools** — set a rooftop pin from the header, the map toolbar or a right-click; the
  inspector shows distance, compass bearing, carrier frequency and free-space path loss to the selected
  mast.
- **Light & AMOLED dark themes** — starts in a clean light theme; the header toggle switches to a
  pitch-black AMOLED theme with inverted OSM tiles. The choice persists in `localStorage`.
- **Responsive layout** — collapsible filters/legend sidebar, slide-over inspector on small screens,
  and an optional mobile overlay for the sidebar.

## Quick start

**Requirements:** Node.js 18+ (20 LTS recommended) and npm.

```bash
git clone https://github.com/lenvthank-source/cellmapper.git
cd cellmapper
npm install
npm run dev
```

Open the URL printed by Vite (default `http://localhost:5173`).

The app opens with an **empty map on the light theme** and asks whether to use your browser location.
Choosing **Use my location** centres the map on your area and sets a rooftop pin. Choosing **Not now**
keeps the standard Delhi map and leaves a reminder to enable location later.

To load towers:

1. Get a free API key from [OpenCelliD](https://opencellid.org/).
2. Paste it into the **OpenCelliD API key** field in the header.
3. If the scan box is amber, press **Zoom to scan box** or zoom in manually until it turns green.
4. Press **Scan Area** (the satellite button).

Your key is saved only in this browser's `localStorage`. The app has no server and never receives it.
Your location is used only in the browser to centre the map and set the rooftop pin.

## Using the app

### Scanning

- A scan covers the fixed **1.5 km × 1.5 km box** at the map centre. OpenCelliD's Area API bills
  **1 credit per returned cell** (`getInArea`), so every scan starts with a cheap **cell pre-count**
  (`getInAreaSize`, 2 credits) that reports the exact number of cells in the box — and the exact price
  of fetching them — before anything else is spent.
- If the counter finds **0 cells**, the scan is skipped: only the 2-credit count is used, and the empty
  result is cached so re-scanning that box stays free.
- Whole cities and countries cannot be scanned in one request. When the map view is too broad, the box
  turns amber, the message says **“Choose a specific area”**, and **Zoom to scan box** is offered as a
  one-click way to zoom to a valid search area. No API request is made while the box is amber.
- When the view is specific enough, the box turns green and **Scan Area** becomes available. At most
  **150 cells** (3 pages of 50) are fetched per scan; denser boxes are reported as partial so you can
  pan to neighbouring spots.
- Successful scans are stored in this browser's `localStorage`. Reloading restores the last saved scan,
  and pressing **Scan Area** again over the same area uses the cache instead of sending another request.
- The app keeps up to 24 saved scan boxes. Older boxes are dropped first, so storage stays within the
  browser's local-storage limits. Clearing site data removes the cache.
- The header credit meter is a **local estimate** based on scans made in this browser (pre-counts and
  per-cell fetches are tracked exactly); OpenCelliD does not expose a balance endpoint.
- Cells without dates are normal from the JSON API. They still appear when their technology and band
  are plausible for the operator.

### OSM tower overlay

- Enable **Show OSM mapped towers** in the sidebar to draw OpenStreetMap communication masts near the
  scan box as small dashed slate badges (hover for operator/name when tagged).
- The layer queries the free Overpass API — no key, no credits. Public instances are shared and
  rate-limited, so results are cached per ~400 m grid cell for 7 days and requests are debounced while
  you pan. If Overpass is busy the overlay quietly keeps the last results and retries as the box moves.
- OSM tower mapping is sparse in many countries (especially India); treat it as a complement to
  OpenCelliD, not a replacement.

### Reading the map

- The dashed box at the map centre is the fixed scan area: amber means zoom in first, green means
  **Scan Area** can run.
- Each circle pin is a physical mast with an operator logo and sector count.
- A circle with a number is a shared mast with several operators. Click it to zoom in and expand the
  logo rail, or zoom in manually to see the individual operator buttons.
- Selecting an operator keeps that mast in focus, fades other sites to 30% and opens the inspector.
  Clicking the same operator again clears the selection.
- Selecting a tower draws its sector cones. Hovering a wedge shows direction, bands, frequency and
  whether the azimuth was measured or estimated.

### Filters & legend

The sidebar controls:

- **Time window** — active within 6 months or 1 year.
- **Show historical towers** — reveals retired PLMNs and dated rows outside the window.
- **Show likely-stale bands** — reveals undated sectors that look incompatible with the operator's
  current network.
- **Operators, radios and bands** — filter what is displayed; each row shows how many towers or cells
  are affected.
- **Map overlays** — toggle sector cones, the dashed rooftop-to-mast line, and the OpenStreetMap tower
  overlay (with a live count / status line).

Filtering happens in two stages: the site is first built from all of its towers (so the inferred host
and tenants stay stable), then filters are applied per tower and per sector.

## How it works

```
Map viewport
    │
    ▼
src/utils/scanArea.ts         1.5 km box + zoom-in guard
    │                         (cache hit → skip OpenCelliD entirely)
    ▼
src/utils/scanCache.ts        load/save successful scans in localStorage
    │
    ▼
src/utils/opencellid.ts       getInAreaSize pre-count (2 credits) → exact price,
    │                         empty boxes skipped; then getInArea rows at
    │                         1 credit per returned cell; decode identifiers
    │
    ├──▶ src/utils/osmTowers.ts   optional OSM mast overlay (Overpass, cached)
    │
    ▼
src/utils/towerAggregator.ts  merge rows into physical towers + sectors
    │
    ▼
src/utils/towerSites.ts       cluster towers within 75 m into sites
    │                         attach inferred host + operator groups
    ▼
src/utils/towerCompanies.ts   host inference (Indus Towers, Jio/Altius, BSNL, …)
    │
    ▼
src/App.tsx                   apply filters, project sites to visible towers
    │
    ├──▶ TowerMap.tsx         Leaflet markers, scan box, shared-mast rail, cones
    └──▶ TowerInspector      operator switcher, host card, sectors, line of sight
```

### Tower status

| Status | Rule |
| --- | --- |
| **Active** | Dated row inside the selected 6-month / 1-year window. |
| **Undated** | No timestamp from the API, but radio and band are plausible for the operator. |
| **Likely stale** | Undated sector using retired tech or a band the operator does not hold; hidden per sector unless enabled. |
| **Historical** | Retired PLMN/brand, or dated row outside the active window; hidden unless enabled. |

When a timestamp is present, the newest of `updated` and `created` is used. The parser accepts Unix
seconds, milliseconds and ISO strings.

## Project structure

```text
.
├── index.html
├── public/
│   └── logos/                  # local operator logos (Jio, Airtel, Vi, BSNL)
├── src/
│   ├── App.tsx                 # app shell, scan flow, filtering and selection
│   ├── components/
│   │   ├── Header.tsx          # branding, API key input, credits, scan, theme
│   │   ├── Sidebar.tsx         # filters, status toggles, operator legend
│   │   ├── TowerMap.tsx        # Leaflet map, markers, shared-mast rail, cones
│   │   ├── TowerInspector.tsx  # operator view, host card, sectors, rooftop tools
│   │   ├── OperatorLogo.tsx
│   │   ├── OperatorGlyph.tsx
│   │   └── Toasts.tsx
│   ├── data/
│   │   ├── telecomDictionary.ts # MCC/MNC registry, bands, plausibility rules
│   │   ├── operatorLogos.ts
│   │   └── operatorGlyphs.ts
│   ├── types/telecom.ts
│   ├── utils/
│   │   ├── scanArea.ts         # fixed 1.5 km scan box, zoom guard
│   │   ├── scanCache.ts        # localStorage cache of completed scans
│   │   ├── osmTowers.ts        # Overpass client + grid cache for OSM masts
│   │   ├── opencellid.ts       # Area API client, pre-count, per-cell billing
│   │   ├── towerAggregator.ts  # record → physical tower + sectors
│   │   ├── towerSites.ts       # site clustering and operator grouping
│   │   ├── towerCompanies.ts   # host/tenant inference
│   │   ├── towerStatus.ts      # status + reason classification
│   │   └── geoMath.ts          # distances, bearings, wedges, FSPL
│   ├── index.css               # theme tokens, markers, shared-mast rail
│   └── main.tsx
├── package.json
├── tailwind.config.js
├── vite.config.ts
└── tsconfig.json
```

## Deploying

The production build is a set of static files. No server runtime is required.

```bash
npm run build     # type-check + bundle into dist/
npm run preview   # verify the production build locally
```

Upload the **`dist/`** folder to any static host:

| Host | Setup |
| --- | --- |
| **Netlify** | Drag `dist/` into [Netlify Drop](https://app.netlify.com/drop), or connect the repo with build command `npm run build` and publish directory `dist`. |
| **Vercel** | Import the repo; Vite is detected automatically (build `npm run build`, output `dist`). |
| **Cloudflare Pages** | Connect the repo; build command `npm run build`, output directory `dist`. |
| **GitHub Pages** | Build with an Actions workflow and deploy `dist`. For a project page served at `/<repo>/`, set `base: '/<repo>/'` in `vite.config.ts`. |
| **Firebase Hosting** | Set the public directory to `dist` and deploy. |

Notes:

- The app uses a single route, so no SPA history fallback is required.
- Serve it over HTTP(S); opening `dist/index.html` via `file://` will not work.
- Geolocation (“Use my location”) requires HTTPS, which the hosts above provide automatically.
- OpenCelliD sends `Access-Control-Allow-Origin: *`, so browser-side scans work from a static host.
- There is no API-key proxy. Each visitor supplies their own key in the header; do not embed a private
  key in the frontend bundle.
- OpenStreetMap's public tile server is fine for personal/low-traffic use. For a public or high-traffic
  deployment, switch to a commercial tile provider (MapTiler, Stadia Maps, Thunderforest, etc.).

## Accuracy and limitations

- **Coverage is not complete.** OpenCelliD is community-contributed; an empty scan does not mean there
  is no mobile service in the area.
- **Timestamps are usually missing.** OpenCelliD's `getInArea` JSON does not include `created` or
  `updated` fields. Undated rows are shown as **Undated**, and likely-stale detection relies on
  technology/band plausibility rather than age.
- **Azimuths are often estimates.** Only GPS-tagged field measurements supply a measured azimuth;
  otherwise the standard 3-sector layout is shown and labelled as estimated.
- **Site host inference is heuristic.** It uses the operator mix reported at the site (excluding
  retired brands) and never claims to confirm ownership. Real tenancy can differ.
- **Free-space path loss** is an ideal-air estimate; buildings, foliage and antenna height add loss.
- **Credit meter is local.** Pre-counts and per-cell fetches are tracked exactly in this browser and
  reset daily, but the meter is not an OpenCelliD account balance.
- **OpenCelliD data freshness is community-driven.** Coverage varies widely by country and radio
  technology; Indian 5G NR observations, for example, are currently sparse to non-existent. Contributing
  drive tests (e.g. the Tower Collector app, which uploads to OpenCelliD) is the only way to make the
  data fresher — no other free source publishes per-cell area data.
- **OSM overlay is sparse and rate-limited.** OpenStreetMap maps communication masts unevenly (very
  few in India), and the public Overpass instances throttle heavy use. The app caches results for 7
  days and fails quietly rather than hammering the API.
- **Cached scans are local too.** Saved scans live only in that browser's `localStorage`, are not
  synced between devices, and can become outdated as OpenCelliD changes. Clear site data to force a
  fresh scan.
- **Some cells are ambiguous.** Unmapped MCC/MNC pairs fall back to an "Unmapped" operator label, and
  raw cells missing usable identifiers are skipped.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server with HMR. |
| `npm run build` | Run `tsc --noEmit` and bundle the app into `dist/`. |
| `npm run preview` | Serve the production build locally. |
| `npm run typecheck` | Run TypeScript in check-only mode. |

## Attribution

- Cell data: [OpenCelliD](https://opencellid.org/) (Open Database License).
- Map tiles: [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.
- Radio band specifications: 3GPP TS 36.101 (LTE) and TS 38.104 (NR).
- Operator names, colours and logos belong to their respective owners and are used here only to identify
  the operator a tower record refers to. This project is not affiliated with or endorsed by any operator,
  tower company, OpenCelliD or OpenStreetMap.
