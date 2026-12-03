/**
 * Import a table pasted from a spreadsheet (tab-separated text on the clipboard).
 */

import { addDataset, parseNumber, pickValueColumn } from './data.js';

const NUMBER = /^-?\d+([.,]\d+)*\s*%?$/;

const $ = (id) => document.getElementById(id);

/** Split the pasted text into rows of trimmed cells, ignoring blank lines. */
function toMatrix(text) {
  const { data } = Papa.parse(text, {
    delimiter: text.includes('\t') ? '\t' : '', // '' = guess
    skipEmptyLines: 'greedy'
  });
  return data.map(row => row.map(cell => cell.trim()));
}

/** A first row without any number after the name column is taken as the header. */
function looksLikeHeader(matrix) {
  return matrix.length > 1 && !matrix[0].slice(1).some(cell => NUMBER.test(cell));
}

function buildTable(matrix, hasHeader) {
  const width = Math.max(...matrix.map(row => row.length));
  const body = hasHeader ? matrix.slice(1) : matrix;

  const headers = [];
  for (let i = 0; i < width; i++) {
    const fallback = i === 0 ? 'região' : i === 1 ? 'valor' : `valor ${i}`;
    const base = (hasHeader && matrix[0][i]) || fallback;
    let name = base;
    for (let n = 2; headers.includes(name); n++) name = `${base} ${n}`;
    headers.push(name);
  }

  const percentColumns = headers.filter((_, i) => {
    const numbers = body.map(row => row[i] ?? '').filter(cell => NUMBER.test(cell));
    return numbers.length > 0 && numbers.every(cell => cell.endsWith('%'));
  });

  const rows = body.map(cells => Object.fromEntries(headers.map((h, i) => {
    const cell = cells[i] ?? '';
    const isPercent = cell.endsWith('%');
    // Leading zeros mean a code, not a quantity
    if (!NUMBER.test(cell) || /^-?0\d/.test(cell) || (isPercent && !percentColumns.includes(h))) {
      return [h, cell];
    }
    const n = parseNumber(cell.replace(/\s*%$/, ''));
    return [h, Number.isNaN(n) ? cell : n];
  })));

  return { headers, rows, percentColumns, valueColumn: pickValueColumn(headers, rows) };
}

/** Wire the paste dialog; onImported runs after a table is added. */
export function bindPaste(onImported) {
  const dialog = $('paste-dialog');
  const text = $('paste-text');
  const header = $('paste-header');
  const status = $('paste-status');
  let headerChosen = false;

  const update = () => {
    const matrix = toMatrix(text.value);
    if (!headerChosen) header.checked = matrix.length > 0 && looksLikeHeader(matrix);
    const columns = Math.max(0, ...matrix.map(row => row.length));
    const rows = matrix.length - (header.checked ? 1 : 0);
    const valid = columns >= 2 && rows >= 1;
    $('paste-submit').disabled = !valid;
    status.textContent = !matrix.length ? ''
      : valid ? `Linhas: ${rows}. Colunas: ${columns}.`
      : 'Copie pelo menos duas colunas: nome da região e valor.';
  };

  const open = (content = '') => {
    text.value = content;
    headerChosen = false;
    update();
    dialog.showModal();
    text.focus();
  };

  document.addEventListener('click', (e) => {
    if (e.target.closest('.paste-table')) open();
  });

  // Ctrl+V anywhere on the page, outside of fields being edited
  document.addEventListener('paste', (e) => {
    if (e.target.closest?.('input, textarea, [contenteditable="true"]')) return;
    if (document.querySelector('dialog[open]')) return;
    const content = e.clipboardData.getData('text/plain');
    if (!content.includes('\t')) return;
    e.preventDefault();
    open(content);
  });

  // Tab must type a tab here, so columns can also be entered by hand
  text.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.shiftKey) return;
    e.preventDefault();
    text.setRangeText('\t', text.selectionStart, text.selectionEnd, 'end');
    update();
  });

  text.addEventListener('input', update);
  header.addEventListener('change', () => {
    headerChosen = true;
    update();
  });
  $('paste-cancel').addEventListener('click', () => dialog.close());
  $('paste-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const table = buildTable(toMatrix(text.value), header.checked);
    dialog.close();
    addDataset(table);
    onImported();
  });
}
