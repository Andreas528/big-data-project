import { addDays, dayOfYear, newYorkDate, newYorkHour, weekdayIndex } from '../lib/dates';
import { boroughForPrecinct } from '../lib/geo';
import {
  OFFENSE_LEVELS,
  type Borough,
  type ByLevel,
  type CorrelationsResponse,
  type DailyWeather,
  type ForecastResponse,
  type LiveWeather,
} from './types';

/*
 * DEMO DATA, generated in the browser so the frontend works before the
 * webserver exists. The numbers are made up (but look plausible): warm, dry
 * days push crime up, rain and snow push it down. Nothing here is real NYPD data.
 *
 * The output has exactly the same shape the real webserver must send, so the
 * rest of the app can't tell the difference. Values are stable for a given
 * date and change slightly every 5 minutes, so you can watch the refresh work.
 */

/** The 77 precincts in public/geo/precincts.geojson (2019 boundaries). */
const PRECINCTS = [
  1, 5, 6, 7, 9, 10, 13, 14, 17, 18, 19, 20, 22, 23, 24, 25, 26, 28, 30, 32, 33, 34, 40, 41, 42, 43, 44, 45, 46,
  47, 48, 49, 50, 52, 60, 61, 62, 63, 66, 67, 68, 69, 70, 71, 72, 73, 75, 76, 77, 78, 79, 81, 83, 84, 88, 90, 94,
  100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 120, 121, 122, 123,
];

/** Rough activity levels so the demo map isn't flat. Invented, not statistics. */
const ACTIVITY: Record<number, number> = {
  14: 2.3, 75: 2.0, 40: 1.8, 44: 1.8, 73: 1.7, 46: 1.6, 47: 1.6, 52: 1.5, 120: 1.5, 43: 1.5, 18: 1.5, 13: 1.4,
  67: 1.4, 113: 1.4, 25: 1.4, 42: 1.4, 115: 1.3, 114: 1.3, 103: 1.3, 32: 1.3, 48: 1.3, 79: 1.3, 109: 1.2,
  105: 1.2, 1: 1.2, 23: 1.2, 28: 1.2, 77: 1.2, 81: 1.2, 22: 0.12, 123: 0.45, 111: 0.55, 112: 0.7, 100: 0.6,
  94: 0.7, 17: 0.8, 66: 0.8, 68: 0.75, 62: 0.8, 50: 0.8, 26: 0.8, 122: 0.8, 107: 0.85, 108: 0.85, 121: 0.85,
};

/** How strongly each borough reacts to the weather in the demo model. */
const WEATHER_SENSITIVITY: Record<Borough, number> = {
  MANHATTAN: 0.75,
  BRONX: 1.2,
  BROOKLYN: 1.1,
  QUEENS: 1.0,
  'STATEN ISLAND': 0.85,
};

/** And each offense level. */
const LEVEL_SENSITIVITY: ByLevel = { felony: 0.7, misdemeanor: 1.1, violation: 1.3 };

/** Usual crime by weekday, Sunday first. */
const WEEKDAY_FACTOR = [0.93, 0.98, 1.0, 1.0, 1.01, 1.06, 1.03];

const FIVE_MINUTES = 5 * 60 * 1000;
const FIFTEEN_MINUTES = 15 * 60 * 1000;

