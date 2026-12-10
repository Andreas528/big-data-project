import { addDays, dayOfYear, newYorkDate, newYorkTimeToUtc, weekdayIndex } from '../lib/dates';
import { boroughForPrecinct } from '../lib/geo';
import { BOROUGHS, forecastResponseSchema, type Borough, type ForecastResponse, type ForecastResponseJson } from './types';

/*
 * DEMO DATA, generated in the browser so the frontend works without the
 * webserver. The numbers are made up (but look plausible): warm, dry hours
 * push crime up, rain and snow push it down, and crime follows a daily rhythm
 * (quiet early morning, busy afternoon and evening). Nothing here is real
 * NYPD data.
 *
 * The output has exactly the layout Spark's crime_prediction record has
 * (3 days x 24 hours x 5 boroughs x precincts x offense levels), so the rest of
 * the app can't tell the difference. Values are stable for a given date and
 * generated_at moves every 5 minutes, so you can watch the refresh work.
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

/** The offense levels as Spark names them, and how strongly each reacts to the weather. */
const LEVELS = [
  { name: 'FELONY', share: 0.31, sensitivity: 0.7 },
  { name: 'MISDEMEANOR', share: 0.53, sensitivity: 1.1 },
  { name: 'VIOLATION', share: 0.16, sensitivity: 1.3 },
];

/** Usual crime by weekday, Sunday first. */
const WEEKDAY_FACTOR = [0.93, 0.98, 1.0, 1.0, 1.01, 1.06, 1.03];

/** Share of a day's crimes in each hour (New York time), midnight first. */
const HOUR_SHARE = (() => {
  const raw = [4.6, 3.6, 3.0, 2.5, 2.0, 1.7, 1.8, 2.4, 3.3, 3.9, 4.1, 4.4, 4.9, 4.8, 5.1, 5.5, 5.5, 5.6, 5.5, 5.2, 4.9, 4.6, 4.4, 4.0];
  const total = raw.reduce((a, b) => a + b, 0);
  return raw.map((x) => x / total);
})();

/** Where each borough's weather comes from (latitude, longitude), and how much warmer it runs. */
const STATIONS: Record<Borough, { lat: number; lon: number; warmer: number }> = {
  MANHATTAN: { lat: 40.7831, lon: -73.9712, warmer: 0.6 },
  BRONX: { lat: 40.8448, lon: -73.8648, warmer: 0.1 },
  BROOKLYN: { lat: 40.6782, lon: -73.9442, warmer: 0.3 },
  QUEENS: { lat: 40.7282, lon: -73.7949, warmer: -0.2 },
  'STATEN ISLAND': { lat: 40.5795, lon: -74.1502, warmer: -0.5 },
};

/** Spark writes STATEN_ISLAND with an underscore (Avro enum symbols can't contain spaces). */
const AVRO_BOROUGH: Record<Borough, string> = {
  MANHATTAN: 'MANHATTAN',
  BRONX: 'BRONX',
  BROOKLYN: 'BROOKLYN',
  QUEENS: 'QUEENS',
  'STATEN ISLAND': 'STATEN_ISLAND',
};

const FIVE_MINUTES = 5 * 60 * 1000;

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

/** New York's normal temperature: about 0 °C in late January, 25 °C in late July. */
function normalTemperature(date: string): number {
  return 12.9 - 12.4 * Math.cos((2 * Math.PI * (dayOfYear(date) - 20)) / 365.25);
}

/** Coldest around 05:00, warmest around 15:00 (-1 to 1). */
function dailyCurve(hour: number): number {
  return Math.sin(((hour - 9) / 24) * 2 * Math.PI);
}

interface DemoDay {
  mean: number;
  spread: number;
  rainStart: number;
  rainHours: number;
  rainPerHour: number;
  wind: number;
}

function demoDay(date: string): DemoDay {
  const rnd = random(`weather:${date}`);
  const wet = rnd() < 0.45;
  const rainHours = wet ? 2 + Math.floor(rnd() * 9) : 0;
  return {
    mean: normalTemperature(date) + (rnd() - 0.5) * 10,
    spread: 4 + rnd() * 5,
    rainStart: Math.floor(rnd() * 20),
    rainHours,
    rainPerHour: wet ? 0.2 + rnd() ** 1.5 * 2.5 : 0,
    wind: 8 + rnd() * 20,
  };
}

