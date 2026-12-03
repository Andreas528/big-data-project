import { ChartLine, Table } from 'lucide-react';
import { useState } from 'react';
import {
  CartesianGrid,
  LabelList,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type LabelProps,
  type TooltipContentProps,
} from 'recharts';
import type { DayForecast } from '../api/types';
import type { Totals } from '../lib/aggregate';
import { CHART_COLORS } from '../lib/colors';
import { dayLabel } from '../lib/dates';
import * as fmt from '../lib/format';
import { Panel } from './common';

interface TrendPoint {
  label: string;
  predicted: number;
  usual: number;
  change: number | null;
}

const PLOT_HEIGHT = 150; // roughly the drawing area inside the 196 px chart

function TrendTooltip({ active, payload }: TooltipContentProps) {
  const point = payload?.[0]?.payload as TrendPoint | undefined;
  if (!active || !point) return null;
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-title">{point.label}</div>
      <div className="chart-tooltip-row">
        <i className="line-key line-key-expected" />
        <b>{fmt.count(point.predicted)}</b> expected
      </div>
      <div className="chart-tooltip-row">
        <i className="line-key line-key-usual" />
        <b>{fmt.count(point.usual)}</b> usual
      </div>
      <div className="chart-tooltip-note">{fmt.describeChange(point.change)}</div>
    </div>
  );
}

/** Round axis ticks (e.g. 1,100 / 1,200 / 1,300) with some room above and below the data. */
function niceTicks(lo: number, hi: number): number[] {
  const span = Math.max(hi - lo, hi * 0.05, 4);
  const rough = span / 3;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rough) ?? 10 * magnitude;
  const start = Math.max(0, Math.floor((lo - span * 0.15) / step) * step);
  const end = Math.ceil((hi + span * 0.15) / step) * step;
  const ticks: number[] = [];
  for (let t = start; t <= end + step / 2; t += step) ticks.push(Math.round(t * 100) / 100);
  return ticks;
}

/** Puts the series name at the end of its line (only used when the ends don't collide). */
function endLabel(name: string, lastIndex: number) {
  return function EndLabel({ x, y, index }: LabelProps) {
    if (index !== lastIndex || x === undefined || y === undefined) return null;
    return (
      <text x={Number(x) + 10} y={Number(y)} dy={4} fill={CHART_COLORS.text} fontSize={12}>
        {name}
      </text>
    );
  };
}

/** Expected vs usual crimes over the forecast days, citywide or for the selected area. */
export function TrendPanel({
  days,
  values,
  scopeLabel,
  activeDay,
  today,
  levelsText,
}: {
  days: DayForecast[];
  values: (Totals | null)[];
  scopeLabel: string;
  activeDay: number;
  today: string;
  levelsText: string;
}) {
  const [asTable, setAsTable] = useState(false);

  const data: TrendPoint[] = days.flatMap((d, i) => {
    const v = values[i];
    return v ? [{ label: dayLabel(d.date, today), predicted: Math.round(v.predicted), usual: Math.round(v.usual), change: v.change }] : [];
  });

  const toggle = (
    <button type="button" className="button button-quiet" onClick={() => setAsTable((t) => !t)}>
      {asTable ? <ChartLine size={14} aria-hidden="true" /> : <Table size={14} aria-hidden="true" />}
      {asTable ? 'Show chart' : 'Show table'}
    </button>
  );

  if (data.length === 0) {
    return (
      <Panel title="Expected vs. usual" meta={scopeLabel}>
        <p className="muted">No data for this area.</p>
      </Panel>
    );
  }

  const all = data.flatMap((p) => [p.predicted, p.usual]);
  const ticks = niceTicks(Math.min(...all), Math.max(...all));
  const domain: [number, number] = [ticks[0], ticks[ticks.length - 1]];
  const last = data[data.length - 1];
  const endsApart = (Math.abs(last.predicted - last.usual) / (domain[1] - domain[0])) * PLOT_HEIGHT >= 14;
  const activeLabel = values[activeDay] && days[activeDay] ? dayLabel(days[activeDay].date, today) : undefined;

  return (
    <Panel title="Expected vs. usual" meta={`${scopeLabel}. ${levelsText}.`} actions={toggle}>
      {asTable ? (
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Expected</th>
              <th scope="col">Usual</th>
              <th scope="col">Change</th>
            </tr>
          </thead>
          <tbody>
            {data.map((p) => (
              <tr key={p.label}>
                <th scope="row">{p.label}</th>
                <td>{fmt.count(p.predicted)}</td>
                <td>{fmt.count(p.usual)}</td>
                <td>{fmt.percentChange(p.change)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <>
          <div className="chart-legend" aria-hidden="true">
            <span>
              <i className="line-key line-key-expected" /> Expected
            </span>
            <span>
              <i className="line-key line-key-usual" /> Usual
            </span>
          </div>
          <div className="chart" role="img" aria-label={`Line chart of expected and usual crimes, ${scopeLabel}. Use "Show table" for the numbers.`}>
            <ResponsiveContainer width="100%" height={196}>
              <LineChart data={data} margin={{ top: 10, right: endsApart ? 70 : 16, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke={CHART_COLORS.grid} />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={{ stroke: CHART_COLORS.axis }}
                  tick={{ fill: CHART_COLORS.text, fontSize: 12 }}
                  padding={{ left: 24, right: 24 }}
                />
                <YAxis
                  domain={domain}
                  ticks={ticks}
                  interval={0}
                  width={44}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: CHART_COLORS.text, fontSize: 12 }}
                  tickFormatter={(v: number) => fmt.count(v)}
                  allowDecimals={false}
                />
                {activeLabel && <ReferenceLine x={activeLabel} stroke={CHART_COLORS.axis} />}
                <Tooltip content={TrendTooltip} cursor={{ stroke: CHART_COLORS.axis, strokeWidth: 1 }} isAnimationActive={false} />
                <Line
                  dataKey="usual"
                  name="Usual"
                  stroke={CHART_COLORS.usual}
                  strokeWidth={2}
                  dot={{ r: 4, fill: CHART_COLORS.usual, stroke: CHART_COLORS.surface, strokeWidth: 2 }}
                  activeDot={{ r: 5, fill: CHART_COLORS.usual, stroke: CHART_COLORS.surface, strokeWidth: 2 }}
                  isAnimationActive={false}
                >
                  {endsApart && <LabelList dataKey="usual" content={endLabel('Usual', data.length - 1)} />}
                </Line>
                <Line
                  dataKey="predicted"
                  name="Expected"
                  stroke={CHART_COLORS.expected}
                  strokeWidth={2}
                  dot={{ r: 4, fill: CHART_COLORS.expected, stroke: CHART_COLORS.surface, strokeWidth: 2 }}
                  activeDot={{ r: 5, fill: CHART_COLORS.expected, stroke: CHART_COLORS.surface, strokeWidth: 2 }}
                  isAnimationActive={false}
                >
                  {endsApart && <LabelList dataKey="predicted" content={endLabel('Expected', data.length - 1)} />}
                </Line>
              </LineChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </Panel>
  );
}
