import type { AreaForecast, Borough, ByLevel, OffenseLevel } from '../api/types';
import { boroughName, precinctName } from './geo';

export type ViewLevel = 'precinct' | 'borough';

/** Anything with a row per precinct: one hour or one whole day. */
export interface AreaSource {
  areas: AreaForecast[];
}

/** One area (precinct or borough) in one hour or on one day, ready to show. */
export interface AreaRow {
  /** Matches the map feature: "75" or "BROOKLYN". */
  key: string;
  name: string;
  borough: Borough;
  precinct: number | null;
  /** Totals for the selected offense levels only. */
  predicted: number;
  usual: number;
  /** (predicted - usual) / usual. 0.12 means 12% above usual. null if usual is 0. */
  change: number | null;
  predictedByLevel: ByLevel;
  usualByLevel: ByLevel;
}

export interface Totals {
  predicted: number;
  usual: number;
  change: number | null;
}

const ZERO: ByLevel = { felony: 0, misdemeanor: 0, violation: 0 };

export function sumLevels(values: ByLevel, levels: readonly OffenseLevel[]): number {
  return levels.reduce((sum, level) => sum + values[level], 0);
}

function addLevels(a: ByLevel, b: ByLevel): ByLevel {
  return {
    felony: a.felony + b.felony,
    misdemeanor: a.misdemeanor + b.misdemeanor,
    violation: a.violation + b.violation,
  };
}

export function changeOf(predicted: number, usual: number): number | null {
  return usual > 0 ? (predicted - usual) / usual : null;
}

function makeRow(
  key: string,
  name: string,
  borough: Borough,
  precinct: number | null,
  predictedByLevel: ByLevel,
  usualByLevel: ByLevel,
  levels: readonly OffenseLevel[],
): AreaRow {
  const predicted = sumLevels(predictedByLevel, levels);
  const usual = sumLevels(usualByLevel, levels);
  return { key, name, borough, precinct, predicted, usual, change: changeOf(predicted, usual), predictedByLevel, usualByLevel };
}

/** True if the webserver sends one row per precinct (not just per borough). */
export function hasPrecinctData(source: AreaSource): boolean {
  return source.areas.some((a) => a.precinct !== null);
}

/**
 * Turns one hour or one day into rows for the chosen view.
 * Borough rows are the sum of all precincts in that borough.
 */
export function buildAreaRows(source: AreaSource, view: ViewLevel, levels: readonly OffenseLevel[]): AreaRow[] {
  if (view === 'precinct') {
    return source.areas
      .filter((a) => a.precinct !== null)
      .map((a) => makeRow(String(a.precinct), precinctName(a.precinct!), a.borough, a.precinct, a.predicted, a.usual, levels));
  }

  const sums = new Map<Borough, { predicted: ByLevel; usual: ByLevel }>();
  for (const a of source.areas) {
    const current = sums.get(a.borough) ?? { predicted: ZERO, usual: ZERO };
    sums.set(a.borough, { predicted: addLevels(current.predicted, a.predicted), usual: addLevels(current.usual, a.usual) });
  }
  return [...sums].map(([borough, s]) => makeRow(borough, boroughName(borough), borough, null, s.predicted, s.usual, levels));
}

/** Citywide totals for one hour or one day. */
export function cityTotals(source: AreaSource, levels: readonly OffenseLevel[]): Totals {
  let predicted = 0;
  let usual = 0;
  for (const a of source.areas) {
    predicted += sumLevels(a.predicted, levels);
    usual += sumLevels(a.usual, levels);
  }
  return { predicted, usual, change: changeOf(predicted, usual) };
}

/** Citywide change per offense level for one hour or one day. */
export function changeByLevel(source: AreaSource): Record<OffenseLevel, number | null> {
  let predicted = ZERO;
  let usual = ZERO;
  for (const a of source.areas) {
    predicted = addLevels(predicted, a.predicted);
    usual = addLevels(usual, a.usual);
  }
  return {
    felony: changeOf(predicted.felony, usual.felony),
    misdemeanor: changeOf(predicted.misdemeanor, usual.misdemeanor),
    violation: changeOf(predicted.violation, usual.violation),
  };
}
