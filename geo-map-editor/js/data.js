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

        const dataset = addDataset({
          name: file.name,
          headers,
          rows,
          valueColumn: pickValueColumn(headers, rows)
        });

        resolve(dataset);
      },
      error: (err) => reject(err)
    });
  });
}

/**
 * Choose the column to show on the map: a well-known name, else the first numeric one.
 */
export function pickValueColumn(headers, rows) {
  const preferred = ['valor', 'value', 'pop', 'population', 'total', 'count', 'quantidade'];
  return headers.find(h => preferred.includes(h.toLowerCase()))
    ?? headers.find(h => rows.some(r => typeof r[h] === 'number' && !isNaN(r[h])))
    ?? headers.at(-1)
    ?? null;
}

/**
 * Register a table and make it the active one. Unnamed tables get "Tabela N".
 */
export function addDataset({ name, headers, rows, valueColumn, percentColumns = [] }) {
  let n = 1;
  while (state.datasets.some(d => d.name === `Tabela ${n}`)) n++;

  const dataset = {
    id: generateDatasetId(),
    name: name ?? `Tabela ${n}`,
    headers,
    rows,
    valueColumn,
    percentColumns, // columns whose numbers are percentages (43.8 means 43.8%)
    assignments: new Map()
  };

  state.datasets.push(dataset);
  state.activeDatasetId = dataset.id;
  getColorConfig(dataset.id);
  return dataset;
}

/** "%" when the values shown on the map are percentages. */
export function getValueUnit() {
  const ds = getActiveDataset();
  return ds?.percentColumns?.includes(ds.valueColumn) ? '%' : '';
}

/**
 * Create an empty table to be filled by hand.
 */
export function createBlankDataset() {
  return addDataset({ headers: ['região', 'valor'], rows: [], valueColumn: 'valor' });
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
 * Parse a number written as 1234.5, 1234,5, 1.234,5 or 1,234.5.
 */
export function parseNumber(text) {
  if (/^-?\d{1,3}(,\d{3})+\.\d+$/.test(text)) return Number(text.replace(/,/g, ''));
  const brazilian = text.includes(',') || /^-?[1-9]\d{0,2}(\.\d{3})+$/.test(text);
  return Number(brazilian ? text.replace(/\./g, '').replace(',', '.') : text);
}

/**
 * Update a cell value in the active dataset.
 */
export function updateCell(rowIndex, column, rawValue) {
  const ds = getActiveDataset();
  if (!ds || rowIndex < 0 || rowIndex >= ds.rows.length) return false;

  let value = rawValue;
  const isPercent = ds.percentColumns?.includes(column);
  if (isPercent || column === ds.valueColumn || typeof ds.rows[rowIndex][column] === 'number') {
    const text = String(rawValue).trim();
    const n = parseNumber(isPercent ? text.replace(/\s*%$/, '') : text);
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
    empty[h] = '';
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
      unmatchedRows.push(String(row[nameCol] ?? `(linha ${idx + 1})`));
    }
  });

  return { matched, unmatchedRegions, unmatchedRows, nameCol };
}
