import { Minus, TrendingDown, TrendingUp } from 'lucide-react';
import type { Insight } from '../lib/insights';
import { Panel } from './common';

const ICONS = { up: TrendingUp, down: TrendingDown, neutral: Minus };

export function InsightsPanel({ insights }: { insights: Insight[] }) {
  return (
    <Panel title="What stands out" meta="Generated from the forecast for the selected day and filters.">
      {insights.length === 0 ? (
        <p className="muted">Insights appear when the forecast has loaded.</p>
      ) : (
        <ul className="insights">
          {insights.map((insight) => {
            const Icon = ICONS[insight.tone];
            return (
              <li key={insight.text} className={`insight insight-${insight.tone}`}>
                <Icon size={16} strokeWidth={2.25} aria-hidden="true" />
                <span>{insight.text}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
