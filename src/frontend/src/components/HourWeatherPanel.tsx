import { BOROUGHS, type Borough, type HourForecast } from '../api/types';
import { dayPhrase, hourRange, newYorkHour } from '../lib/dates';
import * as fmt from '../lib/format';
import { boroughName } from '../lib/geo';
import { describeHour, isNightHour } from '../lib/weather';
import { Panel, WeatherIcon } from './common';

/**
 * The weather in the hour the time slider is on, from the same forecast the
 * predictions are based on: the citywide average (or the clicked area's
 * borough) and a line per borough.
 */
export function HourWeatherPanel({
  hour,
  focusBorough,
  today,
  units,
}: {
  hour: HourForecast | undefined;
  /** The borough of the clicked area, if any. */
  focusBorough: Borough | null;
  today: string;
  units: fmt.Units;
}) {
  if (!hour || !hour.weather) {
    return (
      <Panel title="Weather this hour">
        <p className="muted">No weather was sent for this hour.</p>
      </Panel>
    );
  }

  const focus = focusBorough ? hour.weatherByBorough[focusBorough] : undefined;
  const w = focus ?? hour.weather;
  const place = focus && focusBorough ? boroughName(focusBorough) : 'Citywide average';
  const summary = describeHour(w);
  const night = isNightHour(newYorkHour(new Date(hour.timestamp)));

  return (
    <Panel title="Weather this hour" meta={`${place}, ${hourRange(hour.timestamp)} ${dayPhrase(hour.date, today)}`}>
      <div className="live-now">
        <WeatherIcon kind={summary.kind} night={night} size={34} />
        <div className="live-main">
          <span className="live-temp">{fmt.temperature(w.temperature, units)}</span>
          <span className="live-label">{summary.label}</span>
        </div>
        <dl className="live-facts">
          <div>
            <dt>Humidity</dt>
            <dd>{Math.round(w.humidity)}%</dd>
          </div>
          <div>
            <dt>Wind</dt>
            <dd>{fmt.windSpeed(w.windSpeed, units)}</dd>
          </div>
          <div>
            <dt>Gusts</dt>
            <dd>{fmt.windSpeed(w.windGusts, units)}</dd>
          </div>
          <div>
            <dt>Precipitation</dt>
            <dd>{w.precipitation > 0.05 ? fmt.precipitation(w.precipitation, units) : 'None'}</dd>
          </div>
          {w.snowfall > 0.05 && (
            <div>
              <dt>Snowfall</dt>
              <dd>{fmt.snowfall(w.snowfall, units)}</dd>
            </div>
          )}
          <div>
            <dt>Visibility</dt>
            <dd>{fmt.distance(w.visibility, units)}</dd>
          </div>
        </dl>
      </div>

      <table className="data-table weather-table">
        <caption>By borough</caption>
        <thead>
          <tr>
            <th scope="col">Borough</th>
            <th scope="col">Temp.</th>
            <th scope="col">Precip.</th>
            <th scope="col">Wind</th>
          </tr>
        </thead>
        <tbody>
          {BOROUGHS.map((b) => {
            const bw = hour.weatherByBorough[b];
            return (
              <tr key={b} className={b === focusBorough ? 'is-active' : undefined}>
                <th scope="row">{boroughName(b)}</th>
                <td>{bw ? fmt.temperature(bw.temperature, units) : '–'}</td>
                <td>{bw ? (bw.precipitation > 0.05 ? fmt.precipitation(bw.precipitation, units) : 'None') : '–'}</td>
                <td>{bw ? fmt.windSpeed(bw.windSpeed, units) : '–'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Panel>
  );
}
