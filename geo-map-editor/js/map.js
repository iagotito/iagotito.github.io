/**
 * Leaflet map rendering, interaction, and visual updates.
 */

import { state } from './state.js';
import { regionToGeoJSON } from './geo.js';
import { getAssignedValue, getValueRange, getValueUnit } from './data.js';
import { createColorScale, getSteps, rangeLabel } from './colors.js';
import { getColorConfig } from './state.js';
import { escapeHtml, today, formatNumber } from './util.js';

/**
 * Initialize the Leaflet map.
 */
export function initMap(containerId = 'map') {
  const map = L.map(containerId, {
    zoomControl: false,
    attributionControl: false
  }).setView([-12.5, -41.5], 6);

  L.control.zoom({ zoomInTitle: 'Aproximar', zoomOutTitle: 'Afastar' }).addTo(map);

  // Neutral background (no external tiles → clean PNG export)
  map.createPane('background');
  map.getPane('background').style.zIndex = 100;
  L.rectangle([[-90, -180], [90, 180]], {
    pane: 'background',
    color: '#e8eef4',
    weight: 0,
    fillColor: '#e8eef4',
    fillOpacity: 1,
    interactive: false
  }).addTo(map);

  map.createPane('labels');
  map.getPane('labels').style.zIndex = 650;
  map.getPane('labels').style.pointerEvents = 'none';

  state.map = map;
  return map;
}

/**
 * Rebuild all region shapes. Only needed when the regions themselves change
 * (import, merge, undo); for data or color changes use refreshVisualization().
 */
export function renderRegions({ fit = false } = {}) {
  if (!state.map) return;

  state.regionLayers.forEach(layer => state.map.removeLayer(layer));
  state.regionLayers.clear();

  const bounds = L.latLngBounds();

  state.logicalRegions.forEach(region => {
    const geo = regionToGeoJSON(region);
    if (!geo) return;

    const layer = L.geoJSON(geo, {
      style: { ...outlineStyle(region.id), fillOpacity: 0.75, opacity: 1 },
      onEachFeature: (feature, lyr) => {
        lyr.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          handleRegionClick(region.id);
        });
        lyr.bindTooltip('', { sticky: true, opacity: 0.9 });
      }
    });

    layer.addTo(state.map);
    state.regionLayers.set(region.id, layer);

    try {
      bounds.extend(layer.getBounds());
    } catch (_) {}
  });

  // Only reframe on import, so edits keep the user's zoom and position
  if (fit && bounds.isValid()) {
    state.map.fitBounds(bounds.pad(0.05));
  }

  refreshVisualization();
  updateSelectionInfo();
}

/**
 * Apply the current data and colors to the existing shapes.
 */
export function refreshVisualization() {
  if (!state.map) return;

  state.labelLayers.forEach(layer => state.map.removeLayer(layer));
  state.labelLayers.clear();

  const colorOf = createColorScale();
  const unit = getValueUnit();

  state.logicalRegions.forEach(region => {
    const layer = state.regionLayers.get(region.id);
    if (!layer) return;

    const value = getAssignedValue(region.id);
    const valueText = value != null ? ` — ${formatNumber(value)}${unit}` : '';
    layer.setStyle({ fillColor: colorOf(region.id) });
    layer.eachLayer(lyr => lyr.setTooltipContent(`${escapeHtml(region.name)}${valueText}`));

    const lines = [];
    if (state.labels.names) lines.push(escapeHtml(region.name));
    if (state.labels.values && value != null) lines.push(`<strong>${formatNumber(value)}${unit}</strong>`);

    if (lines.length) {
      try {
        const label = L.marker(layer.getBounds().getCenter(), {
          pane: 'labels',
          interactive: false,
          icon: L.divIcon({
            className: 'map-label',
            html: `<span class="value-label">${lines.join('<br>')}</span>`,
            iconSize: [0, 0]
          })
        }).addTo(state.map);
        state.labelLayers.set(region.id, label);
      } catch (_) {}
    }
  });

  updateLegend();
  setPendingChanges(false);
}

/**
 * Flag table or color edits that the map does not show yet.
 */
