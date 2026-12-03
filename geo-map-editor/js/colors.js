/**
 * Color scales. Three types per dataset:
 *   gradient – continuous interpolation between min and max color
 *   steps    – the gradient split into N equal intervals between min and max value
 *   ranges   – user-defined intervals, each with its own color
 */

import { getActiveDataset, getColorConfig } from './state.js';
import { getAssignedValue, getValueRange, getValueUnit } from './data.js';
import { formatNumber } from './util.js';

export const NO_COLOR = '#cccccc';
export const MIN_STEPS = 2;
export const MAX_STEPS = 20;

export function interpolateColor(hex1, hex2, t) {
  t = Math.max(0, Math.min(1, t));
  const channel = (hex, i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return '#' + [0, 1, 2]
    .map(i => Math.round(channel(hex1, i) + (channel(hex2, i) - channel(hex1, i)) * t))
    .map(n => n.toString(16).padStart(2, '0'))
    .join('');
}

/** Equal-width intervals between the min and max value, colored along the gradient. */
export function getSteps(cfg) {
  const { min, max } = getValueRange();
  const count = max > min ? cfg.steps : 1;
  const width = (max - min) / count;
  return Array.from({ length: count }, (_, i) => ({
    from: min + width * i,
    to: i === count - 1 ? max : min + width * (i + 1),
    color: interpolateColor(cfg.minColor, cfg.maxColor, count === 1 ? 0.5 : i / (count - 1))
  }));
}

/**
 * Manual range holding the value. Both ends are inclusive, an empty end means
 * "no limit", and when ranges overlap the one listed last wins.
 */
export function findRange(ranges, value) {
  return ranges.findLast(r =>
    (r.from != null || r.to != null) &&
    (r.from == null || value >= r.from) &&
    (r.to == null || value <= r.to)
  ) || null;
}

/**
 * Build a regionId → color function for the active dataset. The value range and
 * intervals are computed once here, not once per region.
 */
export function createColorScale() {
  const ds = getActiveDataset();
  if (!ds) return () => NO_COLOR;

  const cfg = getColorConfig(ds.id);
  const { min, max } = getValueRange();
  const steps = cfg.type === 'steps' ? getSteps(cfg) : null;

  return (regionId) => {
    const value = getAssignedValue(regionId);
    if (value == null) return NO_COLOR;

    if (cfg.type === 'ranges') {
      return findRange(cfg.ranges, value)?.color ?? NO_COLOR;
    }

    // Values outside a manual min/max get the endpoint colors
    const t = max === min ? 0.5 : Math.max(0, Math.min(1, (value - min) / (max - min)));

    if (steps) {
      // A value on a boundary belongs to the upper interval
      return steps[Math.min(steps.length - 1, Math.floor(t * steps.length + 1e-9))].color;
    }

    return interpolateColor(cfg.minColor, cfg.maxColor, t);
  };
}

export function rangeLabel({ from, to }) {
  const format = (n) => formatNumber(n) + getValueUnit();
  if (from == null) return `até ${format(to)}`;
  if (to == null) return `a partir de ${format(from)}`;
  return `${format(from)} – ${format(to)}`;
}
