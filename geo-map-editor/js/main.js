/**
 * Main application controller – wires UI events to modules.
 */

import { state, getActiveDataset, getColorConfig, resetSelection, clearRegionSelection, clearRowSelection } from './state.js';
import { loadShapefile, mergeSelectedRegions, undoLastMerge, resetAllMerges, logicalRegionsToFeatureCollection } from './geo.js';
import { loadCSV, assignSelectedRowToRegion, updateCell, addRow, removeRow, autoAssignByName } from './data.js';
import { initMap, renderRegions, refreshVisualization, updateSelectionStyles, exportPNG } from './map.js';

document.addEventListener('DOMContentLoaded', () => {
  initMap();
  bindUI();
  setMode('explore');
});

function bindUI() {
  document.getElementById('shp-input').addEventListener('change', onShapefile);
  document.getElementById('csv-input').addEventListener('change', onCSV);

  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => setMode(btn.dataset.mode));
  });

  document.getElementById('do-merge').addEventListener('click', startMergeWithName);
  document.getElementById('undo-merge').addEventListener('click', () => {
    if (undoLastMerge()) {
      refreshVisualization();
      updateMergeButtons();
    }
  });
  document.getElementById('reset-merges').addEventListener('click', () => {
    if (confirm('Reset all merges and return to original regions?')) {
      resetAllMerges();
      refreshVisualization();
      updateMergeButtons();
    }
  });

  document.getElementById('export-png').addEventListener('click', exportPNG);
  document.getElementById('export-geojson').addEventListener('click', exportGeoJSON);
  document.getElementById('export-session').addEventListener('click', exportSession);

  document.getElementById('dataset-select').addEventListener('change', (e) => {
    state.activeDatasetId = e.target.value || null;
    state.selectedRowIndex = null;
    state.csvEditing = false;
    updateEditToggle();
    renderCSVTable();
    refreshVisualization();
    updateColorControls();
  });

  document.getElementById('edit-csv-toggle').addEventListener('click', toggleCsvEditing);
  document.getElementById('add-row').addEventListener('click', onAddRow);
  document.getElementById('remove-row').addEventListener('click', onRemoveRow);
  document.getElementById('auto-assign').addEventListener('click', onAutoAssign);

  document.getElementById('apply-colors').addEventListener('click', applyColors);
  document.getElementById('reset-range').addEventListener('click', resetRange);
  document.getElementById('color-min').addEventListener('input', () => {
    if (!state.activeDatasetId) return;
    getColorConfig(state.activeDatasetId).minColor = document.getElementById('color-min').value;
    refreshVisualization();
  });
  document.getElementById('color-max').addEventListener('input', () => {
    if (!state.activeDatasetId) return;
    getColorConfig(state.activeDatasetId).maxColor = document.getElementById('color-max').value;
    refreshVisualization();
  });

  const nameDialog = document.getElementById('name-dialog');
  document.getElementById('name-cancel').addEventListener('click', () => nameDialog.close());
  document.getElementById('name-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('merge-name-input').value.trim();
    nameDialog.close();
    finishMerge(name);
  });

  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.isContentEditable) return;

    if (e.key === 'Enter' && state.mode === 'merge') startMergeWithName();
    if (e.key === 'Escape') {
      resetSelection();
      updateSelectionStyles();
      document.getElementById('selection-info').classList.remove('visible');
      document.querySelectorAll('.csv-table tr.selected').forEach(tr => tr.classList.remove('selected'));
      if (document.getElementById('name-dialog').open) document.getElementById('name-dialog').close();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
      e.preventDefault();
      if (undoLastMerge()) {
        refreshVisualization();
        updateMergeButtons();
      }
    }
  });

  document.addEventListener('region-selected', () => {
    if (state.mode === 'assign' && state.selectedRowIndex != null) {
      if (assignSelectedRowToRegion()) {
        clearRegionSelection();
        clearRowSelection();
        refreshVisualization();
        renderCSVTable();
        updateSelectionStyles();
      }
    }
  });
}

