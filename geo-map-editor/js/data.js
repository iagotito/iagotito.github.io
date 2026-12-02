/**
 * CSV loading, assignment management, editing, and auto-assign.
 */

import { state, generateDatasetId, getActiveDataset, getColorConfig } from './state.js';

/**
 * Parse and add a CSV file as a new dataset.
 */
export function loadCSV(file) {
  return new Promise((resolve, reject) => {
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: true,
      complete: (results) => {
        if (results.errors.length) {
          console.warn('CSV parse warnings', results.errors);
        }

        const headers = results.meta.fields || [];
        const rows = results.data;

        let valueColumn = null;
        const preferred = ['valor', 'value', 'pop', 'population', 'total', 'count', 'quantidade'];
        for (const h of headers) {
          if (preferred.includes(h.toLowerCase())) {
            valueColumn = h;
            break;
          }
        }
        if (!valueColumn) {
          for (const h of headers) {
            if (rows.some(r => typeof r[h] === 'number' && !isNaN(r[h]))) {
              valueColumn = h;
              break;
            }
          }
        }
        if (!valueColumn && headers.length) valueColumn = headers[headers.length - 1];

        const dataset = {
          id: generateDatasetId(),
          name: file.name,
          headers,
          rows,
          valueColumn,
          assignments: new Map()
        };

        state.datasets.push(dataset);
        state.activeDatasetId = dataset.id;
        getColorConfig(dataset.id);

        resolve(dataset);
      },
      error: (err) => reject(err)
    });
  });
}

/**
 * Assign the currently selected row to the currently selected region.
 */
export function assignSelectedRowToRegion() {
  const ds = getActiveDataset();
  if (!ds || state.selectedRowIndex == null) return false;

  const regionIds = Array.from(state.selectedRegionIds);
  if (regionIds.length !== 1) return false;

  ds.assignments.set(regionIds[0], state.selectedRowIndex);
  return true;
}

export function clearAssignment(regionId) {
  const ds = getActiveDataset();
  if (!ds) return;
  ds.assignments.delete(regionId);
}

export function getAssignedValue(regionId) {
  const ds = getActiveDataset();
  if (!ds) return null;
  const rowIdx = ds.assignments.get(regionId);
  if (rowIdx == null) return null;
  const row = ds.rows[rowIdx];
  if (!row) return null;
  const val = row[ds.valueColumn];
  return typeof val === 'number' && !isNaN(val) ? val : null;
}

/**
 * Min/max range for the color scale.
 * Uses manual overrides from colorConfig when set; otherwise derives from assigned values.
 */
export function getValueRange() {
  const ds = getActiveDataset();
  const cfg = state.activeDatasetId ? getColorConfig(state.activeDatasetId) : null;

  // Manual overrides take priority when both are set
  if (cfg && cfg.minValue != null && cfg.maxValue != null) {
    return { min: cfg.minValue, max: cfg.maxValue };
  }

  if (!ds) return { min: 0, max: 1 };

  const values = [];
  for (const regionId of ds.assignments.keys()) {
    const v = getAssignedValue(regionId);
    if (v != null) values.push(v);
  }

  if (values.length === 0) {
    return {
      min: cfg?.minValue ?? 0,
      max: cfg?.maxValue ?? 1
    };
  }

  const autoMin = Math.min(...values);
  const autoMax = Math.max(...values);

  return {
    min: cfg?.minValue != null ? cfg.minValue : autoMin,
    max: cfg?.maxValue != null ? cfg.maxValue : autoMax
  };
}

/**
 * Update a cell value in the active dataset.
 */
export function updateCell(rowIndex, column, rawValue) {
  const ds = getActiveDataset();
  if (!ds || rowIndex < 0 || rowIndex >= ds.rows.length) return false;

  let value = rawValue;
  if (column === ds.valueColumn || typeof ds.rows[rowIndex][column] === 'number') {
    const n = Number(String(rawValue).replace(',', '.'));
    if (!isNaN(n) && String(rawValue).trim() !== '') {
      value = n;
    }
  }

  ds.rows[rowIndex][column] = value;
  return true;
}

/**
 * Add an empty row to the active dataset.
 */
