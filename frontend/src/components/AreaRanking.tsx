import { useState } from 'react';
import type { AreaRow, ViewLevel } from '../lib/aggregate';
import * as fmt from '../lib/format';
import { boroughName } from '../lib/geo';
import { Panel, Segmented } from './common';

type SortBy = 'excess' | 'count';
const TOP_N = 6;

/**
 * Ranked list of areas: where crime is furthest above usual, or where the
 * most crime is expected. It doubles as the table version of the map: every
 * area can be listed and clicked (also with the keyboard).
 */
export function AreaRanking({
  rows,
  view,
  selectedKey,
  onSelect,
  dayText,
}: {
  rows: AreaRow[];
  view: ViewLevel;
  selectedKey: string | null;
  onSelect: (key: string | null) => void;
  /** "Today (Wednesday)", "Friday" */
  dayText: string;
}) {
  const [sortBy, setSortBy] = useState<SortBy>('excess');
  const [showAll, setShowAll] = useState(false);

  const sorted = [...rows].sort((a, b) =>
    sortBy === 'count' ? b.predicted - a.predicted : b.predicted - b.usual - (a.predicted - a.usual),
  );
  const visible = showAll ? sorted : sorted.slice(0, TOP_N);
  const max = Math.max(1, ...visible.map((r) => Math.max(r.predicted, r.usual)));
  const percentOf = (n: number) => `${(n / max) * 100}%`;
  const noun = view === 'precinct' ? 'precincts' : 'boroughs';

  return (
    <Panel
      title="Where to add patrols"
      meta={`${dayText}. ${sortBy === 'excess' ? 'Biggest increase over usual first' : 'Most expected crimes first'}.`}
      actions={
        <Segmented
          size="sm"
          label="Sort areas by"
          value={sortBy}
          onChange={setSortBy}
          options={[
            { value: 'excess', label: 'Above usual' },
            { value: 'count', label: 'Most crimes' },
          ]}
        />
      }
    >
      <div className="ranking-key" aria-hidden="true">
        <span>
          <i className="bar-key" /> Expected
        </span>
        <span>
          <i className="tick-key" /> Usual
        </span>
      </div>
      <ol className="ranking">
        {visible.map((row, i) => (
          <li key={row.key}>
            <button
              type="button"
              className="rank-row"
              aria-pressed={row.key === selectedKey}
              onClick={() => onSelect(row.key === selectedKey ? null : row.key)}
              aria-label={`${row.name}: ${fmt.count(row.predicted)} expected, ${fmt.describeChange(row.change)}. Show on map.`}
            >
              <span className="rank-n">{i + 1}</span>
              <span className="rank-name">
                {row.name}
                {row.precinct !== null && <small>{boroughName(row.borough)}</small>}
              </span>
              <span className="rank-bar" aria-hidden="true">
                <span className="rank-fill" style={{ width: percentOf(row.predicted) }} />
                <span className="rank-tick" style={{ left: percentOf(row.usual) }} />
              </span>
              <span className="rank-value">{fmt.count(row.predicted)}</span>
              <span className="rank-change">{fmt.percentChange(row.change)}</span>
            </button>
          </li>
        ))}
      </ol>
      {rows.length > TOP_N && (
        <button type="button" className="button button-quiet" onClick={() => setShowAll((s) => !s)}>
          {showAll ? `Show top ${TOP_N}` : `Show all ${rows.length} ${noun}`}
        </button>
      )}
    </Panel>
  );
}
