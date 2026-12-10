import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { toForecast } from './adapter';
import { buildMockForecast } from './mock';
import { forecastResponseSchema } from './types';

/*
 * Contract tests: the demo data and the documented example must both match
 * the schema the app checks live responses against (Spark's crime_prediction
 * layout). If someone changes the contract in types.ts, these tests fail until
 * the docs are updated too.
 */

const readExample = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../docs/examples/${name}`, import.meta.url), 'utf8'));

const mock = () => JSON.parse(JSON.stringify(buildMockForecast(new Date('2026-12-02T17:30:00Z'))));

describe('API contract', () => {
  it('mock forecast matches the schema', () => {
    const result = forecastResponseSchema.safeParse(mock());
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
  });

  it('docs/examples/forecast.json matches the schema', () => {
    const result = forecastResponseSchema.safeParse(readExample('forecast.json'));
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
  });

  it('mock data has 3 days x 24 hours x 5 boroughs, starting at midnight in New York', () => {
    const raw = buildMockForecast(new Date('2026-12-02T03:30:00Z')); // still Dec 1 in New York
    expect(raw.days.map((d) => d.date)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
    expect(raw.days.every((d) => d.hours.length === 24)).toBe(true);
    expect(raw.days[0].hours[0].timestamp).toBe('2026-12-01T05:00:00.000Z');
    expect(raw.days[0].hours[0].boroughs.map((b) => b.borough)).toContain('STATEN_ISLAND');
    expect(raw.days[0].hours[0].boroughs).toHaveLength(5);
  });

  it('accepts the Avro borough names, any letter case, and UNKNOWN', () => {
    const raw = mock();
    raw.days[0].hours[0].boroughs[0].borough = 'manhattan';
    raw.days[0].hours[0].boroughs[1].borough = 'STATEN_ISLAND';
    raw.days[0].hours[0].boroughs[2].borough = 'UNKNOWN';
    const parsed = forecastResponseSchema.parse(raw);
    expect(parsed.days[0].hours[0].boroughs.slice(0, 3).map((b) => b.borough)).toEqual([
      'MANHATTAN',
      'STATEN ISLAND',
      'UNKNOWN',
    ]);
  });

  it('accepts Avro numbers for timestamps (microseconds) and dates (days since 1970)', () => {
    const raw = mock();
    raw.generated_at = Date.UTC(2026, 11, 10, 15) * 1000;
    raw.days[0].date = Date.UTC(2026, 11, 10) / 86_400_000;
    raw.days[0].hours[0].timestamp = Date.UTC(2026, 11, 10, 5) * 1000;
    const parsed = forecastResponseSchema.parse(raw);
    expect(parsed.generated_at).toBe('2026-12-10T15:00:00.000Z');
    expect(parsed.days[0].date).toBe('2026-12-10');
    expect(parsed.days[0].hours[0].timestamp).toBe('2026-12-10T05:00:00.000Z');
  });

  it('reads timestamps without a time zone as UTC, like Avro', () => {
    const raw = mock();
    raw.days[0].hours[0].timestamp = '2026-12-10T05:00:00';
    raw.days[0].hours[1].timestamp = '2026-12-10T06:00:00+00:00';
    const parsed = forecastResponseSchema.parse(raw);
    expect(parsed.days[0].hours[0].timestamp).toBe('2026-12-10T05:00:00.000Z');
    expect(parsed.days[0].hours[1].timestamp).toBe('2026-12-10T06:00:00.000Z');
  });

  it('points at the exact field when the webserver sends the wrong type', () => {
    const raw = mock();
    raw.days[1].hours[3].boroughs[0].precincts[2].offense_levels[0].predicted = '12';
    const result = forecastResponseSchema.safeParse(raw);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(['days', 1, 'hours', 3, 'boroughs', 0, 'precincts', 2, 'offense_levels', 0, 'predicted']);
  });
});

describe('adapter', () => {
  const weather = {
    latitude: 40.7,
    longitude: -73.9,
    timezone: 'America/New_York',
    humidity: 70,
    wind_gusts: 30,
    rain: 0,
    snowfall: 0,
    wind_speed: 15,
    visibility: 20000,
  };
  const levels = (felony: number, misdemeanor: number) => [
    { offense_level: 'FELONY', usual: felony, predicted: felony * 2 },
    { offense_level: 'Misdemeanour', usual: misdemeanor, predicted: misdemeanor },
    { offense_level: 'SOMETHING ELSE', usual: 100, predicted: 100 },
  ];
  const raw = {
    generated_at: '2026-12-10T15:02:00Z',
    days: [
      {
        date: '2026-12-10',
        hours: [
          // listed out of order on purpose
          {
            timestamp: '2026-12-10T06:00:00Z',
            boroughs: [
              { borough: 'BROOKLYN', weather: { ...weather, temperature: 4, precipitation: 1.5 }, precincts: [{ precinct: 75, offense_levels: levels(1, 2) }] },
              { borough: 'MANHATTAN', weather: { ...weather, temperature: 6, precipitation: 0.5 }, precincts: [{ precinct: 14, offense_levels: levels(3, 4) }] },
            ],
          },
          {
            timestamp: '2026-12-10T05:00:00Z',
            boroughs: [
              { borough: 'BROOKLYN', weather: { ...weather, temperature: 2, precipitation: 0 }, precincts: [{ precinct: 75, offense_levels: levels(0.5, 1) }] },
              { borough: 'UNKNOWN', weather: { ...weather, temperature: 99, precipitation: 99 }, precincts: [{ precinct: 0, offense_levels: levels(9, 9) }] },
            ],
          },
        ],
      },
    ],
  };
  const forecast = toForecast(forecastResponseSchema.parse(raw));

  it('sorts the hours and skips UNKNOWN boroughs', () => {
    expect(forecast.hours.map((h) => h.timestamp)).toEqual(['2026-12-10T05:00:00.000Z', '2026-12-10T06:00:00.000Z']);
    expect(forecast.hours[0].areas).toHaveLength(1);
    expect(forecast.hours[0].weather?.temperature).toBe(2);
  });

  it('maps offense level names and averages the boroughs’ weather', () => {
    const p14 = forecast.hours[1].areas.find((a) => a.precinct === 14)!;
    expect(p14.predicted).toEqual({ felony: 6, misdemeanor: 4, violation: 0 });
    expect(p14.usual).toEqual({ felony: 3, misdemeanor: 4, violation: 0 });
    expect(forecast.hours[1].weather?.temperature).toBe(5);
    expect(forecast.hours[1].weatherByBorough.MANHATTAN?.precipitation).toBe(0.5);
  });

  it('adds up the hours of a day per precinct, and sums up the weather', () => {
    const p75 = forecast.days[0].areas.find((a) => a.precinct === 75)!;
    expect(p75.predicted).toEqual({ felony: 3, misdemeanor: 3, violation: 0 });
    expect(p75.usual).toEqual({ felony: 1.5, misdemeanor: 3, violation: 0 });
    expect(forecast.days[0].weather.tempMin).toBe(2);
    expect(forecast.days[0].weather.tempMax).toBe(5);
    expect(forecast.days[0].weather.precipitationSum).toBe(1);
  });
});
