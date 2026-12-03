import { clockTime, timeAgo } from './dates';

export type StatusKind = 'loading' | 'demo' | 'live' | 'stale' | 'offline' | 'invalid';

export interface DataStatus {
  kind: StatusKind;
  label: string;
  detail: string;
}

/** Sums up where the data on screen comes from and how fresh it is. */
export function getDataStatus(options: {
  isDemo: boolean;
  hasData: boolean;
  hasError: boolean;
  /** True when the webserver answered, but with data the app can't use. */
  formatError?: boolean;
  generatedAt: string | null;
  lastSuccessAt: Date | null;
  staleAfterMs: number;
  now?: Date;
}): DataStatus {
  const { isDemo, hasData, hasError, formatError, generatedAt, lastSuccessAt, staleAfterMs, now = new Date() } = options;
  if (!hasData && !hasError) return { kind: 'loading', label: 'Loading', detail: 'Fetching the forecast' };
  if (hasError && formatError) {
    return { kind: 'invalid', label: 'Data error', detail: hasData ? 'Showing older data' : 'Unexpected data from the webserver' };
  }
  if (hasError && !hasData) return { kind: 'offline', label: 'No connection', detail: "Can't reach the webserver" };
  const updated = lastSuccessAt ? `Updated ${clockTime(lastSuccessAt)}` : '';
  if (hasError) return { kind: 'offline', label: 'Offline', detail: `Showing data from ${lastSuccessAt ? clockTime(lastSuccessAt) : 'earlier'}` };
  if (isDemo) return { kind: 'demo', label: 'Demo data', detail: updated };
  if (generatedAt && isStale(generatedAt, staleAfterMs, now)) {
    return { kind: 'stale', label: 'Delayed', detail: `Predictions ${timeAgo(generatedAt, now)}` };
  }
  return { kind: 'live', label: 'Live', detail: updated };
}

export function isStale(generatedAt: string, staleAfterMs: number, now: Date = new Date()): boolean {
  return now.getTime() - new Date(generatedAt).getTime() > staleAfterMs;
}
