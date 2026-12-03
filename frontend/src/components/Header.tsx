import { Clock, FileText, FlaskConical, Radio, RefreshCw, TriangleAlert, WifiOff, type LucideIcon } from 'lucide-react';
import { APP_SUBTITLE, APP_TITLE } from '../config';
import { clockTime } from '../lib/dates';
import type { Units } from '../lib/format';
import type { DataStatus, StatusKind } from '../lib/status';
import { BrandMark, Segmented } from './common';

const STATUS_ICONS: Record<StatusKind, LucideIcon> = {
  loading: RefreshCw,
  demo: FlaskConical,
  live: Radio,
  stale: Clock,
  offline: WifiOff,
  invalid: TriangleAlert,
};

function StatusPill({ status }: { status: DataStatus }) {
  const Icon = STATUS_ICONS[status.kind];
  return (
    <div className={`status status-${status.kind}`} role="status" aria-live="polite">
      <Icon size={15} strokeWidth={2.25} aria-hidden="true" className={status.kind === 'loading' ? 'spin' : undefined} />
      <strong>{status.label}</strong>
      {status.detail && <span>{status.detail}</span>}
    </div>
  );
}

export function Header({
  status,
  nextRefreshAt,
  refreshing,
  onRefresh,
  units,
  onUnitsChange,
  onOpenReport,
  reportDisabled,
}: {
  status: DataStatus;
  nextRefreshAt: Date | null;
  refreshing: boolean;
  onRefresh: () => void;
  units: Units;
  onUnitsChange: (units: Units) => void;
  onOpenReport: () => void;
  reportDisabled: boolean;
}) {
  return (
    <header className="app-header">
      <div className="brand">
        <BrandMark />
        <div>
          <h1>{APP_TITLE}</h1>
          <p>{APP_SUBTITLE}</p>
        </div>
      </div>

      <div className="header-tools">
        <StatusPill status={status} />
        <Segmented
          size="sm"
          label="Units"
          value={units}
          onChange={onUnitsChange}
          options={[
            { value: 'us', label: '°F', title: 'US units: °F, inches, mph' },
            { value: 'metric', label: '°C', title: 'Metric units: °C, mm, km/h' },
          ]}
        />
        <button
          type="button"
          className="icon-button"
          onClick={onRefresh}
          aria-label="Refresh now"
          title={nextRefreshAt ? `Refresh now (next automatic refresh at ${clockTime(nextRefreshAt)})` : 'Refresh now'}
        >
          <RefreshCw size={16} className={refreshing ? 'spin' : undefined} aria-hidden="true" />
        </button>
        <button type="button" className="button button-primary" onClick={onOpenReport} disabled={reportDisabled}>
          <FileText size={16} aria-hidden="true" /> Create report
        </button>
      </div>
    </header>
  );
}
