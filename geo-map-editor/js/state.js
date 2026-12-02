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

  // Color config per dataset: { minColor, maxColor, minValue, maxValue }
  // minValue / maxValue are null when auto (derived from assigned values)
  colorConfigs: {},

  // UI state
  mode: 'explore', // 'explore' | 'merge' | 'assign' | 'colors'
  selectedRegionIds: new Set(),
  selectedRowIndex: null,

  // CSV editing
  csvEditing: false,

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

export function getActiveDataset() {
  return state.datasets.find(d => d.id === state.activeDatasetId) || null;
}

export function getColorConfig(datasetId) {
  if (!state.colorConfigs[datasetId]) {
    state.colorConfigs[datasetId] = {
      minColor: '#0000ff',
      maxColor: '#ff0000',
      minValue: null, // null = auto
      maxValue: null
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
