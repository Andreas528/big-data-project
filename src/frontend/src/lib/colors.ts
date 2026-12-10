import type { AreaRow } from './aggregate';

/*
 * Map colours. Each colour has one job:
 *  - Change from usual (diverging): blue = below usual, grey = as usual, red = above usual.
 *  - Expected crimes (sequential): one orange hue, dark = few, bright = many.
 * The steps were computed in the OKLab colour space from a validated palette
 * and checked for colour-blind separation and contrast against the dark map.
 */
const BELOW_USUAL = ['#383838', '#3c4d62', '#3d628e', '#3a77bd', '#338ced']; // usual -> far below
const ABOVE_USUAL = ['#383838', '#634543', '#8f504e', '#bc5a59', '#eb6263']; // usual -> far above
const EXPECTED = ['#853202', '#a74100', '#cb5103', '#e86726', '#fe854f', '#feaf8d', '#fed3c1']; // few -> many

export const NO_DATA_COLOR = '#1c2537';

/** Colours used by the charts (SVG needs real values, not CSS variables). */
export const CHART_COLORS = {
  expected: '#e86726',
  usual: '#7d8799',
  above: '#eb6263',
  below: '#338ced',
  grid: '#1f2a40',
  axis: '#33415c',
  text: '#9aa6bb',
  surface: '#111a2b',
};

export type ColorMode = 'change' | 'count';

export interface ColorScale {
  mode: ColorMode;
  color(row: AreaRow | undefined): string;
  /** CSS gradient for the legend bar. */
  gradient: string;
  /** Tick labels under the legend bar, left to right. */
  ticks: string[];
}

function hexToRgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

/** Picks a colour along a list of colour stops; t goes from 0 to 1. */
function interpolate(stops: string[], t: number): string {
  const x = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(Math.floor(x), stops.length - 2);
  const a = hexToRgb(stops[i]);
  const b = hexToRgb(stops[i + 1]);
  const f = x - i;
  return `#${a.map((v, k) => Math.round(v + (b[k] - v) * f).toString(16).padStart(2, '0')).join('')}`;
}

/** Rounds the largest change up to a whole 5%, between 10% and 50%. */
export function niceChangeExtent(maxAbsChange: number): number {
  const steps = Math.ceil((maxAbsChange * 100) / 5) * 5;
  return Math.min(50, Math.max(10, steps)) / 100;
}

/**
 * The value below which `share` of the values lie (0.9 = 90th percentile).
 * Used for the colour scale, so a few tiny areas with a huge percentage
 * (1 crime instead of 0.5 = +100%) don't wash out every other colour.
 */
export function quantile(values: number[], share: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))];
}

/** The diverging colour for a change from usual; extent 0.2 = strongest colours at ±20%. */
export function changeColor(change: number | null, extent: number): string {
  if (change === null) return NO_DATA_COLOR;
  return interpolate(change < 0 ? BELOW_USUAL : ABOVE_USUAL, Math.abs(change) / extent);
}

/** extent 0.2 means the strongest colours are reached at -20% and +20%. */
export function changeScale(extent: number): ColorScale {
  const pct = Math.round(extent * 100);
  return {
    mode: 'change',
    color(row) {
      return row ? changeColor(row.change, extent) : NO_DATA_COLOR;
    },
    gradient: `linear-gradient(to right, ${[...BELOW_USUAL].reverse().join(', ')}, ${ABOVE_USUAL.slice(1).join(', ')})`,
    ticks: [`−${pct}%`, 'Usual', `+${pct}%`],
  };
}

/** Hourly numbers per precinct are small (0.4 crimes), so below 10 the scale uses halves. */
export function countScale(max: number): ColorScale {
  const top = max >= 10 ? Math.ceil(max) : Math.max(0.5, Math.ceil(max * 2) / 2);
  const tick = (n: number) => (top >= 10 ? String(Math.round(n)) : String(Math.round(n * 100) / 100));
  return {
    mode: 'count',
    color(row) {
      if (!row) return NO_DATA_COLOR;
      return interpolate(EXPECTED, row.predicted / top);
    },
    gradient: `linear-gradient(to right, ${EXPECTED.join(', ')})`,
    ticks: ['0', tick(top / 2), tick(top)],
  };
}
