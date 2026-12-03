import type { LiveWeather } from '../api/types';
import { clockTime, minutesSince, timeAgo } from '../lib/dates';
import * as fmt from '../lib/format';
import { weatherFromCode, type WeatherSummary } from '../lib/weather';
import { ChangeBadge, Panel, WeatherIcon } from './common';

function liveSummary(live: LiveWeather): WeatherSummary {
  if (live.weatherCode !== undefined) return weatherFromCode(live.weatherCode);
  if (live.precipitation > 0) return { kind: 'rain', label: 'Rain' };
  return { kind: 'partly', label: 'Dry' };
}

/**
 * The newest live observation (from the Kafka weather stream) and whether it
 * pushes today's prediction up or down compared with the forecast alone.
 */
export function LiveWeatherPanel({ live, units }: { live: LiveWeather | null | undefined; units: fmt.Units }) {
  if (!live) {
    return (
      <Panel title="Weather right now">
        <p className="muted">
          No live weather has arrived yet. Today's prediction is based on the daily weather forecast only.
        </p>
      </Panel>
    );
  }

  const summary = liveSummary(live);
  const ageMinutes = minutesSince(live.observedAt);
  const impact = live.impact;

  return (
    <Panel
      title="Weather right now"
      meta={`${live.location ? `${live.location}, ` : ''}observed ${clockTime(live.observedAt)}`}
    >
      {ageMinutes > 60 && <p className="note-warning">This observation is {timeAgo(live.observedAt)}.</p>}

      <div className="live-now">
        <WeatherIcon kind={summary.kind} night={live.isDay === false} size={34} />
        <div className="live-main">
          <span className="live-temp">{fmt.temperature(live.temperature, units)}</span>
          <span className="live-label">{summary.label}</span>
        </div>
        <dl className="live-facts">
          {live.apparentTemperature !== undefined && (
            <div>
              <dt>Feels like</dt>
              <dd>{fmt.temperature(live.apparentTemperature, units)}</dd>
            </div>
          )}
          {live.relativeHumidity !== undefined && (
            <div>
              <dt>Humidity</dt>
              <dd>{Math.round(live.relativeHumidity)}%</dd>
            </div>
          )}
          <div>
            <dt>Wind</dt>
            <dd>{fmt.windSpeed(live.windSpeed, units)}</dd>
          </div>
          {live.windGusts !== undefined && (
            <div>
              <dt>Gusts</dt>
              <dd>{fmt.windSpeed(live.windGusts, units)}</dd>
            </div>
          )}
          <div>
            <dt>Precipitation</dt>
            <dd>{live.precipitation > 0 ? fmt.precipitation(live.precipitation, units) : 'None'}</dd>
          </div>
          {live.visibility !== undefined && (
            <div>
              <dt>Visibility</dt>
              <dd>{fmt.distance(live.visibility, units)}</dd>
            </div>
          )}
        </dl>
      </div>

      <div className="impact">
        <h3>Effect on today's forecast</h3>
        {impact ? (
          <>
            <p className="impact-main">
              <ChangeBadge change={impact.percent / 100} text={fmt.signedPercent(impact.percent)} />
              <span>
                {Math.abs(impact.percent) < 0.5
                  ? 'The live weather matches the forecast, so today’s prediction is unchanged.'
                  : `The live weather means ${impact.percent > 0 ? 'more' : 'less'} crime than the forecast alone predicted.`}
              </span>
            </p>
            {impact.drivers && impact.drivers.length > 0 && (
              <ul className="impact-drivers">
                {impact.drivers.map((d) => (
                  <li key={d.label}>
                    <span>{d.label}</span>
                    <span className="num">{fmt.signedPercent(d.percent)}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <p className="muted">The webserver doesn't send the live weather's effect yet.</p>
        )}
      </div>
    </Panel>
  );
}
