/**
 * Main application controller – wires UI events to modules.
 */

import { state, getActiveDataset, resetSelection, clearRegionSelection, clearRowSelection } from './state.js';
import { loadShapefile, loadGeoJSON, mergeSelectedRegions, undoLastMerge, resetAllMerges, logicalRegionsToFeatureCollection } from './geo.js';
import { loadCSV, createBlankDataset, assignSelectedRowToRegion, updateCell, addRow, removeRow, autoAssignByName } from './data.js';
import { initMap, renderRegions, refreshVisualization, setPendingChanges, updateSelectionStyles, exportPNG } from './map.js';
import { exportSession, importSession } from './session.js';
import { bindPaste } from './paste.js';
import { bindColorPanel, updateColorControls } from './colorPanel.js';
import { escapeHtml, downloadBlob, today, formatCell } from './util.js';

document.addEventListener('DOMContentLoaded', () => {
  initMap();
  bindUI();
  setMode('explore');
  renderData();
});

function bindUI() {
  const mapInput = document.getElementById('map-input');
  const csvInput = document.getElementById('csv-input');

  // Delegated, because some of these buttons are re-rendered
  document.addEventListener('click', (e) => {
    if (e.target.closest('.import-map')) mapInput.click();
    if (e.target.closest('.import-csv')) csvInput.click();
    if (e.target.closest('.add-first-row')) onAddRow();

    const menu = document.getElementById('export-menu');
    if (!e.target.closest('#export-menu summary')) menu.open = false;
  });

  mapInput.addEventListener('change', () => {
    const file = mapInput.files[0];
    mapInput.value = '';
    if (file) importMapFile(file);
  });
  csvInput.addEventListener('change', () => {
    const files = Array.from(csvInput.files);
    csvInput.value = '';
    importCSVFiles(files);
  });
  bindDragAndDrop();

  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => setMode(btn.dataset.mode));
  });

  document.getElementById('do-merge').addEventListener('click', startMergeWithName);
  document.getElementById('undo-merge').addEventListener('click', undoMerge);
  document.getElementById('reset-merges').addEventListener('click', () => {
    if (confirm('Desfazer todas as uniões e voltar às regiões originais?')) {
      changeRegions('Desfazendo uniões…', resetAllMerges);
    }
  });

  document.getElementById('export-png').addEventListener('click', exportPNG);
  document.getElementById('export-geojson').addEventListener('click', exportGeoJSON);
  document.getElementById('export-session').addEventListener('click', onExportSession);

  document.getElementById('dataset-select').addEventListener('change', (e) => {
    state.activeDatasetId = e.target.value || null;
    state.selectedRowIndex = null;
    state.csvEditing = false;
    renderData();
    refreshVisualization();
    updateColorControls();
  });

  document.getElementById('new-table').addEventListener('click', onNewTable);
  document.getElementById('edit-csv-toggle').addEventListener('click', toggleCsvEditing);
  document.getElementById('add-row').addEventListener('click', onAddRow);
  document.getElementById('remove-row').addEventListener('click', onRemoveRow);
  document.getElementById('auto-assign').addEventListener('click', onAutoAssign);

  bindColorPanel();
  bindPaste(showImportedData);
  document.getElementById('apply-changes').addEventListener('click', refreshVisualization);
  for (const [id, key] of [['show-names', 'names'], ['show-values', 'values']]) {
    document.getElementById(id).addEventListener('change', (e) => {
      state.labels[key] = e.target.checked;
      refreshVisualization();
    });
  }

  const nameDialog = document.getElementById('name-dialog');
  document.getElementById('name-cancel').addEventListener('click', () => nameDialog.close());
  document.getElementById('name-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('merge-name-input').value.trim();
    nameDialog.close();
    finishMerge(name);
  });

  document.addEventListener('keydown', (e) => {
    if (isBusy()) return;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) || e.target.isContentEditable) return;
    if (document.getElementById('paste-dialog').open) return;

    if (e.key === 'Enter' && state.mode === 'merge') {
      e.preventDefault();
      if (!nameDialog.open) startMergeWithName();
    }
    if (e.key === 'Escape') {
      resetSelection();
      updateSelectionStyles();
      document.querySelectorAll('.csv-table tr.selected').forEach(tr => tr.classList.remove('selected'));
      updateDataButtons();
      updateModeUI();
      if (nameDialog.open) nameDialog.close();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
      e.preventDefault();
      undoMerge();
    }
  });

  document.addEventListener('selection-changed', updateModeUI);

  document.addEventListener('region-selected', () => {
    if (state.mode === 'assign' && state.selectedRowIndex != null) completeAssignment();
  });
}

