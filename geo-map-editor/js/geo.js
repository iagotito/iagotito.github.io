/**
 * Geographic data loading and region management.
 * Original features stay immutable.
 */

import { state, generateRegionId } from './state.js';

/**
 * Load a Shapefile ZIP and initialize logical regions (1:1 with features).
 */
export async function loadShapefile(arrayBuffer) {
  const geojson = await shp(arrayBuffer); // global from shpjs
  return initRegions(geojson);
}

/**
 * Load GeoJSON text (including files produced by "Export > Map only").
 */
export function loadGeoJSON(text) {
  return initRegions(JSON.parse(text));
}

function initRegions(geojson) {
  // Normalize to a list of features
  let features;
  if (Array.isArray(geojson)) {
    features = geojson.flatMap(g => g.features || []);
  } else if (geojson.type === 'FeatureCollection') {
    features = geojson.features || [];
  } else {
    features = [geojson];
  }

  features = features.filter(f => f?.type === 'Feature' && f.geometry);
  if (!features.length) throw new Error('No map features found in this file.');

  // Assign stable internal ids
  features = features.map((original, i) => {
    const f = structuredClone(original);
    f._internalId = `f${i}`;
    const props = { ...f.properties };
    props._displayName =
      props._name ||
      props._displayName ||
      props.NM_MUN ||
      props.NOME ||
      props.name ||
      props.NAME ||
      props.municipio ||
      `Região ${i + 1}`;
    delete props._name;
    delete props._regionId;
    f.properties = props;
    return f;
  });

  state.originalFeatures = { type: 'FeatureCollection', features };

  state.logicalRegions = features.map((f) => ({
    id: generateRegionId(),
    name: f.properties._displayName,
    featureIds: [f._internalId],
    isMerged: false
  }));

  state.mergeHistory = [];
  return state.originalFeatures;
}

/**
 * Get original feature by internal id.
 */
export function getOriginalFeature(id) {
  return state.originalFeatures?.features.find(f => f._internalId === id) || null;
}

/**
 * Build a dissolved geometry for a logical region.
 * Adjacent polygons that share borders are unioned so internal lines disappear.
 * Disconnected parts remain as a MultiPolygon.
 */
function dissolveGeometries(features) {
  if (features.length === 0) return null;
  if (features.length === 1) return features[0].geometry;

  if (typeof turf === 'undefined') {
    return multiFromFeatures(features);
  }

  try {
    let result = turf.feature(features[0].geometry);

    for (let i = 1; i < features.length; i++) {
      const next = turf.feature(features[i].geometry);
      try {
        const u = turf.union(result, next);
        if (u && u.geometry) {
          result = u;
        } else {
          result = combineAsMulti(result, next);
        }
      } catch {
        result = combineAsMulti(result, next);
      }
    }
    return result.geometry;
  } catch (err) {
    console.warn('Dissolve failed, falling back to MultiPolygon', err);
    return multiFromFeatures(features);
  }
}

function multiFromFeatures(features) {
  const geometries = features.map(f => f.geometry);
  const allPolygons = geometries.every(g =>
    g.type === 'Polygon' || g.type === 'MultiPolygon'
  );
  if (allPolygons) {
    const coords = [];
    geometries.forEach(g => {
      if (g.type === 'Polygon') coords.push(g.coordinates);
      else coords.push(...g.coordinates);
    });
    return { type: 'MultiPolygon', coordinates: coords };
  }
  return { type: 'GeometryCollection', geometries };
}

function combineAsMulti(a, b) {
  const ga = a.geometry;
  const gb = b.geometry;
  const coords = [];
  const push = (g) => {
    if (g.type === 'Polygon') coords.push(g.coordinates);
    else if (g.type === 'MultiPolygon') coords.push(...g.coordinates);
  };
  push(ga);
  push(gb);
  return turf.feature({ type: 'MultiPolygon', coordinates: coords });
}

/**
 * Create a GeoJSON representation of a logical region.
 * Shared boundaries of adjacent parts are dissolved.
 */
export function regionToGeoJSON(region) {
  const features = region.featureIds
    .map(id => getOriginalFeature(id))
    .filter(Boolean);

  if (features.length === 0) return null;

  if (features.length === 1) {
    return {
      type: 'Feature',
      properties: {
        ...features[0].properties,
        _regionId: region.id,
        _name: region.name
      },
      geometry: features[0].geometry
    };
  }

  const geometry = dissolveGeometries(features);

  return {
    type: 'Feature',
    properties: {
      _regionId: region.id,
      _name: region.name
    },
    geometry
  };
}

/**
 * Merge currently selected regions into one new logical region with a custom name.
 * Clears selection after success so the next merge starts fresh.
 */
export function mergeSelectedRegions(customName) {
  const selected = Array.from(state.selectedRegionIds);
  if (selected.length < 2) return false;

  // Snapshot for undo
  state.mergeHistory.push(structuredClone(state.logicalRegions));

  const toMerge = state.logicalRegions.filter(r => selected.includes(r.id));
  const remaining = state.logicalRegions.filter(r => !selected.includes(r.id));

  const allFeatureIds = toMerge.flatMap(r => r.featureIds);
  const name = (customName && customName.trim()) ||
    (toMerge.map(r => r.name).join(' + ').slice(0, 60));

  const newRegion = {
    id: generateRegionId(),
    name: name.trim(),
    featureIds: allFeatureIds,
    isMerged: true
  };

  state.logicalRegions = [...remaining, newRegion];

  // IMPORTANT: clear selection completely so the next merge is independent
  state.selectedRegionIds.clear();

  return true;
}

/**
 * Undo the last merge.
 */
export function undoLastMerge() {
  if (state.mergeHistory.length === 0) return false;
  state.logicalRegions = state.mergeHistory.pop();
  state.selectedRegionIds.clear();
  return true;
}

/**
 * Reset all merges (back to original 1:1 regions).
 */
export function resetAllMerges() {
  if (!state.originalFeatures) return false;

  state.mergeHistory = [];
  state.logicalRegions = state.originalFeatures.features.map(f => ({
    id: generateRegionId(),
    name: f.properties._displayName,
    featureIds: [f._internalId],
    isMerged: false
  }));
  state.selectedRegionIds.clear();
  return true;
}

/**
 * Find logical region that contains a given original feature id.
 */
export function findRegionByFeatureId(featureId) {
  return state.logicalRegions.find(r => r.featureIds.includes(featureId)) || null;
}

/**
 * Build a FeatureCollection of the current logical regions (dissolved).
 * Useful for Export GeoJSON.
 */
export function logicalRegionsToFeatureCollection() {
  const features = state.logicalRegions
    .map(r => regionToGeoJSON(r))
    .filter(Boolean);
  return {
    type: 'FeatureCollection',
    features
  };
}
