import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildMockCorrelations, buildMockForecast } from './mock';
import { correlationsResponseSchema, forecastResponseSchema } from './types';

/*
 * Contract tests: the demo data and the documented examples must both match
 * the schema the app validates live responses against. If someone changes the
 * contract in types.ts, these tests fail until the docs are updated too.
 */

const readExample = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../docs/examples/${name}`, import.meta.url), 'utf8'));

describe('API contract', () => {
  it('mock forecast matches the schema', () => {
    const result = forecastResponseSchema.safeParse(buildMockForecast(new Date('2026-12-02T17:30:00Z')));
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
  });

  it('mock correlations match the schema', () => {
    expect(correlationsResponseSchema.safeParse(buildMockCorrelations()).success).toBe(true);
  });

  it('docs/examples/forecast.json matches the schema', () => {
    const result = forecastResponseSchema.safeParse(readExample('forecast.json'));
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
  });

  it('docs/examples/correlations.json matches the schema', () => {
    const result = correlationsResponseSchema.safeParse(readExample('correlations.json'));
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
  });

  it('accepts borough names in any case and with "The"', () => {
    const forecast = buildMockForecast(new Date('2026-12-02T17:30:00Z'));
    const raw = JSON.parse(JSON.stringify(forecast));
    raw.days[0].areas[0].borough = 'Manhattan';
    raw.days[0].areas[1].borough = 'the bronx';
    const parsed = forecastResponseSchema.parse(raw);
    expect(parsed.days[0].areas[0].borough).toBe('MANHATTAN');
    expect(parsed.days[0].areas[1].borough).toBe('BRONX');
  });

  it('points at the exact field when the webserver sends the wrong type', () => {
    const raw = JSON.parse(JSON.stringify(buildMockForecast(new Date('2026-12-02T17:30:00Z'))));
    raw.days[1].areas[3].predicted.felony = '12';
    const result = forecastResponseSchema.safeParse(raw);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(['days', 1, 'areas', 3, 'predicted', 'felony']);
  });

  it('mock data covers today and the next two days in New York', () => {
    const forecast = buildMockForecast(new Date('2026-12-02T03:30:00Z')); // still Dec 1 in New York
    expect(forecast.days.map((d) => d.date)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
  });
});
