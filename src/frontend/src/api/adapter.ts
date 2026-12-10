import type {
  AreaForecast,
  Borough,
  ByLevel,
  DailyWeather,
  DayForecast,
  Forecast,
  ForecastResponse,
  HourForecast,
  HourWeather,
  OffenseLevel,
} from './types';

/*
 * Turns the webserver's response (Spark's nested crime_prediction record)
 * into what the dashboard shows:
 *  - hours: one entry per hour with a row per precinct (map and time slider)
 *  - days:  one entry per day, the sum of its hours (day tiles, chart, ranking, insights)
 */

type RawDay = ForecastResponse['days'][number];
type RawHour = RawDay['hours'][number];
type RawWeather = RawHour['boroughs'][number]['weather'];

const zero = (): ByLevel => ({ felony: 0, misdemeanor: 0, violation: 0 });

/** "FELONY", "Misdemeanour", "violation" ... -> the app's key. Unknown names are skipped. */
export function levelKey(name: string): OffenseLevel | null {
  const n = name.trim().toLowerCase();
  if (n.startsWith('fel')) return 'felony';
  if (n.startsWith('mis')) return 'misdemeanor';
  if (n.startsWith('vio')) return 'violation';
  return null;
}

function toWeather(w: RawWeather): HourWeather {
  return {
    temperature: w.temperature,
    humidity: w.humidity,
    precipitation: Math.max(0, w.precipitation),
    rain: Math.max(0, w.rain),
    snowfall: Math.max(0, w.snowfall),
    windSpeed: Math.max(0, w.wind_speed),
    windGusts: Math.max(0, w.wind_gusts),
    visibility: Math.max(0, w.visibility),
  };
}

function averageWeather(list: HourWeather[]): HourWeather | null {
  if (list.length === 0) return null;
  const avg = (pick: (w: HourWeather) => number) => list.reduce((sum, w) => sum + pick(w), 0) / list.length;
  return {
    temperature: avg((w) => w.temperature),
    humidity: avg((w) => w.humidity),
    precipitation: avg((w) => w.precipitation),
    rain: avg((w) => w.rain),
    snowfall: avg((w) => w.snowfall),
    windSpeed: avg((w) => w.windSpeed),
    windGusts: avg((w) => w.windGusts),
    visibility: avg((w) => w.visibility),
  };
}

function toHour(raw: RawHour, date: string): HourForecast {
  const weatherByBorough: Partial<Record<Borough, HourWeather>> = {};
  // One entry per precinct, even if Spark lists a precinct twice.
  const areas = new Map<string, AreaForecast>();

  for (const b of raw.boroughs) {
    if (b.borough === 'UNKNOWN') continue; // can't be shown on the map
    weatherByBorough[b.borough] = toWeather(b.weather);
    for (const p of b.precincts) {
      const precinct = p.precinct > 0 ? p.precinct : null;
      const key = precinct === null ? `?${b.borough}` : String(precinct);
      let area = areas.get(key);
      if (!area) {
        area = { precinct, borough: b.borough, predicted: zero(), usual: zero() };
        areas.set(key, area);
      }
      for (const o of p.offense_levels) {
        const level = levelKey(o.offense_level);
        if (!level) continue;
        area.predicted[level] += Math.max(0, o.predicted);
        area.usual[level] += Math.max(0, o.usual);
      }
    }
  }

  return {
    timestamp: raw.timestamp,
    date,
    weather: averageWeather(Object.values(weatherByBorough)),
    weatherByBorough,
    areas: [...areas.values()],
  };
}

/** Adds up the hours of one day per precinct. */
function sumAreas(hours: HourForecast[]): AreaForecast[] {
  const sums = new Map<string, AreaForecast>();
  for (const hour of hours) {
    for (const a of hour.areas) {
      const key = a.precinct === null ? `?${a.borough}` : String(a.precinct);
      let sum = sums.get(key);
      if (!sum) {
        sum = { precinct: a.precinct, borough: a.borough, predicted: zero(), usual: zero() };
        sums.set(key, sum);
      }
      for (const level of ['felony', 'misdemeanor', 'violation'] as const) {
        sum.predicted[level] += a.predicted[level];
        sum.usual[level] += a.usual[level];
      }
    }
  }
  return [...sums.values()];
}

/** The day's weather from its hours: lowest and highest temperature, total rain and snow. */
export function dailyWeather(hours: HourForecast[]): DailyWeather {
  const list = hours.flatMap((h) => (h.weather ? [h.weather] : []));
  if (list.length === 0) return { tempMin: 0, tempMax: 0, precipitationSum: 0 };
  const temps = list.map((w) => w.temperature);
  return {
    tempMin: Math.min(...temps),
    tempMax: Math.max(...temps),
    precipitationSum: list.reduce((sum, w) => sum + w.precipitation, 0),
    precipitationHours: list.filter((w) => w.precipitation >= 0.1).length,
    snowfallSum: list.reduce((sum, w) => sum + w.snowfall, 0),
    windSpeedMax: Math.max(...list.map((w) => w.windSpeed)),
  };
}

export function toForecast(response: ForecastResponse): Forecast {
  const days: DayForecast[] = [];
  const hours: HourForecast[] = [];

  const sortedDays = [...response.days].sort((a, b) => a.date.localeCompare(b.date));
  for (const rawDay of sortedDays) {
    const dayHours = [...rawDay.hours]
      .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
      .map((h) => toHour(h, rawDay.date));
    hours.push(...dayHours);
    days.push({ date: rawDay.date, weather: dailyWeather(dayHours), areas: sumAreas(dayHours) });
  }

  return { generatedAt: response.generated_at, days, hours };
}