// ---------------------------------------------------------------------------
// File handlers
// ---------------------------------------------------------------------------

async function onShapefile(e) {
  const file = e.target.files[0];
  if (!file) return;
  try {
    document.body.style.cursor = 'wait';
    await loadShapefile(file);
    renderRegions();
    updateMergeButtons();
    alert(`Loaded ${state.originalFeatures.features.length} features.`);
  } catch (err) {
    console.error(err);
    alert('Failed to load Shapefile. Make sure it is a valid .zip containing .shp/.dbf/.prj files.');
  } finally {
    document.body.style.cursor = '';
    e.target.value = '';
  }
}

async function onCSV(e) {
  const files = Array.from(e.target.files);
  if (!files.length) return;
  for (const file of files) {
    try {
      await loadCSV(file);
    } catch (err) {
      console.error(err);
      alert(`Failed to parse ${file.name}`);
    }
  }
  populateDatasetSelect();
  renderCSVTable();
  updateColorControls();
  updateEditToggle();
  refreshVisualization();
  e.target.value = '';
}

// ---------------------------------------------------------------------------
// Mode
// ---------------------------------------------------------------------------

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });

  resetSelection();
  updateSelectionStyles();
  document.getElementById('selection-info').classList.remove('visible');
  document.querySelectorAll('.csv-table tr.selected').forEach(tr => tr.classList.remove('selected'));

  const colorControls = document.getElementById('color-controls');
  if (mode === 'colors') {
    colorControls.classList.remove('hidden');
    updateColorControls();
  } else {
    colorControls.classList.add('hidden');
  }
  updateMergeButtons();
}

// ---------------------------------------------------------------------------
// Merge
// ---------------------------------------------------------------------------

function startMergeWithName() {
  if (state.selectedRegionIds.size < 2) {
    alert('Select at least two regions to merge.');
    return;
  }
  const selected = state.logicalRegions.filter(r => state.selectedRegionIds.has(r.id));
  const defaultName = selected.map(r => r.name).join(' + ').slice(0, 50);
  const input = document.getElementById('merge-name-input');
  input.value = defaultName;
  document.getElementById('name-dialog').showModal();
  input.focus();
  input.select();
}

function finishMerge(name) {
  if (mergeSelectedRegions(name)) {
    refreshVisualization();
    updateMergeButtons();
  }
}

function updateMergeButtons() {
  const hasHistory = state.mergeHistory.length > 0;
  const canMerge = state.mode === 'merge' && state.selectedRegionIds.size >= 2;
  document.getElementById('do-merge').disabled = !canMerge;
  document.getElementById('undo-merge').disabled = !hasHistory;
  document.getElementById('reset-merges').disabled = !hasHistory && !state.logicalRegions.some(r => r.isMerged);
}

// ---------------------------------------------------------------------------
// CSV table + editing + add/remove + auto-assign
// ---------------------------------------------------------------------------

function populateDatasetSelect() {
  const select = document.getElementById('dataset-select');
  select.innerHTML = '';
  if (state.datasets.length === 0) {
    select.disabled = true;
    select.innerHTML = '<option value="">No datasets</option>';
    return;
  }
  select.disabled = false;
  state.datasets.forEach(ds => {
    const opt = document.createElement('option');
    opt.value = ds.id;
    opt.textContent = ds.name;
    if (ds.id === state.activeDatasetId) opt.selected = true;
    select.appendChild(opt);
  });
}

function updateEditToggle() {
  const hasData = !!getActiveDataset();
  document.getElementById('edit-csv-toggle').disabled = !hasData;
  document.getElementById('edit-csv-toggle').textContent = state.csvEditing ? 'Done Editing' : 'Edit CSV';
  document.getElementById('edit-hint').classList.toggle('hidden', !state.csvEditing);
  document.getElementById('add-row').disabled = !hasData;
  document.getElementById('remove-row').disabled = !hasData || state.selectedRowIndex == null;
  document.getElementById('auto-assign').disabled = !hasData || !state.logicalRegions.length;
}

