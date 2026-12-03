/**
 * "Cores" panel: choose the color scale type and edit its settings.
 */

import { state, getActiveDataset, getColorConfig } from './state.js';
import { getAssignedValue, getValueRange, parseNumber } from './data.js';
import { getSteps, findRange, MIN_STEPS, MAX_STEPS } from './colors.js';
import { setPendingChanges } from './map.js';
import { formatCell } from './util.js';

const NEW_RANGE_COLORS = ['#d73027', '#4575b4', '#1a9850', '#fdae61', '#7b3294', '#fee08b'];

const $ = (id) => document.getElementById(id);

function activeConfig() {
  return getActiveDataset() ? getColorConfig(state.activeDatasetId) : null;
}

/** Empty → null; invalid text → null and the field is highlighted. */
function readNumber(input) {
  const text = input.value.trim();
  const n = text === '' ? null : parseNumber(text);
  input.classList.toggle('invalid', Number.isNaN(n));
  return Number.isNaN(n) ? null : n;
}

export function bindColorPanel() {
  $('color-type').addEventListener('change', (e) => {
    const cfg = activeConfig();
    if (!cfg) return;
    cfg.type = e.target.value;
    if (cfg.type === 'ranges' && !cfg.ranges.length) cfg.ranges = initialRanges(cfg);
    updateColorControls();
    setPendingChanges(true);
  });

  for (const [id, key] of [['color-min', 'minColor'], ['color-max', 'maxColor']]) {
    $(id).addEventListener('input', (e) => {
      const cfg = activeConfig();
      if (!cfg) return;
      cfg[key] = e.target.value;
      setPendingChanges(true);
    });
  }

  for (const [id, key] of [['range-min', 'minValue'], ['range-max', 'maxValue']]) {
    $(id).addEventListener('change', (e) => {
      const cfg = activeConfig();
      if (!cfg) return;
      cfg[key] = readNumber(e.target);
      setPendingChanges(true);
    });
  }

  $('step-count').addEventListener('change', (e) => {
    const cfg = activeConfig();
    if (!cfg) return;
    const n = Math.round(Number(e.target.value)) || cfg.steps;
    cfg.steps = Math.max(MIN_STEPS, Math.min(MAX_STEPS, n));
    e.target.value = cfg.steps;
    setPendingChanges(true);
  });

  $('reset-range').addEventListener('click', () => {
    const cfg = activeConfig();
    if (!cfg) return;
    cfg.minValue = null;
    cfg.maxValue = null;
    updateColorControls();
    setPendingChanges(true);
  });

  $('add-range').addEventListener('click', () => {
    const cfg = activeConfig();
    if (!cfg) return;
    const end = cfg.ranges.at(-1)?.to;
    cfg.ranges.push({
      from: end == null ? null : (Number.isInteger(end) ? end + 1 : end),
      to: null,
      color: NEW_RANGE_COLORS[cfg.ranges.length % NEW_RANGE_COLORS.length]
    });
    renderRanges(cfg);
    setPendingChanges(true);
  });

  // Fired whenever the map is updated, so the warning follows data changes
  document.addEventListener('legend-updated', updateRangeWarning);
}

/** Load the active dataset's settings into the panel. */
export function updateColorControls() {
  const cfg = activeConfig();
  $('color-settings').classList.toggle('hidden', !cfg);
  if (!cfg) return;

  $('color-type').value = cfg.type;
  $('color-min').value = cfg.minColor;
  $('color-max').value = cfg.maxColor;
  $('step-count').value = cfg.steps;
  for (const [id, value] of [['range-min', cfg.minValue], ['range-max', cfg.maxValue]]) {
    $(id).value = value != null ? formatCell(value) : '';
    $(id).classList.remove('invalid');
  }

  $('gradient-settings').classList.toggle('hidden', cfg.type === 'ranges');
  $('step-settings').classList.toggle('hidden', cfg.type !== 'steps');
  $('range-settings').classList.toggle('hidden', cfg.type !== 'ranges');
  renderRanges(cfg);
  updateRangeWarning();
}

/** Starting point for manual ranges: the current equal intervals, if there is data. */
function initialRanges(cfg) {
  const hasData = getActiveDataset().assignments.size > 0 ||
    (cfg.minValue != null && cfg.maxValue != null);
  if (!hasData) return [{ from: null, to: null, color: NEW_RANGE_COLORS[0] }];

  const { min, max } = getValueRange();
  const round = (n) => (n === min || n === max ? n : Math.round(n * 100) / 100);
  return getSteps(cfg).map(s => ({ from: round(s.from), to: round(s.to), color: s.color }));
}

function renderRanges(cfg) {
  const list = $('range-list');
  list.innerHTML = '';

  cfg.ranges.forEach((range, index) => {
    const row = document.createElement('div');
    row.className = 'range-item';
    row.innerHTML = `
      <input type="color" title="Cor da faixa" />
      <input type="text" inputmode="decimal" class="from" placeholder="sem limite" aria-label="De" />
      <span>até</span>
      <input type="text" inputmode="decimal" class="to" placeholder="sem limite" aria-label="Até" />
      <button type="button" class="btn small" title="Remover faixa">×</button>`;

    const color = row.querySelector('input[type="color"]');
    color.value = range.color;
    color.addEventListener('input', () => {
      range.color = color.value;
      setPendingChanges(true);
    });

    for (const key of ['from', 'to']) {
      const input = row.querySelector(`.${key}`);
      input.value = range[key] != null ? formatCell(range[key]) : '';
      input.addEventListener('change', () => {
        range[key] = readNumber(input);
        setPendingChanges(true);
      });
    }

    row.querySelector('button').addEventListener('click', () => {
      cfg.ranges.splice(index, 1);
      renderRanges(cfg);
      setPendingChanges(true);
    });

    list.appendChild(row);
  });
}

function updateRangeWarning() {
  const cfg = activeConfig();
  const warning = $('range-warning');
  let outside = 0;

  if (cfg?.type === 'ranges') {
    const ds = getActiveDataset();
    for (const region of state.logicalRegions) {
      if (!ds.assignments.has(region.id)) continue;
      const value = getAssignedValue(region.id);
      if (value != null && !findRange(cfg.ranges, value)) outside++;
    }
  }

  warning.textContent = outside ? `Regiões com valor fora das faixas (em cinza): ${outside}.` : '';
  warning.classList.toggle('hidden', !outside);
}
