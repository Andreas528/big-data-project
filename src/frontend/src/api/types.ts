import { z } from 'zod';

/**
 * THE API CONTRACT between the webserver and this frontend.
 *
 * Every response from the webserver is checked against these schemas. If a
 * field is missing or has the wrong type, the app shows exactly which one
 * (e.g. "days[0].areas[3].predicted.felony: expected number, received string").
 *
 * Human-readable version: docs/API.md
 * Complete example responses: docs/examples/forecast.json and correlations.json
 *
 * Units: temperatures in °C, precipitation in mm, snowfall in cm, wind in km/h
 * (Open-Meteo's defaults). The app converts to °F / inches / mph for display.
 */

export const OFFENSE_LEVELS = ['felony', 'misdemeanor', 'violation'] as const;
export type OffenseLevel = (typeof OFFENSE_LEVELS)[number];

export const BOROUGHS = ['MANHATTAN', 'BRONX', 'BROOKLYN', 'QUEENS', 'STATEN ISLAND'] as const;
export type Borough = (typeof BOROUGHS)[number];

const timestamp = z
  .string()
  .refine((s) => !Number.isNaN(Date.parse(s)), 'must be an ISO 8601 timestamp, e.g. "2026-12-02T16:25:00Z"');

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a date written as "YYYY-MM-DD"');

const count = z.number().nonnegative();
const correlation = z.number().min(-1).max(1);

/** Accepts "Brooklyn", "BROOKLYN", "The Bronx", ... and stores it as "BROOKLYN" / "BRONX". */
const borough = z
  .string()
  .transform((s) => s.trim().toUpperCase().replace(/^THE\s+/, ''))
  .pipe(z.enum(BOROUGHS, { error: `must be one of ${BOROUGHS.join(', ')} (any letter case)` }));

/** Numbers per offense level. */
const byLevel = z.object({ felony: count, misdemeanor: count, violation: count });

/** One day of the weather forecast (Open-Meteo "daily" values). */
const dailyWeather = z.object({
  tempMin: z.number(), // °C
  tempMax: z.number(), // °C
  precipitationSum: z.number().nonnegative(), // mm
  precipitationHours: z.number().nonnegative().optional(), // hours
  snowfallSum: z.number().nonnegative().optional(), // cm
  windSpeedMax: z.number().nonnegative().optional(), // km/h
  weatherCode: z.number().int().optional(), // WMO code, Open-Meteo "weather_code"
});

/** The prediction for one area on one day. */
const areaForecast = z.object({
  /** NYPD precinct number (ADDR_PCT_CD), or null if the model only predicts per borough. */
  precinct: z.number().int().positive().nullable(),
  borough,
  /** Expected number of crimes that day. */
  predicted: byLevel,
  /** Historical average for this area on a comparable day (same weekday and season). */
  usual: byLevel,
});

const dayForecast = z.object({
  date: isoDate, // New York local date
  weather: dailyWeather,
  areas: z.array(areaForecast).min(1, 'must contain at least one area'),
});

/** The latest live weather observation and how it changes today's prediction. */
const liveWeather = z.object({
  observedAt: timestamp,
  location: z.string().optional(),
  temperature: z.number(), // °C
  apparentTemperature: z.number().optional(), // °C
  relativeHumidity: z.number().min(0).max(100).optional(), // %
  precipitation: z.number().nonnegative(), // mm in the last interval
  windSpeed: z.number().nonnegative(), // km/h
  windGusts: z.number().nonnegative().optional(), // km/h
  visibility: z.number().nonnegative().optional(), // metres
  isDay: z.boolean().optional(),
  weatherCode: z.number().int().optional(),
  /**
   * How much the live weather changes today's prediction compared with the
   * forecast-only prediction, in percent. +3.1 means 3.1% more crime.
   * Send null if you don't compute it.
   */
  impact: z
    .object({
      percent: z.number(),
      drivers: z.array(z.object({ label: z.string(), percent: z.number() })).optional(),
    })
    .nullish(),
});

/** GET /api/forecast */
export const forecastResponseSchema = z.object({
  generatedAt: timestamp,
  modelVersion: z.string().optional(),
  liveWeather: liveWeather.nullish(),
  days: z.array(dayForecast).min(1, 'must contain at least one day').max(7),
});

/** GET /api/correlations */
export const correlationsResponseSchema = z.object({
  generatedAt: timestamp,
  period: z.object({ from: isoDate, to: isoDate }),
  sampleSize: z.number().int().nonnegative().optional(),
  correlations: z
    .array(
      z.object({
        parameter: z.string(),
        label: z.string(),
        coefficient: correlation,
        byLevel: z.object({ felony: correlation, misdemeanor: correlation, violation: correlation }).optional(),
      }),
    )
    .min(1, 'must contain at least one weather parameter'),
  insights: z.array(z.string()).optional(),
});

export type ForecastResponse = z.infer<typeof forecastResponseSchema>;
export type DayForecast = ForecastResponse['days'][number];
export type AreaForecast = DayForecast['areas'][number];
export type DailyWeather = DayForecast['weather'];
export type LiveWeather = NonNullable<ForecastResponse['liveWeather']>;
export type ByLevel = AreaForecast['predicted'];
export type CorrelationsResponse = z.infer<typeof correlationsResponseSchema>;
export type Correlation = CorrelationsResponse['correlations'][number];