function completeAssignment() {
  if (!assignSelectedRowToRegion()) return;
  clearRegionSelection();
  clearRowSelection();
  refreshVisualization();
  renderData();
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

function bindDragAndDrop() {
  const panel = document.getElementById('map-panel');
  const hasFiles = (e) => e.dataTransfer?.types.includes('Files');

  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    panel.classList.add('dragging');
  });
  window.addEventListener('dragleave', (e) => {
    if (!e.relatedTarget) panel.classList.remove('dragging');
  });
  window.addEventListener('drop', async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    panel.classList.remove('dragging');
    const files = Array.from(e.dataTransfer.files);
    const isCSV = (f) => /\.csv$/i.test(f.name);
    const mapFile = files.find(f => !isCSV(f));
    if (mapFile) await importMapFile(mapFile);
    await importCSVFiles(files.filter(isCSV));
  });
}

function isBusy() {
  return !document.getElementById('busy').classList.contains('hidden');
}

async function withBusy(message, task) {
  if (isBusy()) return;
  const busy = document.getElementById('busy');
  document.getElementById('busy-text').textContent = message;
  busy.classList.remove('hidden');
  // Let the overlay paint before heavy synchronous work starts
  await new Promise(resolve => setTimeout(resolve, 50));
  try {
    return await task();
  } finally {
    busy.classList.add('hidden');
  }
}

/**
 * Import a map: Shapefile ZIP, session ZIP or GeoJSON.
 */
async function importMapFile(file) {
  const name = file.name.toLowerCase();
  const isZip = name.endsWith('.zip');
  if (!isZip && !name.endsWith('.geojson') && !name.endsWith('.json')) {
    alert('Arquivo não suportado. Use um .zip (Shapefile ou sessão) ou um .geojson.');
    return;
  }

  try {
    const imported = await withBusy('Importando…', async () => {
      const buffer = await file.arrayBuffer();
      const zip = isZip ? await JSZip.loadAsync(buffer) : null;

      if (zip?.file('session.json')) {
        if ((state.originalFeatures || state.datasets.length) &&
            !confirm('Abrir uma sessão substitui o mapa e as tabelas atuais. Continuar?')) return false;
        await importSession(zip);
        return true;
      }

      if (state.originalFeatures &&
          !confirm('Substituir o mapa atual? Uniões e vínculos serão perdidos; as tabelas são mantidas.')) return false;
      if (isZip) await loadShapefile(buffer);
      else loadGeoJSON(new TextDecoder().decode(buffer));
      state.datasets.forEach(ds => ds.assignments.clear());
      return true;
    });
    if (!imported) return;
  } catch (err) {
    console.error(err);
    alert(`Não foi possível importar ${file.name}. Use um Shapefile .zip (.shp/.dbf/.prj), um .geojson ou uma sessão .zip salva aqui.`);
    return;
  }

  document.getElementById('empty-state').classList.add('hidden');
  document.getElementById('map-tools').classList.remove('hidden');
  document.getElementById('display-options').classList.remove('hidden');
  document.getElementById('show-names').checked = state.labels.names;
  document.getElementById('show-values').checked = state.labels.values;
  setMode('explore');
  renderData();
  updateColorControls();
  renderRegions({ fit: true });
}

async function importCSVFiles(files) {
  if (!files.length) return;
  for (const file of files) {
    try {
      await loadCSV(file);
    } catch (err) {
      console.error(err);
      alert(`Não foi possível ler ${file.name}`);
    }
  }
  showImportedData();
}

function showImportedData() {
  state.selectedRowIndex = null;
  state.csvEditing = false;
  renderData();
  updateColorControls();
  refreshVisualization();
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
  document.querySelectorAll('.csv-table tr.selected').forEach(tr => tr.classList.remove('selected'));
  updateDataButtons();

  const colorControls = document.getElementById('color-controls');
  if (mode === 'colors') {
    colorControls.classList.remove('hidden');
    updateColorControls();
  } else {
    colorControls.classList.add('hidden');
  }
  updateModeUI();
}

/**
 * Instruction text and contextual buttons for the current mode.
 */