export function addRow() {
  const ds = getActiveDataset();
  if (!ds) return false;

  const empty = {};
  ds.headers.forEach(h => {
    empty[h] = h.toLowerCase() === 'valor' || h === ds.valueColumn ? 0 : '';
  });
  ds.rows.push(empty);
  return true;
}

/**
 * Remove a row by index. Also cleans up any assignments that pointed to it
 * and shifts later assignment indices.
 */
export function removeRow(rowIndex) {
  const ds = getActiveDataset();
  if (!ds || rowIndex < 0 || rowIndex >= ds.rows.length) return false;

  ds.rows.splice(rowIndex, 1);

  // Fix assignments
  const newAssignments = new Map();
  for (const [regionId, idx] of ds.assignments) {
    if (idx === rowIndex) continue; // drop assignment to deleted row
    if (idx > rowIndex) {
      newAssignments.set(regionId, idx - 1);
    } else {
      newAssignments.set(regionId, idx);
    }
  }
  ds.assignments = newAssignments;

  if (state.selectedRowIndex === rowIndex) {
    state.selectedRowIndex = null;
  } else if (state.selectedRowIndex != null && state.selectedRowIndex > rowIndex) {
    state.selectedRowIndex -= 1;
  }

  return true;
}

/**
 * Auto-assign: match region names to a CSV column (prefer REGIAO / regiao / name / nome)
 * Case-insensitive, trimmed comparison.
 * Returns { matched, unmatchedRegions, unmatchedRows }.
 */
export function autoAssignByName() {
  const ds = getActiveDataset();
  if (!ds || !state.logicalRegions.length) {
    return { matched: 0, unmatchedRegions: [], unmatchedRows: [] };
  }

  // Find the region-name column (case-insensitive)
  const nameCandidates = ['regiao', 'região', 'region', 'name', 'nome', 'municipio', 'município', 'nm_mun'];
  let nameCol = null;
  for (const h of ds.headers) {
    if (nameCandidates.includes(h.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))) {
      nameCol = h;
      break;
    }
  }
  // Fallback: first non-value column
  if (!nameCol) {
    nameCol = ds.headers.find(h => h !== ds.valueColumn) || ds.headers[0];
  }

  // Build lookup: normalized name → rowIndex
  const normalize = (s) =>
    String(s ?? '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

  const rowByName = new Map();
  ds.rows.forEach((row, idx) => {
    const key = normalize(row[nameCol]);
    if (key) rowByName.set(key, idx);
  });

  let matched = 0;
  const unmatchedRegions = [];
  const usedRows = new Set();

  state.logicalRegions.forEach(region => {
    const key = normalize(region.name);
    if (rowByName.has(key)) {
      const rowIdx = rowByName.get(key);
      ds.assignments.set(region.id, rowIdx);
      usedRows.add(rowIdx);
      matched++;
    } else {
      unmatchedRegions.push(region.name);
    }
  });

  const unmatchedRows = [];
  ds.rows.forEach((row, idx) => {
    if (!usedRows.has(idx)) {
      unmatchedRows.push(String(row[nameCol] ?? `(row ${idx + 1})`));
    }
  });

  return { matched, unmatchedRegions, unmatchedRows, nameCol };
}

export function interpolateColor(hex1, hex2, t) {
  t = Math.max(0, Math.min(1, t));
  const c1 = hexToRgb(hex1);
  const c2 = hexToRgb(hex2);
  const r = Math.round(c1.r + (c2.r - c1.r) * t);
  const g = Math.round(c1.g + (c2.g - c1.g) * t);
  const b = Math.round(c1.b + (c2.b - c1.b) * t);
  return `rgb(${r},${g},${b})`;
}

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return {
    r: parseInt(h.substring(0, 2), 16),
    g: parseInt(h.substring(2, 4), 16),
    b: parseInt(h.substring(4, 6), 16)
  };
}

export function getRegionColor(regionId) {
  const value = getAssignedValue(regionId);
  if (value == null) return '#cccccc';

  const { min, max } = getValueRange();
  // Clamp so values outside the manual range still get endpoint colors
  const t = max === min ? 0.5 : Math.max(0, Math.min(1, (value - min) / (max - min)));

  const cfg = getColorConfig(state.activeDatasetId);
  return interpolateColor(cfg.minColor, cfg.maxColor, t);
}
