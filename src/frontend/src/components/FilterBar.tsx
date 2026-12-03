import { OFFENSE_LEVELS, type DayForecast, type OffenseLevel } from '../api/types';
import type { ViewLevel } from '../lib/aggregate';
import type { ColorMode } from '../lib/colors';
import { dayLabel, shortDate, weekdayName } from '../lib/dates';
import { LEVEL_LABELS } from '../lib/labels';
import { Segmented } from './common';

/** One row of controls above the map. Everything below follows these choices. */
export function FilterBar({
  days,
  today,
  activeDay,
  onDayChange,
  view,
  onViewChange,
  precinctsAvailable,
  colorMode,
  onColorModeChange,
  levels,
  onLevelsChange,
}: {
  days: DayForecast[];
  today: string;
  activeDay: number;
  onDayChange: (index: number) => void;
  view: ViewLevel;
  onViewChange: (view: ViewLevel) => void;
  precinctsAvailable: boolean;
  colorMode: ColorMode;
  onColorModeChange: (mode: ColorMode) => void;
  levels: OffenseLevel[];
  onLevelsChange: (levels: OffenseLevel[]) => void;
}) {
  const dayOptions =
    days.length > 0
      ? days.map((d, i) => ({
          value: i,
          label: dayLabel(d.date, today),
          title: `${weekdayName(d.date)}, ${shortDate(d.date)}`,
        }))
      : [{ value: 0, label: 'Today', disabled: true }];

  function toggleLevel(level: OffenseLevel, on: boolean) {
    const next = OFFENSE_LEVELS.filter((l) => (l === level ? on : levels.includes(l)));
    if (next.length > 0) onLevelsChange(next);
  }

  return (
    <div className="filter-bar" role="toolbar" aria-label="Choose what the map and panels show">
      <div className="filter">
        <span className="filter-label">Day</span>
        <Segmented label="Day" options={dayOptions} value={activeDay} onChange={onDayChange} />
      </div>

      <div className="filter">
        <span className="filter-label">Areas</span>
        <Segmented
          label="Areas"
          value={view}
          onChange={onViewChange}
          options={[
            {
              value: 'precinct',
              label: 'Precincts',
              disabled: !precinctsAvailable,
              title: precinctsAvailable ? undefined : 'The webserver only sends borough-level predictions',
            },
            { value: 'borough', label: 'Boroughs' },
          ]}
        />
      </div>

      <div className="filter">
        <span className="filter-label">Color by</span>
        <Segmented
          label="Color by"
          value={colorMode}
          onChange={onColorModeChange}
          options={[
            { value: 'change', label: 'Change from usual' },
            { value: 'count', label: 'Expected crimes' },
          ]}
        />
      </div>

      <fieldset className="filter filter-levels">
        <legend className="visually-hidden">Offenses</legend>
        <span className="filter-label" aria-hidden="true">
          Offenses
        </span>
        {OFFENSE_LEVELS.map((level) => {
          const checked = levels.includes(level);
          return (
            <label key={level} className="check">
              <input
                type="checkbox"
                checked={checked}
                disabled={checked && levels.length === 1}
                onChange={(e) => toggleLevel(level, e.target.checked)}
              />
              <span>{LEVEL_LABELS[level]}</span>
            </label>
          );
        })}
      </fieldset>
    </div>
  );
}