function updateModeUI() {
  const count = state.selectedRegionIds.size;
  const ds = getActiveDataset();
  let hint;

  if (state.mode === 'merge') {
    hint = count === 0 ? 'Clique em duas ou mais regiões para selecioná-las.'
      : count === 1 ? '1 região selecionada. Clique em pelo menos mais uma.'
      : `${count} regiões selecionadas. Clique em "Unir selecionadas" ou pressione Enter.`;
  } else if (state.mode === 'assign') {
    hint = !ds || !ds.rows.length ? 'Primeiro adicione dados: importe um CSV ou crie linhas no painel Dados.'
      : state.csvEditing ? 'Clique em "Concluir edição" no painel Dados para começar a vincular.'
      : count === 1 ? 'Agora clique em uma linha da tabela para vinculá-la a esta região.'
      : state.selectedRowIndex != null ? 'Agora clique em uma região no mapa.'
      : 'Clique em uma região e depois em uma linha da tabela (ou o contrário).';
  } else if (state.mode === 'colors') {
    hint = ds ? 'Escolha a escala de cores no painel Dados.' : 'Primeiro adicione dados para colorir o mapa.';
  } else {
    hint = 'Passe o mouse sobre uma região para ver o nome e o valor.';
  }

  document.getElementById('mode-hint').textContent = hint;
  document.getElementById('merge-actions').classList.toggle('hidden', state.mode !== 'merge');
  updateMergeButtons();
}

// ---------------------------------------------------------------------------
// Merge
// ---------------------------------------------------------------------------

