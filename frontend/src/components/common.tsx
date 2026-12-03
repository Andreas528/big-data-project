import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudSnow,
  CloudSun,
  Minus,
  Moon,
  Sun,
  TrendingDown,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import * as fmt from '../lib/format';
import type { WeatherKind } from '../lib/weather';

/* Small building blocks used by several panels. */

const WEATHER_ICONS: Record<WeatherKind, LucideIcon> = {
  clear: Sun,
  partly: CloudSun,
  cloudy: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  snow: CloudSnow,
  storm: CloudLightning,
};

export function WeatherIcon({ kind, night = false, size = 20 }: { kind: WeatherKind; night?: boolean; size?: number }) {
  let Icon = WEATHER_ICONS[kind];
  if (night && kind === 'clear') Icon = Moon;
  if (night && kind === 'partly') Icon = CloudMoon;
  return <Icon size={size} strokeWidth={1.75} aria-hidden="true" className="weather-icon" />;
}

/**
 * A change from usual: coloured arrow (red up, blue down) plus the number in
 * normal text colour. The arrow carries the direction, so colour is never the
 * only signal.
 */
export function ChangeBadge({ change, suffix, text }: { change: number | null; suffix?: string; text?: string }) {
  const pct = change === null ? 0 : Math.round(change * 100);
  const Icon = pct > 0 ? TrendingUp : pct < 0 ? TrendingDown : Minus;
  const tone = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
  return (
    <span className={`change change-${tone}`}>
      <Icon size={14} strokeWidth={2.25} aria-hidden="true" />
      <span>{text ?? fmt.percentChange(change)}</span>
      {suffix && <span className="change-suffix">{suffix}</span>}
    </span>
  );
}

export interface SegmentOption<T> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
  title?: string;
}

/** A row of toggle buttons where exactly one is active. */
export function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
  size = 'md',
}: {
  label: string;
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
}) {
  return (
    <div className={`segmented segmented-${size}`} role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          aria-pressed={option.value === value}
          disabled={option.disabled}
          title={option.title}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** The app's mark: a tiny four-cell choropleth in the map's colours. */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true" className="brand-mark">
      <rect x="1" y="1" width="12" height="12" rx="3" fill="#338ced" />
      <rect x="15" y="1" width="12" height="12" rx="3" fill="#eb6263" />
      <rect x="1" y="15" width="12" height="12" rx="3" fill="#383838" />
      <rect x="15" y="15" width="12" height="12" rx="3" fill="#bc5a59" />
    </svg>
  );
}

/** A titled section of the right-hand column. */
export function Panel({
  title,
  meta,
  actions,
  children,
  className = '',
}: {
  title: string;
  meta?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${className}`} aria-label={title}>
      <header className="panel-head">
        <div>
          <h2 className="panel-title">{title}</h2>
          {meta && <p className="panel-meta">{meta}</p>}
        </div>
        {actions && <div className="panel-actions">{actions}</div>}
      </header>
      {children}
    </section>
  );
}
