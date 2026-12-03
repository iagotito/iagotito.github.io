# Geographic Map Editor (Client-Side)

Lightweight Single Page Application for interactive geographic region editing, data assignment, and map visualization. Runs entirely in the browser.

## Features

The interface is in Brazilian Portuguese only.

- Import a map from the map area (button or drag and drop): Shapefile ZIP, GeoJSON or a saved session
- Import multiple CSV files, paste cells copied from a spreadsheet (**Colar da planilha** or Ctrl+V; percentages are kept), or type tables by hand → independent datasets with their own assignments
- **Unir regiões** mode: select any polygons (adjacent or distant) into logical regions
- Undo last merge / Reset all merges
- **Vincular dados** mode: link a table row to any logical region
- **Cores** mode, with three scale types per table:
  - *Gradiente contínuo*: interpolates from the min to the max color
  - *Gradiente em faixas*: splits the gradient into N equal intervals between min and max
  - *Faixas personalizadas*: each interval and color set by hand (ends inclusive, empty end = no limit)
- Region names and values on the map (checkboxes at the bottom right) + legend
- Export as session ZIP (re-importable), PNG image with legend, or GeoJSON (re-importable)
- Original geometries never mutated

Table edits and color settings reach the map only after clicking **Aplicar no mapa**. Imports, merges, assignments and switching tables update it right away.

## Session ZIP

| File | Content |
|------|---------|
| `session.json` | Regions, merge history, tables, links and colors (read on import) |
| `map.geojson` | Original map geometry (read on import) |
| `dados/*.csv` | Copy of each table |
| `vinculos.csv` | Copy of the region ↔ row links |

Editing the CSV copies inside the ZIP does not change what is imported.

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

1. Import a map (e.g. IBGE municipalities of Bahia).
2. Import a CSV with a numeric column, or click **Adicionar linhas manualmente**.
3. Switch to **Unir regiões**, click polygons, press **Enter** to merge.
4. Switch to **Vincular dados**, click a region, then click a table row (or use **Vincular automaticamente**).
5. Switch to **Cores** and choose the scale type and colors.
6. **Exportar** → image for the slides, session to keep working later.

## Keyboard shortcuts

- `Enter` – confirm merge (when ≥2 regions selected)
- `Esc` – clear selection
- `Ctrl/Cmd + Z` – undo last merge

## Architecture notes

- `state.js` – single source of truth
- `geo.js` – Shapefile loading + logical region management (merges/undo)
- `data.js` – CSV parsing + independent assignments + color interpolation
- `colors.js` / `colorPanel.js` – color scales and their settings panel
- `paste.js` – import of cells pasted from a spreadsheet
- `map.js` – Leaflet rendering, selection styling, PNG export
- `session.js` – session ZIP export/import
- `main.js` – UI wiring

Logical regions hold references to original feature IDs. Geometry is only assembled on demand for display. This makes undo trivial and keeps the original data immutable.

## Libraries (CDN)

- Leaflet 1.9
- shpjs
- PapaParse
- html-to-image
- JSZip
- Turf.js (available but used minimally)

## Test data

Works well with the official IBGE municipal Shapefile for Bahia (or any Brazilian municipality Shapefile). Pair it with a CSV that has a municipality identifier and a numeric column.