function toggleCsvEditing() {
  state.csvEditing = !state.csvEditing;
  updateEditToggle();
  renderCSVTable();
}

function onAddRow() {
  if (addRow()) {
    state.selectedRowIndex = getActiveDataset().rows.length - 1;
    renderCSVTable();
    updateEditToggle();
  }
}

function onRemoveRow() {
  if (state.selectedRowIndex == null) {
    alert('Select a row first.');
    return;
  }
  if (!confirm(`Remove row ${state.selectedRowIndex + 1}?`)) return;
  if (removeRow(state.selectedRowIndex)) {
    renderCSVTable();
    refreshVisualization();
    updateEditToggle();
  }
}

function onAutoAssign() {
  const result = autoAssignByName();
  refreshVisualization();
  renderCSVTable();

  let msg = `Matched ${result.matched} region(s) using column "${result.nameCol}".`;
  if (result.unmatchedRegions.length) {
    msg += `\n\nUnmatched regions (${result.unmatchedRegions.length}):\n` +
      result.unmatchedRegions.slice(0, 15).join(', ') +
      (result.unmatchedRegions.length > 15 ? '…' : '');
  }
  if (result.unmatchedRows.length) {
    msg += `\n\nCSV rows without a region (${result.unmatchedRows.length}):\n` +
      result.unmatchedRows.slice(0, 15).join(', ') +
      (result.unmatchedRows.length > 15 ? '…' : '');
  }
  alert(msg);
}

function renderCSVTable() {
  const container = document.getElementById('csv-table-container');
  const ds = getActiveDataset();

  if (!ds) {
    container.innerHTML = '<p class="placeholder">Upload a CSV to see rows here.</p>';
    updateEditToggle();
    return;
  }

  const headers = ds.headers;
  const valueCol = ds.valueColumn;
  const editing = state.csvEditing;

  let html = `<table class="csv-table${editing ? ' editing' : ''}"><thead><tr>`;
  headers.forEach(h => {
    html += `<th${h === valueCol ? ' style="background:#ddf4ff"' : ''}>${escapeHtml(h)}</th>`;
  });
  html += '</tr></thead><tbody>';

  ds.rows.forEach((row, idx) => {
    const isSelected = state.selectedRowIndex === idx;
    const isAssigned = [...ds.assignments.values()].includes(idx);
    const cls = [isSelected ? 'selected' : '', isAssigned ? 'assigned' : ''].filter(Boolean).join(' ');
    html += `<tr data-idx="${idx}" class="${cls}">`;
    headers.forEach(h => {
      const val = row[h];
      const editableClass = editing ? 'editable' : '';
      html += `<td class="${editableClass}" data-col="${escapeHtml(h)}" title="${escapeHtml(String(val ?? ''))}">${escapeHtml(String(val ?? ''))}</td>`;
    });
    html += '</tr>';
  });

  html += '</tbody></table>';
  container.innerHTML = html;

  if (!editing) {
    container.querySelectorAll('tbody tr').forEach(tr => {
      tr.addEventListener('click', () => {
        const idx = parseInt(tr.dataset.idx, 10);
        state.selectedRowIndex = idx;
        container.querySelectorAll('tr.selected').forEach(r => r.classList.remove('selected'));
        tr.classList.add('selected');
        updateEditToggle();

        if (state.mode === 'assign' && state.selectedRegionIds.size === 1) {
          if (assignSelectedRowToRegion()) {
            clearRegionSelection();
            clearRowSelection();
            refreshVisualization();
            renderCSVTable();
            updateSelectionStyles();
          }
        }
      });
    });
  }

  if (editing) {
    container.querySelectorAll('td.editable').forEach(td => {
      td.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        makeCellEditable(td);
      });
    });
  }

  updateEditToggle();
}