const round = (x: number, digits = 0) => Math.round(x * 10 ** digits) / 10 ** digits;
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A tiny seeded random generator (mulberry32): same seed, same numbers. */
function random(seed: string): () => number {
  let a = 2166136261;
  for (let i = 0; i < seed.length; i++) a = Math.imul(a ^ seed.charCodeAt(i), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function weatherCodeFor(precipitation: number, snowfall: number, r: number): number {
  if (snowfall > 0) return precipitation > 8 ? 75 : 71;
  if (precipitation >= 10) return 65;
  if (precipitation >= 3) return 63;
  if (precipitation >= 1) return 61;
  if (precipitation > 0) return 51;
  return [0, 1, 2, 3][Math.floor(r * 4)];
}

/** Demo weather for one day plus how much it moves crime (1.08 = +8%). */
function demoDay(date: string): { weather: DailyWeather; effect: number } {
  const rnd = random(`weather:${date}`);
  // New York's normal daily mean temperature: about 0 °C in late January, 25 °C in late July.
  const normal = 12.9 - 12.4 * Math.cos((2 * Math.PI * (dayOfYear(date) - 20)) / 365.25);
  const mean = normal + (rnd() - 0.5) * 10;
  const spread = 4 + rnd() * 5;
  const wet = rnd() < 0.45;
  const precipitationSum = wet ? round(0.4 + rnd() ** 1.7 * 18, 1) : 0;
  const tempMax = round(mean + spread / 2, 1);
  const snowfallSum = wet && tempMax < 2 ? round(precipitationSum * 0.7, 1) : 0;
  const weather: DailyWeather = {
    tempMin: round(mean - spread / 2, 1),
    tempMax,
    precipitationSum,
    precipitationHours: wet ? Math.round(1 + rnd() * 11) : 0,
    snowfallSum,
    windSpeedMax: Math.round(10 + rnd() * 30),
    weatherCode: weatherCodeFor(precipitationSum, snowfallSum, rnd()),
  };
  const effect =
    1 + 0.02 * (mean - normal) - 0.009 * precipitationSum - 0.025 * snowfallSum + (rnd() - 0.5) * 0.04;
  return { weather, effect };
}

function usualFor(precinct: number, date: string): ByLevel {
  const rnd = random(`usual:${precinct}`);
  const total = (7 + rnd() * 16) * (ACTIVITY[precinct] ?? 1) * WEEKDAY_FACTOR[weekdayIndex(date)];
  const felony = 0.31 * (0.8 + rnd() * 0.4);
  const violation = 0.16 * (0.7 + rnd() * 0.6);
  return {
    felony: round(total * felony, 2),
    misdemeanor: round(total * (1 - felony - violation), 2),
    violation: round(total * violation, 2),
  };
}

function predictedFor(usual: ByLevel, precinct: number, date: string, effect: number, liveFactor: number): ByLevel {
  const rnd = random(`predicted:${date}:${precinct}`);
  const areaEffect = 1 + (effect - 1) * WEATHER_SENSITIVITY[boroughForPrecinct(precinct)];
  const result = { felony: 0, misdemeanor: 0, violation: 0 };
  for (const level of OFFENSE_LEVELS) {
    const noise = 1 + (rnd() - 0.5) * 0.12;
    const value = usual[level] * (1 + (areaEffect - 1) * LEVEL_SENSITIVITY[level]) * noise * liveFactor;
    result[level] = round(Math.max(0, value), 2);
  }
  return result;
}

/** Live weather that drifts every 5 minutes, plus its effect on today's prediction. */
function demoLiveWeather(now: Date, today: DailyWeather): { live: LiveWeather; factor: number } {
  const rnd = random(`live:${Math.floor(now.getTime() / FIVE_MINUTES)}`);
  const hour = newYorkHour(now);
  // Coldest around 03:00, warmest around 15:00.
  const daily = Math.sin(((hour - 9) / 24) * 2 * Math.PI);
  const expected = (today.tempMin + today.tempMax) / 2 + (daily * (today.tempMax - today.tempMin)) / 2;
  const temperature = round(expected + (rnd() - 0.4) * 3, 1);
  const raining = today.precipitationSum > 0 && rnd() < 0.6;
  const precipitation = raining ? round(0.1 + rnd() * 1.2, 1) : 0;
  const windSpeed = Math.round((today.windSpeedMax ?? 20) * (0.4 + rnd() * 0.4));
  const isDay = hour >= 7 && hour < 17;

  const temperatureEffect = round(1.6 * (temperature - expected), 1);
  const rainEffect = round(-1.8 * precipitation, 1);
  const percent = round(temperatureEffect + rainEffect, 1);
  const drivers = [{ label: 'Temperature', percent: temperatureEffect }];
  if (precipitation > 0) drivers.push({ label: 'Precipitation', percent: rainEffect });

  const dryCode = today.weatherCode !== undefined && today.weatherCode <= 3 ? today.weatherCode : 3;
  return {
    live: {
      observedAt: new Date(Math.floor(now.getTime() / FIFTEEN_MINUTES) * FIFTEEN_MINUTES).toISOString(),
      location: 'Brooklyn (40.65, -73.95)',
      temperature,
      apparentTemperature: round(temperature - windSpeed / 12 - (raining ? 1 : 0), 1),
      relativeHumidity: Math.round(raining ? 82 + rnd() * 12 : 50 + rnd() * 25),
      precipitation,
      windSpeed,
      windGusts: Math.round(windSpeed * 1.6),
      visibility: raining ? Math.round(4000 + rnd() * 8000) : 24000,
      isDay,
      weatherCode: raining ? (temperature < 1 ? 71 : 61) : dryCode,
      impact: { percent, drivers },
    },
    factor: 1 + percent / 100,
  };
}

/** Builds a demo /api/forecast response (synchronously; used by tests). */
export function buildMockForecast(now: Date = new Date()): ForecastResponse {
  const today = newYorkDate(now);
  const days = [0, 1, 2].map((offset) => {
    const date = addDays(today, offset);
    return { date, ...demoDay(date) };
  });
  const { live, factor } = demoLiveWeather(now, days[0].weather);

  return {
    generatedAt: new Date(Math.floor(now.getTime() / FIVE_MINUTES) * FIVE_MINUTES).toISOString(),
    modelVersion: 'demo model (generated in the browser)',
    liveWeather: live,
    days: days.map(({ date, weather, effect }, index) => ({
      date,
      weather,
      areas: PRECINCTS.map((precinct) => {
        const usual = usualFor(precinct, date);
        // Only today's prediction is adjusted by the live weather.
        const predicted = predictedFor(usual, precinct, date, effect, index === 0 ? factor : 1);
        return { precinct, borough: boroughForPrecinct(precinct), predicted, usual };
      }),
    })),
  };
}

/** Builds a demo /api/correlations response. */
export function buildMockCorrelations(): CorrelationsResponse {
  return {
    generatedAt: '2026-11-30T03:00:00Z',
    period: { from: '2016-01-01', to: '2025-12-31' },
    sampleSize: 3653,
    correlations: [
      { parameter: 'temperature_2m', label: 'Temperature', coefficient: 0.46, byLevel: { felony: 0.37, misdemeanor: 0.49, violation: 0.43 } },
      { parameter: 'is_day', label: 'Daylight', coefficient: 0.29, byLevel: { felony: 0.21, misdemeanor: 0.31, violation: 0.33 } },
      { parameter: 'freezing_level_height', label: 'Freezing level', coefficient: 0.24, byLevel: { felony: 0.18, misdemeanor: 0.26, violation: 0.25 } },
      { parameter: 'visibility', label: 'Visibility', coefficient: 0.12, byLevel: { felony: 0.08, misdemeanor: 0.13, violation: 0.15 } },
      { parameter: 'relative_humidity_2m', label: 'Humidity', coefficient: -0.06, byLevel: { felony: -0.03, misdemeanor: -0.07, violation: -0.08 } },
      { parameter: 'wind_gusts_10m', label: 'Wind gusts', coefficient: -0.09, byLevel: { felony: -0.05, misdemeanor: -0.1, violation: -0.12 } },
      { parameter: 'wind_speed_10m', label: 'Wind speed', coefficient: -0.11, byLevel: { felony: -0.06, misdemeanor: -0.12, violation: -0.14 } },
      { parameter: 'rain', label: 'Rain', coefficient: -0.17, byLevel: { felony: -0.09, misdemeanor: -0.19, violation: -0.24 } },
      { parameter: 'precipitation', label: 'Precipitation', coefficient: -0.19, byLevel: { felony: -0.1, misdemeanor: -0.21, violation: -0.26 } },
      { parameter: 'snowfall', label: 'Snowfall', coefficient: -0.27, byLevel: { felony: -0.16, misdemeanor: -0.3, violation: -0.33 } },
    ],
    insights: [
      'Warmer days bring more crime in every borough. The effect is strongest for misdemeanors and violations.',
      'Rain and snow keep numbers down, mostly by reducing violations.',
    ],
  };
}

/** What the app calls in mock mode. The short delay mimics a network request. */
export async function mockForecast(): Promise<ForecastResponse> {
  await delay(300);
  return buildMockForecast();
}

export async function mockCorrelations(): Promise<CorrelationsResponse> {
  await delay(300);
  return buildMockCorrelations();
}
