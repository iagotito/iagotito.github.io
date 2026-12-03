/**
 * Small shared helpers.
 */

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function today() {
  return new Date().toISOString().slice(0, 10);
}

export function formatNumber(n) {
  if (n == null) return '';
  const digits = Math.abs(n) >= 1000 ? 0 : 2;
  return n.toLocaleString('pt-BR', { maximumFractionDigits: digits });
}

/** Editable form of a number: decimal comma, no thousands separator. */
export function formatCell(value, isPercent = false) {
  if (typeof value !== 'number') return value;
  return String(value).replace('.', ',') + (isPercent ? '%' : '');
}
