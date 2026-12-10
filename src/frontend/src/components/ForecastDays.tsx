import { Droplets, Snowflake, Wind } from 'lucide-react';
import type { DayForecast } from '../api/types';
import type { Totals } from '../lib/aggregate';
import { dayLabel, shortDate } from '../lib/dates';
import * as fmt from '../lib/format';
import { describeDay } from '../lib/weather';
import { ChangeBadge, Panel, WeatherIcon } from './common';

/** One tile per forecast day. Clicking a tile switches the whole dashboard to that day. */
export function ForecastDays({
  days,
  cityByDay,
  activeDay,
  onSelectDay,
  today,
  units,
  levelsText,
}: {
  days: DayForecast[];
  cityByDay: Totals[];
  activeDay: number;
  onSelectDay: (index: number) => void;
  today: string;
  units: fmt.Units;
  levelsText: string;
}) {
  return (
    <Panel
      title={days.length === 3 ? 'Next three days' : `Next ${days.length} days`}
      meta={`Weather forecast and citywide crimes compared with usual. ${levelsText}.`}
    >
      <div className="day-tiles" role="group" aria-label="Choose a day">
        {days.map((day, i) => {
          const summary = describeDay(day.weather);
          const snow = day.weather.snowfallSum ?? 0;
          return (
            <button
              key={day.date}
              type="button"
              className="day-tile"
              aria-pressed={i === activeDay}
              onClick={() => onSelectDay(i)}
            >
              <span className="day-name">{dayLabel(day.date, today)}</span>
              <span className="day-date">{shortDate(day.date)}</span>
              <span className="day-weather">
                <WeatherIcon kind={summary.kind} size={22} />
                <span>{summary.label}</span>
              </span>
              <span className="day-temp">{fmt.temperatureRange(day.weather.tempMin, day.weather.tempMax, units)}</span>
              <span className="day-precip">
                {snow > 0.05 ? (
                  <>
                    <Snowflake size={13} aria-hidden="true" /> {fmt.snowfall(snow, units)}
                  </>
                ) : day.weather.precipitationSum > 0.05 ? (
                  <>
                    <Droplets size={13} aria-hidden="true" /> {fmt.precipitation(day.weather.precipitationSum, units)}
                  </>
                ) : (
                  <>
                    <Wind size={13} aria-hidden="true" /> {fmt.windSpeed(day.weather.windSpeedMax ?? 0, units)} max
                  </>
                )}
              </span>
              <span className="day-crime">
                <span className="day-crime-label">Crime</span>
                <ChangeBadge change={cityByDay[i]?.change ?? null} />
              </span>
            </button>
          );
        })}
      </div>
    </Panel>
  );
}
