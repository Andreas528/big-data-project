import { Clock, FlaskConical, TriangleAlert, X } from 'lucide-react';
import { useState } from 'react';
import type { ApiError } from '../api/client';
import { clockTime, timeAgo } from '../lib/dates';

/**
 * One line under the filters that explains anything unusual about the data:
 * an error (with the exact reason), delayed predictions, or demo mode.
 */
export function StatusBanner({
  error,
  hasData,
  lastSuccessAt,
  nextAttemptAt,
  onRetry,
  staleSince,
  isDemo,
}: {
  error: ApiError | null;
  hasData: boolean;
  lastSuccessAt: Date | null;
  nextAttemptAt: Date | null;
  onRetry: () => void;
  /** generatedAt of the data if it is older than the stale limit, else null. */
  staleSince: string | null;
  isDemo: boolean;
}) {
  const [demoDismissed, setDemoDismissed] = useState(false);

  if (error) {
    return (
      <div className="banner banner-critical" role="alert">
        <TriangleAlert size={18} aria-hidden="true" className="banner-icon" />
        <div className="banner-body">
          <p className="banner-title">
            {hasData && lastSuccessAt
              ? `The forecast could not be updated. Showing the data loaded at ${clockTime(lastSuccessAt)}.`
              : error.kind === 'format'
                ? 'The webserver answered, but the forecast data is not in the expected format.'
                : 'The forecast could not be loaded.'}
          </p>
          <p>{error.message}</p>
          {error.details.length > 0 && (
            <ul>
              {error.details.map((detail) => (
                <li key={detail}>{detail}</li>
              ))}
            </ul>
          )}
          {nextAttemptAt && <p className="banner-meta">Trying again automatically at {clockTime(nextAttemptAt)}.</p>}
        </div>
        <button type="button" className="button" onClick={onRetry}>
          Try again now
        </button>
      </div>
    );
  }

  if (staleSince) {
    return (
      <div className="banner banner-warning" role="status">
        <Clock size={18} aria-hidden="true" className="banner-icon" />
        <div className="banner-body">
          <p>
            The newest predictions were made at {clockTime(staleSince)} ({timeAgo(staleSince)}). The webserver is
            answering, but no new predictions are arriving. Check that the streaming job is running.
          </p>
        </div>
      </div>
    );
  }

  if (isDemo && !demoDismissed) {
    return (
      <div className="banner banner-info" role="note">
        <FlaskConical size={18} aria-hidden="true" className="banner-icon" />
        <div className="banner-body">
          <p>
            You are looking at demo data generated in the browser, not real predictions. Set{' '}
            <code>VITE_API_MODE=live</code> to use the webserver (see docs/INTEGRATION.md).
          </p>
        </div>
        <button type="button" className="icon-button" aria-label="Hide this message" onClick={() => setDemoDismissed(true)}>
          <X size={16} />
        </button>
      </div>
    );
  }

  return null;
}
