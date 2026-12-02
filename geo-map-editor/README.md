# Geographic Map Editor (Client-Side)

Lightweight Single Page Application for interactive geographic region editing, data assignment, and map visualization. Runs entirely in the browser.

## Features (V1)

- Upload Shapefile ZIP (via shpjs) → polygons rendered on Leaflet
- Upload multiple CSV files → independent datasets with their own assignments
- **Merge Regions** mode: select any polygons (adjacent or distant) into logical regions
- Undo last merge / Reset all merges
- **Assign Data** mode: link a CSV row to any logical region
- **Select Colors** mode: min/max color pickers with live gradient
- Numerical values shown on the map + legend
- Export current map view as high-resolution PNG (html-to-image)
- Original geometries never mutated

## How to run

Because the app uses ES modules, it must be served over HTTP (not `file://`).

```bash
# From the project root
npx serve .
# or
python -m http.server 8000
```

Then open http://localhost:3000 (or 8000) in a modern browser.

## Suggested workflow

1. Upload a Shapefile ZIP (e.g. IBGE municipalities of Bahia).
2. Upload one or more CSV files that contain a numeric column.
3. Switch to **Merge Regions**, click polygons, press **Enter** to merge (or use the console `doMerge()`).
4. Switch to **Assign Data**, click a region, then click a CSV row.
5. Switch to **Select Colors** and adjust the gradient.
6. Click **Export PNG**.

## Keyboard shortcuts

- `Enter` – confirm merge (when ≥2 regions selected)
- `Esc` – clear selection
- `Ctrl/Cmd + Z` – undo last merge

## Architecture notes

- `state.js` – single source of truth
- `geo.js` – Shapefile loading + logical region management (merges/undo)
- `data.js` – CSV parsing + independent assignments + color interpolation
- `map.js` – Leaflet rendering, selection styling, PNG export
- `main.js` – UI wiring

Logical regions hold references to original feature IDs. Geometry is only assembled on demand for display. This makes undo trivial and keeps the original data immutable.

## Libraries (CDN)

- Leaflet 1.9
- shpjs
- PapaParse
- html-to-image
- Turf.js (available but used minimally)

## Test data

Works well with the official IBGE municipal Shapefile for Bahia (or any Brazilian municipality Shapefile). Pair it with a CSV that has a municipality identifier and a numeric column.
