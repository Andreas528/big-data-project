import { describe, expect, it } from 'vitest';
import type { DayForecast } from '../api/types';
import { buildMockForecast } from '../api/mock';
import { buildAreaRows, cityTotals, hasPrecinctData } from './aggregate';
import { changeScale, countScale, NO_DATA_COLOR, niceChangeExtent } from './colors';
import { addDays, dayLabel, newYorkDate } from './dates';
import * as fmt from './format';
import { boroughForPrecinct, precinctName } from './geo';
import { buildInsights } from './insights';

const day: DayForecast = {
  date: '2026-12-02',
  weather: { tempMin: 2, tempMax: 8, precipitationSum: 0 },
  areas: [
    { precinct: 75, borough: 'BROOKLYN', predicted: { felony: 10, misdemeanor: 20, violation: 5 }, usual: { felony: 8, misdemeanor: 18, violation: 4 } },
    { precinct: 73, borough: 'BROOKLYN', predicted: { felony: 6, misdemeanor: 9, violation: 1 }, usual: { felony: 6, misdemeanor: 10, violation: 2 } },
    { precinct: 14, borough: 'MANHATTAN', predicted: { felony: 12, misdemeanor: 25, violation: 3 }, usual: { felony: 12, misdemeanor: 25, violation: 3 } },
  ],
};

describe('aggregate', () => {
  it('builds precinct rows for the selected offense levels', () => {
    const rows = buildAreaRows(day, 'precinct', ['felony', 'misdemeanor']);
    const p75 = rows.find((r) => r.key === '75')!;
    expect(p75.predicted).toBe(30);
    expect(p75.usual).toBe(26);
    expect(p75.change).toBeCloseTo(4 / 26);
    expect(p75.name).toBe('75th Precinct');
  });

  it('sums precincts into boroughs', () => {
    const rows = buildAreaRows(day, 'borough', ['felony', 'misdemeanor', 'violation']);
    const brooklyn = rows.find((r) => r.key === 'BROOKLYN')!;
    expect(brooklyn.predicted).toBe(51);
    expect(brooklyn.usual).toBe(48);
    expect(rows).toHaveLength(2);
  });

  it('works when the webserver only sends borough rows', () => {
    const boroughOnly: DayForecast = { ...day, areas: day.areas.map((a) => ({ ...a, precinct: null })) };
    expect(hasPrecinctData(boroughOnly)).toBe(false);
    expect(buildAreaRows(boroughOnly, 'precinct', ['felony'])).toHaveLength(0);
    expect(buildAreaRows(boroughOnly, 'borough', ['felony'])).toHaveLength(2);
  });

  it('computes citywide totals and handles a zero usual level', () => {
    expect(cityTotals(day, ['violation'])).toEqual({ predicted: 9, usual: 9, change: 0 });
    const zero: DayForecast = { ...day, areas: [{ ...day.areas[0], usual: { felony: 0, misdemeanor: 0, violation: 0 } }] };
    expect(cityTotals(zero, ['felony']).change).toBeNull();
  });
});

describe('colors', () => {
  it('picks a nice symmetric extent', () => {
    expect(niceChangeExtent(0.03)).toBe(0.1);
    expect(niceChangeExtent(0.17)).toBe(0.2);
    expect(niceChangeExtent(0.9)).toBe(0.5);
  });

  it('uses grey for usual, red above, blue below and a no-data colour', () => {
    const rows = buildAreaRows(day, 'precinct', ['felony', 'misdemeanor', 'violation']);
    const scale = changeScale(0.2);
    expect(scale.color(rows.find((r) => r.key === '14'))).toBe('#383838');
    expect(scale.color(undefined)).toBe(NO_DATA_COLOR);
    expect(scale.ticks).toEqual(['−20%', 'Usual', '+20%']);
    expect(countScale(40).ticks).toEqual(['0', '20', '40']);
  });
});

describe('format and dates', () => {
  it('formats changes and units', () => {
    expect(fmt.percentChange(0.123)).toBe('+12%');
    expect(fmt.percentChange(-0.04)).toBe('−4%');
    expect(fmt.percentChange(0.001)).toBe('±0%');
    expect(fmt.temperature(0, 'us')).toBe('32°F');
    expect(fmt.temperatureRange(2, 8, 'metric')).toBe('2°–8°C');
    expect(fmt.precipitation(25.4, 'us')).toBe('1.0 in');
    expect(fmt.describeChange(-0.2)).toBe('20% below usual');
  });

  it('knows New York dates and day labels', () => {
    expect(newYorkDate(new Date('2026-12-02T04:59:00Z'))).toBe('2026-12-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(dayLabel('2026-12-02', '2026-12-02')).toBe('Today');
    expect(dayLabel('2026-12-03', '2026-12-02')).toBe('Tomorrow');
    expect(dayLabel('2026-12-04', '2026-12-02')).toBe('Fri');
  });

  it('names precincts and their boroughs', () => {
    expect(precinctName(1)).toBe('1st Precinct');
    expect(precinctName(112)).toBe('112th Precinct');
    expect(precinctName(123)).toBe('123rd Precinct');
    expect(precinctName(14)).toBe('Midtown South Precinct');
    expect(boroughForPrecinct(121)).toBe('STATEN ISLAND');
    expect(boroughForPrecinct(116)).toBe('QUEENS');
  });
});

describe('insights', () => {
  it('produces a handful of sentences from the demo data', () => {
    const forecast = buildMockForecast(new Date('2026-12-02T17:30:00Z'));
    const insights = buildInsights(forecast, 1, 'precinct', ['felony', 'misdemeanor', 'violation'], '2026-12-02');
    expect(insights.length).toBeGreaterThanOrEqual(3);
    expect(insights.length).toBeLessThanOrEqual(5);
    for (const insight of insights) expect(insight.text).toMatch(/\.$/);
  });
});