function startMergeWithName() {
  if (state.selectedRegionIds.size < 2) {
    alert('Selecione pelo menos duas regiões para unir.');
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
  changeRegions('Unindo regiões…', () => mergeSelectedRegions(name));
}

function undoMerge() {
  if (state.mergeHistory.length) changeRegions('Desfazendo união…', undoLastMerge);
}

/** Merging and undoing rebuild the whole map, which blocks the page for a while. */
function changeRegions(message, change) {
  return withBusy(message, () => {
    if (change()) {
      renderRegions();
      renderData();
    }
  });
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
  state.datasets.forEach(ds => {
    const opt = document.createElement('option');
    opt.value = ds.id;
    opt.textContent = ds.name;
    if (ds.id === state.activeDatasetId) opt.selected = true;
    select.appendChild(opt);
  });
}

function updateDataButtons() {
  const ds = getActiveDataset();
  document.getElementById('data-tools').classList.toggle('hidden', !ds);
  document.getElementById('apply-bar').classList.toggle('hidden', !ds);
  document.getElementById('edit-csv-toggle').textContent = state.csvEditing ? 'Concluir edição' : 'Editar células';
  document.getElementById('edit-hint').classList.toggle('hidden', !state.csvEditing);
  document.getElementById('remove-row').disabled = !ds || state.selectedRowIndex == null;
  document.getElementById('auto-assign').disabled = !ds?.rows.length || !state.logicalRegions.length;
}

/** Re-render everything that depends on the datasets. */
function renderData() {
  populateDatasetSelect();
  renderCSVTable();
  updateModeUI();
}

function toggleCsvEditing() {
  state.csvEditing = !state.csvEditing;
  renderData();
}

function onNewTable() {
  createBlankDataset();
  state.selectedRowIndex = null;
  updateColorControls();
  refreshVisualization();
  onAddRow();
}

function onAddRow() {
  if (!getActiveDataset()) {
    createBlankDataset();
    updateColorControls();
  }
  addRow();
  const rowIndex = getActiveDataset().rows.length - 1;
  state.selectedRowIndex = rowIndex;
  state.csvEditing = true;
  renderData();

  const cell = document.querySelector(`.csv-table tr[data-idx="${rowIndex}"] td`);
  if (cell) makeCellEditable(cell);
}

function onRemoveRow() {
  if (state.selectedRowIndex == null) {
    alert('Selecione uma linha primeiro.');
    return;
  }
  if (!confirm(`Remover a linha ${state.selectedRowIndex + 1}?`)) return;
  if (removeRow(state.selectedRowIndex)) {
    renderData();
    setPendingChanges(true);
  }
}

function onAutoAssign() {
  const result = autoAssignByName();
  refreshVisualization();
  renderCSVTable();

  let msg = `Regiões vinculadas pela coluna "${result.nameCol}": ${result.matched}.`;
  if (result.unmatchedRegions.length) {
    msg += `\n\nRegiões sem vínculo (${result.unmatchedRegions.length}):\n` +
      result.unmatchedRegions.slice(0, 15).join(', ') +
      (result.unmatchedRegions.length > 15 ? '…' : '');
  }
  if (result.unmatchedRows.length) {
    msg += `\n\nLinhas sem região (${result.unmatchedRows.length}):\n` +
      result.unmatchedRows.slice(0, 15).join(', ') +
      (result.unmatchedRows.length > 15 ? '…' : '');
  }
  alert(msg);
}

function renderCSVTable() {
  const container = document.getElementById('csv-table-container');
  const ds = getActiveDataset();

  if (!ds) {
    container.innerHTML = `
      <div class="placeholder">
        <p>Nenhum dado ainda.</p>
        <button type="button" class="btn primary import-csv">Importar CSV</button>
        <button type="button" class="btn paste-table">Colar da planilha</button>
        <button type="button" class="btn add-first-row">Adicionar linhas manualmente</button>
      </div>`;
    updateDataButtons();
    return;
  }

  const headers = ds.headers;
  const valueCol = ds.valueColumn;
  const editing = state.csvEditing;
  const assigned = new Set(ds.assignments.values());

  let html = `<table class="csv-table${editing ? ' editing' : ''}"><thead><tr>`;
  headers.forEach(h => {
    html += `<th${h === valueCol ? ' style="background:#ddf4ff"' : ''}>${escapeHtml(h)}</th>`;
  });
  html += '</tr></thead><tbody>';

  ds.rows.forEach((row, idx) => {
    const isSelected = state.selectedRowIndex === idx;
    const cls = [isSelected ? 'selected' : '', assigned.has(idx) ? 'assigned' : ''].filter(Boolean).join(' ');
    html += `<tr data-idx="${idx}" class="${cls}">`;
    headers.forEach(h => {
      const val = formatCell(row[h], ds.percentColumns?.includes(h));
      const editableClass = editing ? 'editable' : '';
      html += `<td class="${editableClass}" data-col="${escapeHtml(h)}" title="${escapeHtml(String(val ?? ''))}">${escapeHtml(String(val ?? ''))}</td>`;
    });
    html += '</tr>';
  });

  html += '</tbody></table>';
  container.innerHTML = html;

  container.querySelectorAll('tbody tr').forEach(tr => {
    tr.addEventListener('click', () => {
      state.selectedRowIndex = parseInt(tr.dataset.idx, 10);
      container.querySelectorAll('tr.selected').forEach(r => r.classList.remove('selected'));
      tr.classList.add('selected');
      updateDataButtons();

      if (!editing) {
        if (state.mode === 'assign' && state.selectedRegionIds.size === 1) completeAssignment();
        else updateModeUI();
      }
    });
  });

  if (editing) {
    container.querySelectorAll('td.editable').forEach(td => {
      td.addEventListener('click', () => makeCellEditable(td));
    });
  }

  updateDataButtons();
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

  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    td.removeEventListener('keydown', onKey);
    td.contentEditable = 'false';
    td.classList.remove('editing-cell');
    if (save) {
      const value = td.textContent.trim();
      updateCell(rowIndex, column, value);
      td.title = value;
      if (value !== original && column === getActiveDataset()?.valueColumn) setPendingChanges(true);
    } else {
      td.textContent = original;
    }
  };

  const onKey = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); td.blur(); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); td.blur(); }
    if (e.key === 'Tab') {
      e.preventDefault();
      const cells = Array.from(document.querySelectorAll('.csv-table td.editable'));
      const next = cells[cells.indexOf(td) + (e.shiftKey ? -1 : 1)];
      td.blur();
      if (next) next.click();
      else if (!e.shiftKey) onAddRow(); // Tab past the last cell starts a new row
    }
  };

  td.addEventListener('keydown', onKey);
  td.addEventListener('blur', () => finish(true), { once: true });
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

function exportGeoJSON() {
  const blob = new Blob([JSON.stringify(logicalRegionsToFeatureCollection())], { type: 'application/geo+json' });
  downloadBlob(blob, `regioes-${today()}.geojson`);
}

async function onExportSession() {
  try {
    await withBusy('Salvando sessão…', exportSession);
  } catch (err) {
    console.error(err);
    alert('Não foi possível salvar a sessão. Veja o console para detalhes.');
  }
}

window.__state = state;
window.renderRegions = renderRegions;
