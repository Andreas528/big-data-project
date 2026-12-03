import type { ViewLevel } from '../lib/aggregate';
import { NO_DATA_COLOR, type ColorScale } from '../lib/colors';

export function MapLegend({
  scale,
  view,
  levelsLabel,
  dayLabel,
}: {
  scale: ColorScale;
  view: ViewLevel;
  levelsLabel: string;
  dayLabel: string;
}) {
  const title =
    scale.mode === 'change'
      ? 'Expected crimes compared with usual'
      : `Expected crimes per ${view === 'precinct' ? 'precinct' : 'borough'}`;

  return (
    <div className="legend" role="figure" aria-label={`Map legend: ${title}`}>
      <div className="legend-title">{title}</div>
      <div className="legend-scope">
        {dayLabel}, {levelsLabel.toLowerCase()}
      </div>
      <div className="legend-bar" style={{ background: scale.gradient }} />
      <div className="legend-ticks">
        {scale.ticks.map((tick) => (
          <span key={tick}>{tick}</span>
        ))}
      </div>
      <div className="legend-foot">
        <span className="legend-swatch" style={{ background: NO_DATA_COLOR }} /> No prediction for this area
      </div>
    </div>
  );
}
