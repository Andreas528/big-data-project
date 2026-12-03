import type { CorrelationsResponse } from '../api/types';
import type { PolledData } from '../hooks/usePolling';
import { shortDate } from '../lib/dates';
import * as fmt from '../lib/format';
import { Panel } from './common';

/**
 * F3: how each weather parameter relates to the number of crimes, as a
 * diverging bar list. Red bars: more crime when the value is higher.
 * Blue bars: less crime. Every value is also printed as a number.
 */
export function CorrelationsPanel({ state }: { state: PolledData<CorrelationsResponse> }) {
  const { data, error, loading } = state;

  if (!data) {
    return (
      <Panel title="How weather relates to crime">
        <p className="muted">
          {error ? `Correlations are unavailable. ${error.message}` : loading ? 'Loading correlations…' : 'No data.'}
        </p>
        {error && error.details.length > 0 && (
          <ul className="error-details">
            {error.details.map((detail) => (
              <li key={detail}>{detail}</li>
            ))}
          </ul>
        )}
      </Panel>
    );
  }

  const rows = [...data.correlations].sort((a, b) => b.coefficient - a.coefficient);
  const maxAbs = Math.max(...rows.map((r) => Math.abs(r.coefficient)));
  const extent = Math.max(0.1, Math.ceil(maxAbs * 10) / 10); // bars reach the edge at ±extent
  const year = (d: string) => d.slice(0, 4);
  const period =
    year(data.period.from) === year(data.period.to)
      ? `${shortDate(data.period.from)}–${shortDate(data.period.to)} ${year(data.period.to)}`
      : `${year(data.period.from)}–${year(data.period.to)}`;

  return (
    <Panel
      title="How weather relates to crime"
      meta={`Correlation between daily weather and daily crimes, ${period}${data.sampleSize ? ` (${fmt.count(data.sampleSize)} days)` : ''}.`}
    >
      <div className="corr-scale" aria-hidden="true">
        <span>Less crime</span>
        <span>More crime</span>
      </div>
      <ul className="corr-list">
        {rows.map((row) => {
          const width = `${(Math.abs(row.coefficient) / extent) * 50}%`;
          const positive = row.coefficient >= 0;
          return (
            <li key={row.parameter} className="corr-row" tabIndex={0}>
              <span className="corr-label">{row.label}</span>
              <span className="corr-track" aria-hidden="true">
                <span className="corr-zero" />
                <span
                  className={`corr-bar ${positive ? 'corr-bar-pos' : 'corr-bar-neg'}`}
                  style={positive ? { left: '50%', width } : { right: '50%', width }}
                />
              </span>
              <span className="corr-value">{fmt.coefficient(row.coefficient)}</span>
              {row.byLevel && (
                <span className="corr-detail">
                  Felonies {fmt.coefficient(row.byLevel.felony)}, misdemeanors {fmt.coefficient(row.byLevel.misdemeanor)},
                  violations {fmt.coefficient(row.byLevel.violation)}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="note">
        Values run from −1 to +1. Above zero means more crime on days when the value is higher, for example warmer
        days. A correlation does not prove the weather causes the change. Hover or tab to a row for each offense
        level.
      </p>
      {data.insights && data.insights.length > 0 && (
        <ul className="corr-insights">
          {data.insights.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
