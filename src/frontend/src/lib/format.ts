/**
 * Number and unit formatting. The API always sends metric values
 * (°C, mm, cm, km/h); the person can switch the display to US units.
 */

export type Units = 'us' | 'metric';
export const UNIT_OPTIONS: readonly Units[] = ['us', 'metric'];

const MINUS = '−'; // a real minus sign, wider than a hyphen

export function temperature(celsius: number, units: Units): string {
  return units === 'us' ? `${Math.round((celsius * 9) / 5 + 32)}°F` : `${Math.round(celsius)}°C`;
}

/** "41°–48°F" */
export function temperatureRange(minC: number, maxC: number, units: Units): string {
  const convert = (c: number) => Math.round(units === 'us' ? (c * 9) / 5 + 32 : c);
  return `${convert(minC)}°–${convert(maxC)}°${units === 'us' ? 'F' : 'C'}`;
}

export function precipitation(mm: number, units: Units): string {
  if (units === 'us') {
    const inches = mm / 25.4;
    return `${inches < 1 ? inches.toFixed(2) : inches.toFixed(1)} in`;
  }
  return `${mm < 10 ? mm.toFixed(1) : Math.round(mm)} mm`;
}

export function snowfall(cm: number, units: Units): string {
  return units === 'us' ? `${(cm / 2.54).toFixed(1)} in` : `${cm.toFixed(1)} cm`;
}

export function windSpeed(kmh: number, units: Units): string {
  return units === 'us' ? `${Math.round(kmh * 0.621371)} mph` : `${Math.round(kmh)} km/h`;
}

export function distance(metres: number, units: Units): string {
  return units === 'us' ? `${(metres / 1609.34).toFixed(1)} mi` : `${(metres / 1000).toFixed(1)} km`;
}

/** Whole numbers with thousands separators: 1,412 */
export function count(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

/** 0.123 -> "+12%", -0.04 -> "−4%", 0.001 -> "±0%" */
export function percentChange(change: number | null): string {
  if (change === null) return 'n/a';
  const pct = Math.round(change * 100);
  if (pct === 0) return '±0%';
  return pct > 0 ? `+${pct}%` : `${MINUS}${Math.abs(pct)}%`;
}

/** For values that are already percentages: 3.14 -> "+3.1%" */
export function signedPercent(value: number, digits = 1): string {
  const rounded = Number(value.toFixed(digits));
  if (rounded === 0) return '±0%';
  return rounded > 0 ? `+${rounded.toFixed(digits)}%` : `${MINUS}${Math.abs(rounded).toFixed(digits)}%`;
}

/** 0.123 -> "12% above usual" */
export function describeChange(change: number | null): string {
  if (change === null) return 'no usual level to compare with';
  const pct = Math.round(change * 100);
  if (pct === 0) return 'about as usual';
  return `${Math.abs(pct)}% ${pct > 0 ? 'above' : 'below'} usual`;
}

/** Correlation coefficient: 0.46 -> "+0.46" */
export function coefficient(r: number): string {
  if (Math.abs(r) < 0.005) return '0.00';
  return r > 0 ? `+${r.toFixed(2)}` : `${MINUS}${Math.abs(r).toFixed(2)}`;
}
