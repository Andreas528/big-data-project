import { useCallback, useEffect, useState } from 'react';
import { toApiError, type ApiError } from '../api/client';

export interface PolledData<T> {
  /** The newest successful response (kept when a later request fails). */
  data: T | null;
  /** The error from the most recent request, or null if it succeeded. */
  error: ApiError | null;
  /** True while a request is in flight. */
  loading: boolean;
  lastSuccessAt: Date | null;
  nextAttemptAt: Date | null;
  /** Fetch again right now (also restarts the timer). */
  refresh: () => void;
}

type State<T> = Omit<PolledData<T>, 'refresh'>;

/**
 * Calls `load` now and then again every `intervalMs` (NF1: every 5 minutes).
 * After a failure it retries after `retryMs` instead, and keeps showing the
 * last good data meanwhile.
 *
 * `load` must be a stable function (defined outside the component), otherwise
 * the timer restarts on every render.
 */
export function usePolling<T>(load: () => Promise<T>, intervalMs: number, retryMs: number): PolledData<T> {
  const [state, setState] = useState<State<T>>({
    data: null,
    error: null,
    loading: true,
    lastSuccessAt: null,
    nextAttemptAt: null,
  });
  // Changing this number restarts the effect below, which fetches immediately.
  const [restartToken, setRestartToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function run() {
      setState((s) => ({ ...s, loading: true }));
      try {
        const data = await load();
        if (cancelled) return;
        setState({
          data,
          error: null,
          loading: false,
          lastSuccessAt: new Date(),
          nextAttemptAt: new Date(Date.now() + intervalMs),
        });
        timer = setTimeout(run, intervalMs);
      } catch (error) {
        if (cancelled) return;
        console.error(error);
        setState((s) => ({
          ...s,
          error: toApiError(error),
          loading: false,
          nextAttemptAt: new Date(Date.now() + retryMs),
        }));
        timer = setTimeout(run, retryMs);
      }
    }

    run();
    // Cleanup: runs when the component disappears or before the effect restarts.
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [load, intervalMs, retryMs, restartToken]);

  // Browsers slow down timers in background tabs. When the tab comes back
  // after being hidden for longer than one interval, fetch straight away.
  useEffect(() => {
    let hiddenSince = 0;
    function onVisibilityChange() {
      if (document.visibilityState === 'hidden') {
        hiddenSince = Date.now();
      } else if (hiddenSince && Date.now() - hiddenSince > intervalMs) {
        setRestartToken((n) => n + 1);
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [intervalMs]);

  const refresh = useCallback(() => setRestartToken((n) => n + 1), []);
  return { ...state, refresh };
}
