/**
 * Central application state.
 * Original geometries are never mutated.
 */

export const state = {
  // Original GeoJSON FeatureCollection (immutable after load)
  originalFeatures: null,

  // Logical regions: array of { id, name, featureIds: [], isMerged: bool }
  logicalRegions: [],

  // History of merges for undo: each entry is a snapshot of logicalRegions
  mergeHistory: [],

  // Datasets: { id, name, rows: [], headers: [], valueColumn, assignments: Map<regionId, rowIndex> }
  datasets: [],
  activeDatasetId: null,

  // Color config per dataset: { type, minColor, maxColor, minValue, maxValue, steps, ranges }
  // minValue / maxValue are null when auto (derived from assigned values)
  colorConfigs: {},

  // UI state
  mode: 'explore', // 'explore' | 'merge' | 'assign' | 'colors'
  selectedRegionIds: new Set(),
  selectedRowIndex: null,

  // CSV editing
  csvEditing: false,

  // Labels drawn on top of the regions
  labels: { names: false, values: true },

  // Table or color edits not yet applied to the map
  pendingChanges: false,

  // Leaflet references
  map: null,
  featureLayers: new Map(),
  regionLayers: new Map(),
  labelLayers: new Map(),
};

let nextRegionId = 1;
let nextDatasetId = 1;

export function generateRegionId() {
  return `r${nextRegionId++}`;
}

export function generateDatasetId() {
  return `d${nextDatasetId++}`;
}

/**
 * Advance the id counters past ids restored from a saved session.
 */
export function reserveIds(regionIds, datasetIds) {
  const max = (ids) => ids.reduce((m, id) => Math.max(m, parseInt(String(id).slice(1), 10) || 0), 0);
  nextRegionId = Math.max(nextRegionId, max(regionIds) + 1);
  nextDatasetId = Math.max(nextDatasetId, max(datasetIds) + 1);
}

export function getActiveDataset() {
  return state.datasets.find(d => d.id === state.activeDatasetId) || null;
}

export function getColorConfig(datasetId) {
  // Sessions saved before scale types existed lack some fields
  if (!state.colorConfigs[datasetId]?.type) {
    state.colorConfigs[datasetId] = {
      type: 'gradient', // 'gradient' | 'steps' | 'ranges'
      minColor: '#0000ff',
      maxColor: '#ff0000',
      minValue: null, // null = auto
      maxValue: null,
      steps: 5,
      ranges: [], // { from, to, color }; null end = no limit
      ...state.colorConfigs[datasetId]
    };
  }
  return state.colorConfigs[datasetId];
}

export function resetSelection() {
  state.selectedRegionIds.clear();
  state.selectedRowIndex = null;
}

export function clearRegionSelection() {
  state.selectedRegionIds.clear();
}

export function clearRowSelection() {
  state.selectedRowIndex = null;
}