interface DemoWeather {
  temperature: number;
  precipitation: number;
  snowfall: number;
  json: ForecastResponseJson['days'][number]['hours'][number]['boroughs'][number]['weather'];
}

function demoWeather(date: string, hour: number, borough: Borough, day: DemoDay): DemoWeather {
  const rnd = random(`weather:${date}:${hour}:${borough}`);
  const station = STATIONS[borough];
  const temperature = day.mean + (dailyCurve(hour) * day.spread) / 2 + station.warmer + (rnd() - 0.5) * 0.8;
  const raining = hour >= day.rainStart && hour < day.rainStart + day.rainHours;
  const precipitation = raining ? day.rainPerHour * (0.6 + rnd() * 0.8) : 0;
  const snowing = raining && temperature < 1;
  const snowfall = snowing ? precipitation * 0.7 : 0; // cm
  const windSpeed = day.wind * (0.75 + rnd() * 0.5) * (hour >= 11 && hour <= 18 ? 1.2 : 1);
  return {
    temperature,
    precipitation,
    snowfall,
    json: {
      latitude: station.lat,
      longitude: station.lon,
      timezone: 'America/New_York',
      temperature: round(temperature, 1),
      humidity: Math.round(raining ? 86 + rnd() * 11 : 52 + rnd() * 20 + (hour < 7 ? 10 : 0)),
      precipitation: round(precipitation, 1),
      wind_gusts: round(windSpeed * (1.5 + rnd() * 0.4), 1),
      rain: round(snowing ? 0 : precipitation, 1),
      snowfall: round(snowfall, 2),
      wind_speed: round(windSpeed, 1),
      visibility: raining ? Math.round(3000 + rnd() * 9000) : Math.round(20000 + rnd() * 4140),
    },
  };
}

/** The usual number of crimes in one precinct on one day, all offense levels. */
function usualPerDay(precinct: number, date: string): number {
  const rnd = random(`usual:${precinct}`);
  return (7 + rnd() * 16) * (ACTIVITY[precinct] ?? 1) * WEEKDAY_FACTOR[weekdayIndex(date)];
}

/** Builds a demo /api/forecast response, in the layout the webserver sends (used by tests too). */
export function buildMockForecast(now: Date = new Date()): ForecastResponseJson {
  const today = newYorkDate(now);
  const byBorough = BOROUGHS.map((borough) => ({
    borough,
    precincts: PRECINCTS.filter((p) => boroughForPrecinct(p) === borough),
  }));

  return {
    generated_at: new Date(Math.floor(now.getTime() / FIVE_MINUTES) * FIVE_MINUTES).toISOString(),
    days: [0, 1, 2].map((offset) => {
      const date = addDays(today, offset);
      const day = demoDay(date);
      const normal = normalTemperature(date);
      return {
        date,
        hours: Array.from({ length: 24 }, (_, hour) => ({
          timestamp: newYorkTimeToUtc(date, hour).toISOString(),
          boroughs: byBorough.map(({ borough, precincts }) => {
            const w = demoWeather(date, hour, borough, day);
            // How this hour's weather moves crime: warmer than normal = more, rain and snow = less.
            const expectedTemp = normal + (dailyCurve(hour) * 6.5) / 2;
            const effect = 1 + 0.02 * (w.temperature - expectedTemp) - 0.06 * w.precipitation - 0.12 * w.snowfall;
            const areaEffect = 1 + (effect - 1) * WEATHER_SENSITIVITY[borough];
            return {
              borough: AVRO_BOROUGH[borough],
              weather: w.json,
              precincts: precincts.map((precinct) => {
                const usualTotal = usualPerDay(precinct, date) * HOUR_SHARE[hour];
                const rnd = random(`predicted:${date}:${hour}:${precinct}`);
                return {
                  precinct,
                  offense_levels: LEVELS.map((level) => {
                    const usual = usualTotal * level.share;
                    const noise = 1 + (rnd() - 0.5) * 0.12;
                    const predicted = usual * (1 + (areaEffect - 1) * level.sensitivity) * noise;
                    return { offense_level: level.name, usual: round(usual, 4), predicted: round(Math.max(0, predicted), 4) };
                  }),
                };
              }),
            };
          }),
        })),
      };
    }),
  };
}

/** What the app calls in mock mode: the demo data, checked like a real response. */
export async function mockForecast(): Promise<ForecastResponse> {
  await delay(300); // mimics a network request
  return forecastResponseSchema.parse(buildMockForecast());
}
