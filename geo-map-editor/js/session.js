/**
 * Save and restore a working session as a ZIP:
 *   session.json  – regions, merge history, tables, links and colors (used on import)
 *   map.geojson   – original map geometry (used on import)
 *   dados/*.csv   – a readable copy of each table
 *   vinculos.csv  – a readable copy of the region ↔ row links
 */

import { state, reserveIds, resetSelection } from './state.js';
import { downloadBlob, today } from './util.js';

const SESSION_VERSION = 2;

export async function exportSession() {
  const zip = new JSZip(); // global from jszip

  const session = {
    version: SESSION_VERSION,
    exportedAt: new Date().toISOString(),
    logicalRegions: state.logicalRegions,
    mergeHistory: state.mergeHistory,
    datasets: state.datasets.map(ds => ({
      ...ds, assignments: Array.from(ds.assignments.entries())
    })),
    colorConfigs: state.colorConfigs,
    activeDatasetId: state.activeDatasetId,
    labels: state.labels
  };

  zip.file('session.json', JSON.stringify(session));
  zip.file('map.geojson', JSON.stringify(state.originalFeatures));

  const links = [];
  state.datasets.forEach((ds, i) => {
    const safeName = ds.name.replace(/\.csv$/i, '').replace(/[^\p{L}\p{N} _.-]/gu, '_');
    zip.file(`dados/${i + 1}-${safeName}.csv`, Papa.unparse({
      fields: ds.headers,
      data: ds.rows.map(row => ds.headers.map(h => withUnit(ds, h, row[h])))
    }));

    for (const [regionId, rowIndex] of ds.assignments) {
      const region = state.logicalRegions.find(r => r.id === regionId);
      if (!region) continue; // region currently hidden inside a merge
      links.push([ds.name, region.name, rowIndex + 1, withUnit(ds, ds.valueColumn, ds.rows[rowIndex]?.[ds.valueColumn])]);
    }
  });
  zip.file('vinculos.csv', Papa.unparse({ fields: ['tabela', 'região', 'linha', 'valor'], data: links }));

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  downloadBlob(blob, `sessao-mapa-${today()}.zip`);
}

function withUnit(ds, column, value) {
  const isPercent = typeof value === 'number' && ds.percentColumns?.includes(column);
  return isPercent ? `${value}%` : value ?? '';
}

/**
 * Replace the current state with the contents of a session ZIP (already opened with JSZip).
 */
export async function importSession(zip) {
  const sessionFile = zip.file('session.json');
  const mapFile = zip.file('map.geojson');
  if (!sessionFile || !mapFile) throw new Error('The session file is incomplete.');

  const session = JSON.parse(await sessionFile.async('string'));
  const originalFeatures = JSON.parse(await mapFile.async('string'));
  if (session.version !== SESSION_VERSION) {
    throw new Error(`Unsupported session version: ${session.version}`);
  }

  const datasets = session.datasets.map(ds => ({ ...ds, assignments: new Map(ds.assignments) }));

  state.originalFeatures = originalFeatures;
  state.logicalRegions = session.logicalRegions;
  state.mergeHistory = session.mergeHistory;
  state.datasets = datasets;
  state.colorConfigs = session.colorConfigs;
  state.activeDatasetId = session.activeDatasetId;
  state.csvEditing = false;
  state.labels = { names: false, values: true, ...session.labels };
  resetSelection();

  reserveIds(
    [session.logicalRegions, ...session.mergeHistory].flat().map(r => r.id),
    datasets.map(d => d.id)
  );
}
