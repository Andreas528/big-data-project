import type { DailyWeather, HourWeather } from '../api/types';

export type WeatherKind = 'clear' | 'partly' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'storm';

export interface WeatherSummary {
  kind: WeatherKind;
  label: string;
}

/** WMO weather codes, as used by Open-Meteo's "weather_code". */
export function weatherFromCode(code: number): WeatherSummary {
  if (code === 0) return { kind: 'clear', label: 'Clear' };
  if (code === 1) return { kind: 'clear', label: 'Mostly clear' };
  if (code === 2) return { kind: 'partly', label: 'Partly cloudy' };
  if (code === 3) return { kind: 'cloudy', label: 'Overcast' };
  if (code === 45 || code === 48) return { kind: 'fog', label: 'Fog' };
  if (code >= 51 && code <= 55) return { kind: 'drizzle', label: 'Drizzle' };
  if (code === 56 || code === 57) return { kind: 'drizzle', label: 'Freezing drizzle' };
  if (code === 61) return { kind: 'rain', label: 'Light rain' };
  if (code === 63) return { kind: 'rain', label: 'Rain' };
  if (code === 65) return { kind: 'rain', label: 'Heavy rain' };
  if (code === 66 || code === 67) return { kind: 'rain', label: 'Freezing rain' };
  if (code === 71) return { kind: 'snow', label: 'Light snow' };
  if (code === 73) return { kind: 'snow', label: 'Snow' };
  if (code === 75) return { kind: 'snow', label: 'Heavy snow' };
  if (code === 77) return { kind: 'snow', label: 'Snow grains' };
  if (code >= 80 && code <= 82) return { kind: 'rain', label: 'Rain showers' };
  if (code === 85 || code === 86) return { kind: 'snow', label: 'Snow showers' };
  if (code === 95) return { kind: 'storm', label: 'Thunderstorm' };
  if (code === 96 || code === 99) return { kind: 'storm', label: 'Thunderstorm with hail' };
  return { kind: 'cloudy', label: 'Unknown' };
}

/** Uses the weather code if the webserver sends one, otherwise guesses from rain and snow. */
export function describeDay(weather: DailyWeather): WeatherSummary {
  if (weather.weatherCode !== undefined) return weatherFromCode(weather.weatherCode);
  if ((weather.snowfallSum ?? 0) > 0.2) return { kind: 'snow', label: 'Snow' };
  if (weather.precipitationSum >= 10) return { kind: 'rain', label: 'Heavy rain' };
  if (weather.precipitationSum >= 2) return { kind: 'rain', label: 'Rain' };
  if (weather.precipitationSum > 0.2) return { kind: 'drizzle', label: 'Light rain' };
  return { kind: 'partly', label: 'Dry' };
}

/** One hour's weather type, guessed from rain, snow and visibility (Spark sends no weather code). */
export function describeHour(weather: HourWeather): WeatherSummary {
  if (weather.snowfall > 0.05) return { kind: 'snow', label: weather.snowfall >= 1 ? 'Snow' : 'Light snow' };
  if (weather.precipitation >= 4) return { kind: 'rain', label: 'Heavy rain' };
  if (weather.precipitation >= 1) return { kind: 'rain', label: 'Rain' };
  if (weather.precipitation >= 0.1) return { kind: 'drizzle', label: 'Light rain' };
  if (weather.visibility < 1000) return { kind: 'fog', label: 'Fog' };
  return { kind: 'partly', label: 'Dry' };
}

/** Roughly dark in New York: before 07:00 or from 17:00 (good enough for picking an icon). */
export function isNightHour(hour: number): boolean {
  return hour < 7 || hour >= 17;
}