function makeCellEditable(td) {
  if (td.classList.contains('editing-cell')) return;
  const tr = td.closest('tr');
  const rowIndex = parseInt(tr.dataset.idx, 10);
  const column = td.dataset.col;
  const original = td.textContent;

  td.classList.add('editing-cell');
  td.contentEditable = 'true';
  td.focus();

  const range = document.createRange();
  range.selectNodeContents(td);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);

  const finish = (save) => {
    td.contentEditable = 'false';
    td.classList.remove('editing-cell');
    if (save) {
      updateCell(rowIndex, column, td.textContent.trim());
      if (column === getActiveDataset()?.valueColumn) refreshVisualization();
    } else {
      td.textContent = original;
    }
  };

  td.addEventListener('blur', () => finish(true), { once: true });
  td.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); td.blur(); }
    if (e.key === 'Escape') { e.preventDefault(); finish(false); td.blur(); }
  }, { once: true });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------------------
// Colors + manual range
// ---------------------------------------------------------------------------

function updateColorControls() {
  if (!state.activeDatasetId) return;
  const cfg = getColorConfig(state.activeDatasetId);
  document.getElementById('color-min').value = cfg.minColor;
  document.getElementById('color-max').value = cfg.maxColor;
  document.getElementById('range-min').value = cfg.minValue != null ? cfg.minValue : '';
  document.getElementById('range-max').value = cfg.maxValue != null ? cfg.maxValue : '';
}

function applyColors() {
  if (!state.activeDatasetId) return;
  const cfg = getColorConfig(state.activeDatasetId);
  cfg.minColor = document.getElementById('color-min').value;
  cfg.maxColor = document.getElementById('color-max').value;

  const minStr = document.getElementById('range-min').value.trim();
  const maxStr = document.getElementById('range-max').value.trim();
  cfg.minValue = minStr === '' ? null : Number(minStr);
  cfg.maxValue = maxStr === '' ? null : Number(maxStr);

  if (cfg.minValue != null && isNaN(cfg.minValue)) cfg.minValue = null;
  if (cfg.maxValue != null && isNaN(cfg.maxValue)) cfg.maxValue = null;

  refreshVisualization();
}

function resetRange() {
  if (!state.activeDatasetId) return;
  const cfg = getColorConfig(state.activeDatasetId);
  cfg.minValue = null;
  cfg.maxValue = null;
  document.getElementById('range-min').value = '';
  document.getElementById('range-max').value = '';
  refreshVisualization();
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

function exportGeoJSON() {
  if (!state.logicalRegions.length) {
    alert('No regions to export.');
    return;
  }
  downloadJSON(logicalRegionsToFeatureCollection(), `logical-regions-${new Date().toISOString().slice(0, 10)}.geojson`);
}

function exportSession() {
  if (!state.originalFeatures) {
    alert('Nothing to export yet.');
    return;
  }
  const session = {
    version: 1,
    exportedAt: new Date().toISOString(),
    logicalRegions: state.logicalRegions.map(r => ({
      id: r.id, name: r.name, featureIds: r.featureIds, isMerged: r.isMerged
    })),
    originalFeatureIndex: state.originalFeatures.features.map(f => ({
      id: f._internalId, name: f.properties._displayName
    })),
    datasets: state.datasets.map(ds => ({
      id: ds.id, name: ds.name, headers: ds.headers, valueColumn: ds.valueColumn,
      rows: ds.rows, assignments: Array.from(ds.assignments.entries())
    })),
    colorConfigs: state.colorConfigs,
    activeDatasetId: state.activeDatasetId
  };
  downloadJSON(session, `map-session-${new Date().toISOString().slice(0, 10)}.json`);
}

function downloadJSON(obj, filename) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

window.__state = state;
window.renderRegions = renderRegions;
