import { Download, Printer, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BOROUGHS, OFFENSE_LEVELS, type CorrelationsResponse, type ForecastResponse } from '../api/types';
import { buildAreaRows, cityTotals, hasPrecinctData } from '../lib/aggregate';
import { clockTime, dayLabel, shortDate, weekdayName } from '../lib/dates';
import * as fmt from '../lib/format';
import { boroughName } from '../lib/geo';
import { boroughInsight, liveInsight, periodInsight } from '../lib/insights';
import { downloadText, forecastToCsv } from '../lib/report';
import { describeDay } from '../lib/weather';

/**
 * F4: a printable three-day report built from the forecast (all offense
 * levels, whatever the filters say). "Print or save as PDF" uses the
 * browser's print dialog; the print styles in index.css hide the dashboard.
 */
export function ReportView({
  forecast,
  correlations,
  today,
  units,
  isDemo,
  onClose,
}: {
  forecast: ForecastResponse;
  correlations: CorrelationsResponse | null;
  today: string;
  units: fmt.Units;
  isDemo: boolean;
  onClose: () => void;
}) {
  const articleRef = useRef<HTMLElement>(null);
  const [createdAt] = useState(() => new Date());
  const all = OFFENSE_LEVELS;
  const days = forecast.days;
  const first = days[0].date;
  const lastDate = days[days.length - 1].date;
  const view = hasPrecinctData(days[0]) ? 'precinct' : 'borough';

  // Move focus into the report, close with Escape, give focus back afterwards.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    articleRef.current?.focus({ preventScroll: true });
    document.body.classList.add('report-open');
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.classList.remove('report-open');
      previous?.focus();
    };
  }, [onClose]);

  const summary = [periodInsight(forecast, all, today), ...days.map((d) => boroughInsight(d, all, today)), liveInsight(forecast)]
    .filter((i) => i !== null)
    .map((i) => i.text);

  const topAreas = days
    .flatMap((d) => buildAreaRows(d, view, all).map((row) => ({ row, date: d.date })))
    .sort((a, b) => b.row.predicted - b.row.usual - (a.row.predicted - a.row.usual))
    .slice(0, 10);

  const boroughsByDay = days.map((d) => new Map(buildAreaRows(d, 'borough', all).map((r) => [r.borough, r])));

  return createPortal(
    <div className="report-overlay" role="dialog" aria-modal="true" aria-labelledby="report-title">
      <div className="report-actions">
        <button type="button" className="button button-primary" onClick={() => window.print()}>
          <Printer size={16} aria-hidden="true" /> Print or save as PDF
        </button>
        <button
          type="button"
          className="button"
          onClick={() => downloadText(`crime-forecast-${first}.csv`, forecastToCsv(forecast))}
        >
          <Download size={16} aria-hidden="true" /> Download CSV
        </button>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close report">
          <X size={18} />
        </button>
      </div>

      <article className="report" ref={articleRef} tabIndex={-1}>
        <header className="report-header">
          <p className="report-org">NYC crime forecast</p>
          <h1 id="report-title">
            Expected crime, {weekdayName(first)} {shortDate(first)} to {weekdayName(lastDate)} {shortDate(lastDate)}
          </h1>
          <dl className="report-meta">
            <div>
              <dt>Report created</dt>
              <dd>
                {createdAt.toLocaleDateString(undefined, { dateStyle: 'medium' })}, {clockTime(createdAt)}
              </dd>
            </div>
            <div>
              <dt>Predictions made</dt>
              <dd>{clockTime(forecast.generatedAt)}</dd>
            </div>
            {forecast.modelVersion && (
              <div>
                <dt>Model</dt>
                <dd>{forecast.modelVersion}</dd>
              </div>
            )}
            <div>
              <dt>Counts include</dt>
              <dd>Felonies, misdemeanors and violations</dd>
            </div>
          </dl>
          {isDemo && <p className="report-warning">Demo data generated in the browser. These are not real predictions.</p>}
        </header>

        <section>
          <h2>Summary</h2>
          <ul>
            {summary.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </section>

        <section>
          <h2>Day by day, citywide</h2>
          <table>
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">Weather</th>
                <th scope="col">Temperature</th>
                <th scope="col">Precipitation</th>
                <th scope="col" className="num">Expected</th>
                <th scope="col" className="num">Usual</th>
                <th scope="col" className="num">Change</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d) => {
                const t = cityTotals(d, all);
                return (
                  <tr key={d.date}>
                    <th scope="row">
                      {dayLabel(d.date, today)}, {shortDate(d.date)}
                    </th>
                    <td>{describeDay(d.weather).label}</td>
                    <td>{fmt.temperatureRange(d.weather.tempMin, d.weather.tempMax, units)}</td>
                    <td>{d.weather.precipitationSum > 0 ? fmt.precipitation(d.weather.precipitationSum, units) : 'None'}</td>
                    <td className="num">{fmt.count(t.predicted)}</td>
                    <td className="num">{fmt.count(t.usual)}</td>
                    <td className="num">{fmt.percentChange(t.change)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <section>
          <h2>By borough</h2>
          <table>
            <thead>
              <tr>
                <th scope="col">Borough</th>
                {days.map((d) => (
                  <th key={d.date} scope="col" className="num">
                    {dayLabel(d.date, today)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {BOROUGHS.map((b) => (
                <tr key={b}>
                  <th scope="row">{boroughName(b)}</th>
                  {boroughsByDay.map((rows, i) => {
                    const r = rows.get(b);
                    return (
                      <td key={days[i].date} className="num">
                        {r ? `${fmt.count(r.predicted)} (${fmt.percentChange(r.change)})` : '–'}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="report-note">Expected crimes, with the change from usual in brackets.</p>
        </section>

        <section>
          <h2>{view === 'precinct' ? 'Precincts' : 'Boroughs'} furthest above usual</h2>
          <table>
            <thead>
              <tr>
                <th scope="col">Area</th>
                <th scope="col">Day</th>
                <th scope="col" className="num">Expected</th>
                <th scope="col" className="num">Usual</th>
                <th scope="col" className="num">Above usual</th>
              </tr>
            </thead>
            <tbody>
              {topAreas.map(({ row, date }) => (
                <tr key={`${row.key}-${date}`}>
                  <th scope="row">
                    {row.name}
                    {row.precinct !== null && `, ${boroughName(row.borough)}`}
                  </th>
                  <td>{dayLabel(date, today)}</td>
                  <td className="num">{fmt.count(row.predicted)}</td>
                  <td className="num">{fmt.count(row.usual)}</td>
                  <td className="num">
                    {fmt.count(Math.max(0, row.predicted - row.usual))} ({fmt.percentChange(row.change)})
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {correlations && (
          <section>
            <h2>How weather relates to crime</h2>
            <table>
              <thead>
                <tr>
                  <th scope="col">Weather value</th>
                  <th scope="col" className="num">All</th>
                  <th scope="col" className="num">Felonies</th>
                  <th scope="col" className="num">Misdemeanors</th>
                  <th scope="col" className="num">Violations</th>
                </tr>
              </thead>
              <tbody>
                {[...correlations.correlations]
                  .sort((a, b) => b.coefficient - a.coefficient)
                  .map((c) => (
                    <tr key={c.parameter}>
                      <th scope="row">{c.label}</th>
                      <td className="num">{fmt.coefficient(c.coefficient)}</td>
                      <td className="num">{c.byLevel ? fmt.coefficient(c.byLevel.felony) : '–'}</td>
                      <td className="num">{c.byLevel ? fmt.coefficient(c.byLevel.misdemeanor) : '–'}</td>
                      <td className="num">{c.byLevel ? fmt.coefficient(c.byLevel.violation) : '–'}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <p className="report-note">
              Pearson correlation between each daily weather value and the daily number of crimes,{' '}
              {correlations.period.from} to {correlations.period.to}. Above zero: more crime when the value is higher.
            </p>
          </section>
        )}

        <footer className="report-footer">
          <p>
            Expected: the model's prediction for the day. Usual: the historical average for the same area on a
            comparable day (same weekday and season). Predictions are estimates for planning, not certainties.
          </p>
        </footer>
      </article>
    </div>,
    document.body,
  );
}
