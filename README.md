# CellScope RF — Cellular Tower & Spectrum Explorer

Single-page React + TypeScript + Tailwind + Leaflet application for mapping nearby cellular towers,
merging multi-sector radio records into physical masts, and decoding telecom identifiers.

## Run locally

```bash
npm install
npm run dev
```

Open the URL printed by Vite (default `http://localhost:5173`). The app starts with an empty map
(no towers loaded) on the light theme. Paste an OpenCelliD API key in the top bar and press
**Scan Area** to load live cells around the current map view.

## Features

- **OpenCelliD live scan** using `GET /cell/getInArea` (the Area API; the single-cell Geolocation API is
  not used). API keys are kept in `localStorage`. A scan automatically focuses on a **~2 km box at the
  map centre** and paginates up to 150 cells: OpenCelliD allows 4 km² and 50 cells per request, but also
  charges roughly 37 credits for a 3 km² request against a 1,000-credit/day allowance. Tiling a whole city
  would exhaust the daily quota in one click, so pan/zoom and rescan to cover other spots. The UI shows the
  focused area, estimated credits, and the current dataset state (empty vs OpenCelliD results).
- **Telecom dictionary** mapping all 213 public Indian MCC/MNC assignments (87 on MCC 404, 126 on MCC 405)
  plus selected global pairs to operators, circles and brand colours. Retired brands — Aircel, Uninor,
  Tata Docomo, Idea, Vodafone, Loop, S Tel, Etisalat DB, Videocon and legacy Reliance Communications —
  keep their real names so old cell IDs never fall back to "Other IN". Also decodes EARFCN/NRARFCN to
  LTE/NR bands from 3GPP TS 36.101 / 38.104, extracts eNB (28-bit ECI) and gNB (36-bit NCI with 22–28 bit
  gNB lengths), and infers 3-sector azimuths (20° / 140° / 260°).
- **Tower aggregation** by MCC + MNC + TAC/LAC, shared eNB/gNB identity or 250 m Haversine proximity,
  with a sample-weighted centroid and sector de-duplication by sector ID + radio + band.
- **Distinct operator identity** — the four main Indian operators get their own colour (Jio blue, Airtel
  red, Vi magenta, BSNL green) and their **original logo** inside each map pin and sidebar legend row.
  Logos are served locally from `public/logos`; BSNL uses a transparent SVG with the white box, slogan
  and overlapping grey disc removed. Unknown operators fall back to original abstract glyphs. Logos are
  used for identification only and remain the trademarks of their respective owners.
- **Shared masts with individually selectable operators** — towers reported within 75 m share one physical
  site. Zoomed out, a shared mast collapses to a neutral count circle; clicking it zooms in. At zoom 15+
  it becomes a slim horizontal rail of operator logos on a short stem to the site (about 38 px tall, so
  it does not cover nearby map detail). Each circular logo is a separate button: hover or focus it for
  the operator name, click **Jio** for Jio's cells or **Airtel** for Airtel's, and click the same logo
  again to close the inspector. The inspector keeps the selected operator in focus and offers only a
  compact "Operators on this mast" switcher, not a dump of every operator's history. Several eNB/gNB
  identities of one brand on the same mast combine into a single logo button and inspector view.
- **Tower host & tenants (estimated)** — the inspector shows the likely passive-infrastructure host
  (for example **Indus Towers**) and its current tenants. OpenCelliD never publishes mast ownership, so
  this is always an explicitly labelled estimate: Airtel + Vi tenancy points to Indus, single-tenant Jio
  sites to Jio / Summit Digitel (Altius), single-tenant BSNL to operator-owned infrastructure, and
  ambiguous mixes show "Host not identifiable" rather than guessing. Every host estimate carries an
  "Estimated" badge, a confidence level and a caveat. Retired brands are excluded from the tenant list.
