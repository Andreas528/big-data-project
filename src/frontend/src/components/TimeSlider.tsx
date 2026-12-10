import { LocateFixed, Pause, Play } from 'lucide-react';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { HourForecast } from '../api/types';
import { PLAY_STEP_MS } from '../config';
import type { Totals } from '../lib/aggregate';
import { changeColor, niceChangeExtent } from '../lib/colors';
import { dayLabel, hourLabel, hourRange, longDayLabel, newYorkHour, shortDate } from '../lib/dates';
import * as fmt from '../lib/format';
import { ChangeBadge } from './common';

interface Mark {
  i: number;
  kind: 'day' | 'hour';
  label: string;
}

/** Positions along the slider, so the bars and labels line up with the slider's handle. */
function at(index: number, last: number): CSSProperties {
  return { '--at': last > 0 ? index / last : 0 } as CSSProperties;
}

/**
 * The "weather radar" slider under the map: one step per forecast hour.
 * Drag it, use the arrow keys or press play, and the map shows that hour.
 * The bars above it are the citywide expected crimes per hour, coloured by the
 * change from usual (red above, blue below), so busy hours stand out before
 * you get there.
 */
export function TimeSlider({
  hours,
  index,
  nowIndex,
  onChange,
  onNow,
  cityByHour,
  today,
  levelsText,
}: {
  hours: HourForecast[];
  index: number;
  /** The hour that contains the current time (or the nearest one). */
  nowIndex: number;
  onChange: (index: number) => void;
  /** Jump back to the current hour and follow it from now on. */
  onNow: () => void;
  cityByHour: Totals[];
  today: string;
  levelsText: string;
}) {
  const [playing, setPlaying] = useState(false);
  const last = hours.length - 1;

  // Playing: move one hour forward every PLAY_STEP_MS, starting over after the last hour.
  useEffect(() => {
    if (!playing || last < 1) return;
    const timer = setTimeout(() => onChange(index >= last ? 0 : index + 1), PLAY_STEP_MS);
    return () => clearTimeout(timer);
  }, [playing, index, last, onChange]);

  const maxPredicted = Math.max(1, ...cityByHour.map((t) => t.predicted));
  const extent = niceChangeExtent(Math.max(0, ...cityByHour.map((t) => Math.abs(t.change ?? 0))));

  // Where each day starts, and the 06:00 / 12:00 / 18:00 marks.
  const marks = useMemo(
    () =>
      hours.flatMap((h, i): Mark[] => {
        const startsDay = i === 0 || h.date !== hours[i - 1].date;
        const hour = newYorkHour(new Date(h.timestamp));
        if (startsDay) return [{ i, kind: 'day', label: `${dayLabel(h.date, today)}, ${shortDate(h.date)}` }];
        if (hour % 6 === 0) return [{ i, kind: 'hour', label: hourLabel(h.timestamp) }];
        return [];
      }),
    [hours, today],
  );

  if (hours.length === 0) return null;
  const hour = hours[index];
  const totals = cityByHour[index];
  const valueText = `${longDayLabel(hour.date, today)}, ${hourRange(hour.timestamp)}`;

  return (
    <div className="time-slider" aria-label="Choose the hour the map shows" role="group">
      <div className="slider-head">
        <button
          type="button"
          className="icon-button slider-play"
          onClick={() => setPlaying((p) => !p)}
          aria-label={playing ? 'Pause' : 'Play through the hours'}
          title={playing ? 'Pause' : 'Play through the hours'}
          disabled={last < 1}
        >
          {playing ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
        </button>
        <button
          type="button"
          className="button button-quiet slider-now"
          onClick={() => {
            setPlaying(false);
            onNow();
          }}
          disabled={index === nowIndex}
          title="Jump to the current hour"
        >
          <LocateFixed size={14} aria-hidden="true" /> Now
        </button>

        <div className="slider-time" aria-live={playing ? 'off' : 'polite'}>
          <strong>
            {longDayLabel(hour.date, today)}, {hourRange(hour.timestamp)}
          </strong>
          <span>
            {shortDate(hour.date)}, New York time{index === nowIndex ? ' · now' : ''}
          </span>
        </div>

        {totals && (
          <div className="slider-total">
            <span>
              <b>{fmt.count(totals.predicted)}</b> crimes expected citywide this hour
            </span>
            <ChangeBadge change={totals.change} suffix="vs. usual" />
          </div>
        )}
      </div>

      <div className="slider-body">
        {/* Decorative: the same information is in the readout above and the slider's own label. */}
        <div className="slider-days" aria-hidden="true">
          {marks
            .filter((m) => m.kind === 'day')
            .map((m) => (
              <span key={`day${m.i}`} className="slider-day" style={at(m.i, last)}>
                {m.label}
              </span>
            ))}
        </div>
        {marks
          .filter((m) => m.kind === 'day' && m.i > 0)
          .map((m) => (
            <span key={`sep${m.i}`} className="slider-day-line" style={at(m.i - 0.5, last)} aria-hidden="true" />
          ))}
        <div className="slider-bars" aria-hidden="true">
          {cityByHour.map((t, i) => (
            <span
              key={hours[i].timestamp}
              className={`slider-bar${i === index ? ' is-active' : ''}`}
              style={{
                ...at(i, last),
                height: `${Math.max(6, (t.predicted / maxPredicted) * 100)}%`,
                background: changeColor(t.change, extent),
              }}
              title={`${dayLabel(hours[i].date, today)} ${hourLabel(hours[i].timestamp)}: ${fmt.count(t.predicted)} expected, ${fmt.describeChange(t.change)}`}
              onClick={() => {
                setPlaying(false);
                onChange(i);
              }}
            />
          ))}
        </div>

        <input
          type="range"
          className="slider-input"
          min={0}
          max={last}
          step={1}
          value={index}
          onChange={(e) => {
            setPlaying(false);
            onChange(Number(e.target.value));
          }}
          aria-label="Forecast hour"
          aria-valuetext={valueText}
          style={{ '--fill': `${last > 0 ? (index / last) * 100 : 0}%` } as CSSProperties}
        />

        <div className="slider-marks" aria-hidden="true">
          {marks
            .filter((m) => m.kind === 'hour')
            .map((m) => (
              <span key={`hour${m.i}`} className="slider-mark" style={at(m.i, last)}>
                {m.label}
              </span>
            ))}
        </div>
      </div>

      <p className="slider-note">
        Bars: citywide expected crimes per hour ({levelsText.toLowerCase()}), coloured red above usual and blue below.
      </p>
    </div>
  );
}
