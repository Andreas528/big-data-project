import { X } from 'lucide-react';
import { useEffect } from 'react';
import { OFFENSE_LEVELS, type DayForecast } from '../api/types';
import { changeOf, type AreaRow } from '../lib/aggregate';
import { dayLabel, dayPhrase } from '../lib/dates';
import * as fmt from '../lib/format';
import { boroughName } from '../lib/geo';
import { LEVEL_LABELS } from '../lib/labels';
import { ChangeBadge } from './common';

/** The card that opens on the map when you click an area. */
export function AreaDetails({
  row,
  hourRow,
  hourText,
  series,
  days,
  activeDay,
  today,
  onSelectDay,
  onClose,
}: {
  /** The area on the selected day (all 24 hours). */
  row: AreaRow;
  /** The area in the hour the time slider is on. */
  hourRow: AreaRow | null;
  /** "14:00–15:00" */
  hourText: string;
  /** The same area on every forecast day (null if missing that day). */
  series: (AreaRow | null)[];
  days: DayForecast[];
  activeDay: number;
  today: string;
  onSelectDay: (index: number) => void;
  onClose: () => void;
}) {
  // Escape closes the card.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const date = days[activeDay]?.date ?? today;

  return (
    <aside className="details" aria-label={`Details for ${row.name}`}>
      <header className="details-head">
        <div>
          <h2>{row.name}</h2>
          <p>{row.precinct !== null ? boroughName(row.borough) : 'Borough'}</p>
        </div>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close details">
          <X size={16} />
        </button>
      </header>

      <p className="details-lead">
        <span className="details-number">{fmt.count(row.predicted)}</span> crimes expected {dayPhrase(date, today)}
      </p>
      <p className="details-sub">
        <ChangeBadge change={row.change} /> vs. usual of {fmt.count(row.usual)}
      </p>
      {hourRow && (
        <p className="details-hour">
          <span>{hourText}:</span> <b>{fmt.amount(hourRow.predicted)}</b> expected
          <ChangeBadge change={hourRow.change} />
        </p>
      )}

      <table className="data-table">
        <caption>Next days</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Expected</th>
            <th scope="col">Usual</th>
            <th scope="col">Change</th>
          </tr>
        </thead>
        <tbody>
          {days.map((d, i) => {
            const r = series[i];
            return (
              <tr key={d.date} className={i === activeDay ? 'is-active' : undefined}>
                <th scope="row">
                  <button type="button" className="link-button" onClick={() => onSelectDay(i)}>
                    {dayLabel(d.date, today)}
                  </button>
                </th>
                <td>{r ? fmt.count(r.predicted) : '–'}</td>
                <td>{r ? fmt.count(r.usual) : '–'}</td>
                <td>{r ? fmt.percentChange(r.change) : '–'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <table className="data-table">
        <caption>By offense level ({dayLabel(date, today)})</caption>
        <thead>
          <tr>
            <th scope="col">Offense</th>
            <th scope="col">Expected</th>
            <th scope="col">Usual</th>
            <th scope="col">Change</th>
          </tr>
        </thead>
        <tbody>
          {OFFENSE_LEVELS.map((level) => (
            <tr key={level}>
              <th scope="row">{LEVEL_LABELS[level]}</th>
              <td>{fmt.count(row.predictedByLevel[level])}</td>
              <td>{fmt.count(row.usualByLevel[level])}</td>
              <td>{fmt.percentChange(changeOf(row.predictedByLevel[level], row.usualByLevel[level]))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </aside>
  );
}