export function setPendingChanges(pending) {
  state.pendingChanges = pending;
  document.getElementById('pending-note').classList.toggle('hidden', !pending);
  document.getElementById('apply-changes').classList.toggle('primary', pending);
}

function outlineStyle(regionId) {
  const isSelected = state.selectedRegionIds.has(regionId);
  return {
    color: isSelected ? '#ffd60a' : '#555',
    weight: isSelected ? 3 : 1.2
  };
}

/**
 * Handle click on a region depending on current mode.
 */
function handleRegionClick(regionId) {
  if (state.mode === 'explore' || state.mode === 'colors') {
    // Only show tooltip (already bound). No selection side-effects.
    return;
  }

  if (state.mode === 'merge') {
    if (state.selectedRegionIds.has(regionId)) {
      state.selectedRegionIds.delete(regionId);
    } else {
      state.selectedRegionIds.add(regionId);
    }
    updateSelectionStyles();
    updateSelectionInfo();
    return;
  }

  if (state.mode === 'assign') {
    // Single selection only
    state.selectedRegionIds.clear();
    state.selectedRegionIds.add(regionId);
    updateSelectionStyles();
    updateSelectionInfo();
    // Notify main so it can complete the assignment if a row is already selected
    document.dispatchEvent(new CustomEvent('region-selected', { detail: { regionId } }));
  }
}

/**
 * Update only the selection outlines (fill colors are left as last applied).
 */
export function updateSelectionStyles() {
  state.regionLayers.forEach((layer, regionId) => layer.setStyle(outlineStyle(regionId)));
}

export function updateLegend() {
  const legendEl = document.getElementById('legend');

  if (!state.activeDatasetId || !getActiveDataset()?.assignments.size) {
    legendEl.classList.add('hidden');
  } else {
    const cfg = getColorConfig(state.activeDatasetId);
    const continuous = cfg.type === 'gradient';
    const items = continuous ? [] : cfg.type === 'steps'
      ? getSteps(cfg)
      : cfg.ranges.filter(r => r.from != null || r.to != null);

    if (continuous) {
      const { min, max } = getValueRange();
      document.getElementById('legend-gradient').style.background =
        `linear-gradient(to right, ${cfg.minColor}, ${cfg.maxColor})`;
      document.getElementById('legend-min').textContent = formatNumber(min) + getValueUnit();
      document.getElementById('legend-max').textContent = formatNumber(max) + getValueUnit();
    }

    document.getElementById('legend-continuous').classList.toggle('hidden', !continuous);
    document.getElementById('legend-items').replaceChildren(...items.map(item => {
      const li = document.createElement('li');
      const swatch = document.createElement('span');
      swatch.style.background = item.color;
      li.append(swatch, rangeLabel(item));
      return li;
    }));
    legendEl.classList.toggle('hidden', !continuous && !items.length);
  }

  document.dispatchEvent(new CustomEvent('legend-updated'));
}

function getActiveDataset() {
  return state.datasets.find(d => d.id === state.activeDatasetId) || null;
}

function updateSelectionInfo() {
  document.dispatchEvent(new CustomEvent('selection-changed'));
}

/**
 * Export the map and its legend as PNG.
 */
export async function exportPNG() {
  // The picture must match the data
  if (state.pendingChanges) refreshVisualization();

  const panel = document.getElementById('map-panel');
  // Only the map and the legend belong in the picture, not the controls over them
  const included = new Set(['map', 'legend']);
  // Lets a long legend grow instead of being cut off by its scroll area
  panel.classList.add('exporting');

  try {
    const dataUrl = await htmlToImage.toPng(panel, {
      quality: 1,
      pixelRatio: 2,
      backgroundColor: '#e8eef4',
      filter: (node) => {
        if (node.parentElement === panel) return included.has(node.id) && !node.classList.contains('hidden');
        return !node.classList?.contains('leaflet-control-container');
      }
    });

    const link = document.createElement('a');
    link.download = `mapa-${today()}.png`;
    link.href = dataUrl;
    link.click();
  } catch (err) {
    console.error('Export failed', err);
    alert('Não foi possível exportar. Veja o console para detalhes.');
  } finally {
    panel.classList.remove('exporting');
  }
}