- **Age, history & likely-stale filters** — choose "active within 6 months" or "1 year".
  - Retired brands (Aircel, Uninor, Tata Docomo, legacy Reliance, Idea, Vodafone, etc.) are detected from
    the cell's MCC/MNC identifier and hidden unless **Show historical towers** is on.
  - Dated rows older than the window are hidden behind the same toggle.
  - The OpenCelliD JSON API does **not** include `created`/`updated` timestamps (only the CSV dumps do).
    The parser accepts Unix seconds/milliseconds or ISO strings whenever a response provides them, but
    live API rows are normally **undated**. Undated rows using retired tech — Jio 2G/3G, Airtel/Vi 3G, or
    LTE/NR bands Jio does not hold in India — are hidden per band as **likely stale** unless "Show
    likely-stale bands" is enabled. Plausible undated rows stay visible, marked **Undated** in the
    inspector rather than pretending to be confirmed Active. Hidden towers/bands are counted in the
    sidebar.
- **Map UI** with logo markers, sector counts, rooftop pin (right-click or "Set Home Pin"), dashed
  distance/bearing line and a slide-over inspector showing merged sectors, RSRP/SINR, distance, compass
  bearing and free-space path loss. Selecting an operator focuses it: all other sites fade to 30% and
  the inspector opens; clicking the same operator again clears focus and closes the inspector.
- **Hoverable sector cones** — 120° wedges are drawn only for the selected/hovered mast (toggle in the
  sidebar) to avoid covering the map with every sector at once. Hovering a wedge shows that direction's
  band(s) and frequency. Bands sharing one azimuth are merged into a single wedge, so Jio's n78/n28/B40
  layers no longer stack into near-black blue; remaining overlaps use light, transparent fills.
- **Light & dark themes** — toggle in the header. Dark mode is a pitch-black AMOLED theme (pure `#000`
  surfaces, inverted OSM tiles); light mode uses white panels on a slate background. The app starts
  on the light theme; a toggle in the header switches to dark, and the choice is saved in `localStorage`.
- **Collapsible sidebar** — the filters & legend panel toggles from the header on any screen size, and the
  map reclaims the space when it is collapsed. On phones it slides in as an overlay.
- **Credit meter** — the header shows an estimated credits-left counter for the day. OpenCelliD does not
  expose a balance endpoint, so this is a local estimate (≈47 credits per focused scan) that resets daily.

## Useful scripts

```bash
npm run build      # type-check + production bundle
npm run typecheck  # type-check only
npm run preview    # serve the production build
```

## Notes

- Azimuths are inferred from the standard 3-sector layout (20° / 140° / 260°); inferred values are
  labelled "Estimated (3-Sector Standard)" in the inspector and sector tooltips.
- Free-space path loss is an ideal-air estimate; real links add clutter, foliage and antenna-height loss.
- Be mindful of OpenCelliD's daily credit quota — a single scan is capped at ~180 estimated credits, 12
  requests, and 3 pages. If the dashboard shows 0 Geolocation API requests, that is expected: this app only
  calls the Area API.
- The map starts empty at Dwarka Sector 28, New Delhi — there is no bundled demo dataset and no
  reset-demo button. Enter your OpenCelliD key and press **Scan Area** (or pan/zoom and rescan) to load
  towers; the badge next to the map tools shows whether towers are loaded or a scan found no cells.
- **Timestamps**: OpenCelliD's `getInArea` JSON currently returns no `created`/`updated` fields. The CSV
  dumps do, in Unix seconds, and the parser handles those (or ISO strings) if you feed rows that contain
  them. Without a date, status is "Undated" unless the technology/band is implausible for that operator.
- **Tower-host inference** is heuristic, not authoritative. It uses only the operator mix reported by
  cells at the site (after excluding retired brands) and never claims to confirm ownership. Real-world
  tenancy can differ (rooftop sites, operator-owned builds, circle-level exceptions).
- Coverage varies: OpenCelliD is a community-contributed dataset, not a complete tower inventory. An
  empty result does not mean there is no mobile service. Fatal API errors (invalid key, 429 quota, CORS,
  invalid payload) are now shown instead of being misreported as "No cells in this view".
