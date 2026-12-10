import { z } from 'zod';

/**
 * THE API CONTRACT between the webserver and this frontend.
 *
 * GET /api/forecast returns the newest `crime_prediction` record that Spark
 * puts on Kafka, as JSON, with the same nesting and field names as the Avro
 * schema (docs/API.md has the schema and an example):
 *
 *   generated_at
 *   days[]                    3 days
 *     date
 *     hours[]                 24 hours per day
 *       timestamp
 *       boroughs[]            5 boroughs per hour
 *         borough
 *         weather             that hour's weather in that borough
 *         precincts[]
 *           precinct
 *           offense_levels[]  { offense_level, usual, predicted }
 *
 * Every response is checked against the schema below. If a field is missing
 * or has the wrong type, the app shows exactly which one, e.g.
 * "days[0].hours[3].boroughs[1].precincts[2].offense_levels[0].predicted:
 * expected number, received string".
 *
 * Units: °C, mm, cm (snowfall), km/h and metres (visibility), Open-Meteo's defaults.
 * The app converts to °F / inches / mph for display.
 */

export const OFFENSE_LEVELS = ['felony', 'misdemeanor', 'violation'] as const;
export type OffenseLevel = (typeof OFFENSE_LEVELS)[number];

export const BOROUGHS = ['MANHATTAN', 'BRONX', 'BROOKLYN', 'QUEENS', 'STATEN ISLAND'] as const;
export type Borough = (typeof BOROUGHS)[number];

/** Avro timestamp-micros. JSON from Python gives an ISO string; raw Avro gives a number. */
const timestamp = z
  .union([
    z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'must be an ISO 8601 timestamp, e.g. "2026-12-10T15:00:00Z"'),
    z.number(),
  ])
  .transform((value) => new Date(typeof value === 'number' ? epochToMs(value) : asUtc(value)).toISOString());

/** Avro timestamps are UTC. A string without "Z" or an offset would otherwise be read as the viewer's local time. */
function asUtc(text: string): string {
  return /T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(text.trim()) ? `${text.trim()}Z` : text;
}

/** Avro date. JSON from Python gives "YYYY-MM-DD"; raw Avro gives days since 1970-01-01. */
const date = z
  .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a date written as "YYYY-MM-DD"'), z.number().int()])
  .transform((value) => (typeof value === 'number' ? new Date(value * 86_400_000).toISOString().slice(0, 10) : value));

/** Microseconds (Avro), milliseconds or seconds since 1970 -> milliseconds. */
function epochToMs(n: number): number {
  if (Math.abs(n) > 1e14) return n / 1000;
  if (Math.abs(n) > 1e11) return n;
  return n * 1000;
}

/** "STATEN_ISLAND", "Staten Island", "the bronx", ... -> "STATEN ISLAND", "BRONX". UNKNOWN is allowed and skipped. */
const borough = z
  .string()
  .transform((s) => s.trim().toUpperCase().replace(/_/g, ' ').replace(/^THE\s+/, ''))
  .pipe(
    z.enum([...BOROUGHS, 'UNKNOWN'] as const, {
      error: 'must be MANHATTAN, BROOKLYN, STATEN_ISLAND, QUEENS, BRONX or UNKNOWN',
    }),
  );

const weather = z.object({
  latitude: z.number(),
  longitude: z.number(),
  timezone: z.string(),
  temperature: z.number(), // °C
  humidity: z.number(), // %
  precipitation: z.number(), // mm in this hour
  wind_gusts: z.number(), // km/h
  rain: z.number(), // mm in this hour
  snowfall: z.number(), // cm in this hour
  wind_speed: z.number(), // km/h
  visibility: z.number(), // metres
});

const offensePrediction = z.object({
  /** "FELONY", "MISDEMEANOR", "VIOLATION" (any letter case). */
  offense_level: z.string(),
  /** Historical average for this precinct, hour and offense level. */
  usual: z.number(),
  /** What the model expects. */
  predicted: z.number(),
});

const precinctPrediction = z.object({
  precinct: z.number().int(),
  offense_levels: z.array(offensePrediction),
});

const boroughPrediction = z.object({
  borough,
  weather,
  precincts: z.array(precinctPrediction),
});

const hour = z.object({
  timestamp,
  boroughs: z.array(boroughPrediction),
});

const day = z.object({
  date,
  hours: z.array(hour).min(1, 'must contain at least one hour'),
});

/** GET /api/forecast: the `crime_prediction` record. */
export const forecastResponseSchema = z.object({
  generated_at: timestamp,
  days: z.array(day).min(1, 'must contain at least one day').max(7),
});

/** The response after checking: timestamps as ISO strings, boroughs as BOROUGHS (or UNKNOWN). */
export type ForecastResponse = z.infer<typeof forecastResponseSchema>;
/** The response as the webserver sends it (before checking). */
export type ForecastResponseJson = z.input<typeof forecastResponseSchema>;

/*
 * What the rest of the app works with. src/api/adapter.ts builds this from the
 * response: one entry per hour (for the map and the time slider) and one per
 * day (the sum of its hours, for the panels).
 */

/** Numbers per offense level. */
export interface ByLevel {
  felony: number;
  misdemeanor: number;
  violation: number;
}

/** The prediction for one precinct in one hour or on one day. */
export interface AreaForecast {
  /** NYPD precinct number, or null if Spark didn't give a usable one. */
  precinct: number | null;
  borough: Borough;
  predicted: ByLevel;
  usual: ByLevel;
}

/** One hour's weather (metric units). */
export interface HourWeather {
  temperature: number;
  humidity: number;
  precipitation: number;
  rain: number;
  snowfall: number;
  windSpeed: number;
  windGusts: number;
  visibility: number;
}

export interface HourForecast {
  /** Start of the hour, ISO 8601 in UTC. */
  timestamp: string;
  /** The forecast day this hour belongs to (New York date, "YYYY-MM-DD"). */
  date: string;
  /** Citywide average of the boroughs' weather, or null if Spark sent no boroughs. */
  weather: HourWeather | null;
  weatherByBorough: Partial<Record<Borough, HourWeather>>;
  areas: AreaForecast[];
}

/** One day's weather, summed up from its hours. */
export interface DailyWeather {
  tempMin: number; // °C
  tempMax: number; // °C
  precipitationSum: number; // mm
  precipitationHours?: number;
  snowfallSum?: number; // cm
  windSpeedMax?: number; // km/h
  weatherCode?: number; // WMO code, if a future version sends one
}

export interface DayForecast {
  date: string;
  weather: DailyWeather;
  /** Sum of the day's hours per precinct. */
  areas: AreaForecast[];
}

export interface Forecast {
  generatedAt: string;
  /** Sorted by date. */
  days: DayForecast[];
  /** All hours of all days, sorted by time. */
  hours: HourForecast[];
}
