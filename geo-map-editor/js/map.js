/**
 * Leaflet map rendering, interaction, and visual updates.
 */

import { state } from './state.js';
import { regionToGeoJSON } from './geo.js';
import { getRegionColor, getAssignedValue, getValueRange } from './data.js';
import { getColorConfig } from './state.js';

/**
 * Initialize the Leaflet map.
 */
export function initMap(containerId = 'map') {
  const map = L.map(containerId, {
    zoomControl: true,
    attributionControl: false
  }).setView([-12.5, -41.5], 6);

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
 * Render (or re-render) all logical regions on the map.
 */
export function renderRegions() {
  if (!state.map || !state.logicalRegions.length) return;

  state.regionLayers.forEach(layer => state.map.removeLayer(layer));
  state.regionLayers.clear();
  state.labelLayers.forEach(layer => state.map.removeLayer(layer));
  state.labelLayers.clear();

  const bounds = L.latLngBounds();

  state.logicalRegions.forEach(region => {
    const geo = regionToGeoJSON(region);
    if (!geo) return;

    const color = getRegionColor(region.id);
    const isSelected = state.selectedRegionIds.has(region.id);

    const layer = L.geoJSON(geo, {
      style: {
        color: isSelected ? '#ffd60a' : (region.isMerged ? '#2da44e' : '#555'),
        weight: isSelected ? 3 : (region.isMerged ? 2.2 : 1.2),
        fillColor: color,
        fillOpacity: 0.75,
        opacity: 1
      },
      onEachFeature: (feature, lyr) => {
        lyr.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          handleRegionClick(region.id);
        });

        const value = getAssignedValue(region.id);
        const valueText = value != null ? ` — ${formatNumber(value)}` : '';
        lyr.bindTooltip(`${region.name}${valueText}`, {
          sticky: true,
          opacity: 0.9
        });
      }
    });

    layer.addTo(state.map);
    state.regionLayers.set(region.id, layer);

    try {
      bounds.extend(layer.getBounds());
    } catch (_) {}

    const value = getAssignedValue(region.id);
    if (value != null) {
      try {
        const center = layer.getBounds().getCenter();
        const label = L.marker(center, {
          pane: 'labels',
          interactive: false,
          icon: L.divIcon({
            className: 'value-label',
            html: formatNumber(value),
            iconSize: null
          })
        }).addTo(state.map);
        state.labelLayers.set(region.id, label);
      } catch (_) {}
    }
  });

  if (bounds.isValid()) {
    state.map.fitBounds(bounds.pad(0.05));
  }

  updateLegend();
  updateSelectionInfo();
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
 * Update only the visual selection styles.
 */
export function updateSelectionStyles() {
  state.regionLayers.forEach((layer, regionId) => {
    const region = state.logicalRegions.find(r => r.id === regionId);
    if (!region) return;
    const isSelected = state.selectedRegionIds.has(regionId);
    layer.setStyle({
      color: isSelected ? '#ffd60a' : (region.isMerged ? '#2da44e' : '#555'),
      weight: isSelected ? 3 : (region.isMerged ? 2.2 : 1.2),
      fillColor: getRegionColor(regionId),
      fillOpacity: 0.75
    });
  });
}

export function refreshVisualization() {
  renderRegions();
}

export function updateLegend() {
  const legendEl = document.getElementById('legend');
  const gradientEl = document.getElementById('legend-gradient');
  const minEl = document.getElementById('legend-min');
  const maxEl = document.getElementById('legend-max');

  if (!state.activeDatasetId || !getActiveDataset()?.assignments.size) {
    legendEl.classList.add('hidden');
    return;
  }

  const { min, max } = getValueRange();
  const cfg = getColorConfig(state.activeDatasetId);

  gradientEl.style.background = `linear-gradient(to right, ${cfg.minColor}, ${cfg.maxColor})`;
  minEl.textContent = formatNumber(min);
  maxEl.textContent = formatNumber(max);
  legendEl.classList.remove('hidden');
}

function getActiveDataset() {
  return state.datasets.find(d => d.id === state.activeDatasetId) || null;
}

function updateSelectionInfo() {
  const el = document.getElementById('selection-info');
  const count = state.selectedRegionIds.size;

  if (state.mode === 'merge' && count > 0) {
    el.textContent = `${count} region${count > 1 ? 's' : ''} selected – click Merge or press Enter`;
    el.classList.add('visible');
  } else if (state.mode === 'assign' && count === 1) {
    el.textContent = 'Region selected – click a CSV row to assign';
    el.classList.add('visible');
  } else {
    el.classList.remove('visible');
    el.textContent = '';
  }

  const mergeBtn = document.getElementById('do-merge');
  if (mergeBtn) {
    mergeBtn.disabled = !(state.mode === 'merge' && count >= 2);
  }
}

function formatNumber(n) {
  if (n == null) return '';
  if (Math.abs(n) >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (Number.isInteger(n)) return String(n);
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

/**
 * Export the map area as PNG.
 */
export async function exportPNG() {
  const mapEl = document.getElementById('map');
  const info = document.getElementById('selection-info');
  info.style.visibility = 'hidden';

  try {
    const dataUrl = await htmlToImage.toPng(mapEl, {
      quality: 1,
      pixelRatio: 2,
      backgroundColor: '#e8eef4',
      filter: (node) => {
        if (node.classList && (
          node.classList.contains('leaflet-control-container') ||
          node.classList.contains('selection-info')
        )) return false;
        return true;
      }
    });

    const link = document.createElement('a');
    link.download = `map-export-${new Date().toISOString().slice(0, 10)}.png`;
    link.href = dataUrl;
    link.click();
  } catch (err) {
    console.error('Export failed', err);
    alert('Export failed. See console for details.');
  } finally {
    info.style.visibility = '';
  }
}
