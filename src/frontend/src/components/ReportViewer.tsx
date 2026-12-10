import { Download, ExternalLink, RefreshCw, TriangleAlert, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { API_BASE_URL, REPORT_PATH, REPORT_TIMEOUT_MS } from '../config';
import { newYorkDate } from '../lib/dates';

type State =
  | { status: 'loading' }
  | { status: 'ready'; url: string }
  | { status: 'error'; message: string; hints: string[] };

/** FastAPI sends errors as {"detail": "..."}; show that text if it's there. */
function errorText(body: string): string {
  try {
    const detail = (JSON.parse(body) as { detail?: unknown }).detail;
    if (typeof detail === 'string') return detail;
  } catch {
    // not JSON
  }
  return body.trim().slice(0, 300);
}

/**
 * Shows the report PDF that the report service makes (F4). The frontend only
 * fetches and displays it; the content comes from the server. The PDF is
 * loaded once, then shown in the page and offered as a download from that
 * same copy.
 */
export function ReportViewer({ isDemo, onClose }: { isDemo: boolean; onClose: () => void }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const closeRef = useRef<HTMLButtonElement>(null);
  const filename = `crime-report-${newYorkDate()}.pdf`;

  // Load the PDF (again when "Try again" is pressed).
  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REPORT_TIMEOUT_MS);

    (async () => {
      const address = `${API_BASE_URL}${REPORT_PATH}`;
      try {
        const response = await fetch(address, { signal: controller.signal });
        if (!response.ok) {
          const reason = errorText(await response.text());
          const hints =
            response.status === 404
              ? ['The webserver has no /api/report.pdf endpoint yet (see docs/INTEGRATION.md).']
              : response.status >= 502
                ? ['The webserver or the report service is not reachable, or Hive took too long.']
                : [];
          throw Object.assign(new Error(`${address} answered ${response.status}${reason ? `: ${reason}` : ''}.`), { hints });
        }
        const blob = await response.blob();
        if ((await blob.slice(0, 4).text()) !== '%PDF') {
          throw Object.assign(new Error(`${address} answered, but not with a PDF.`), {
            hints: ['Check that the webserver passes on /api/report.pdf from the report service.'],
          });
        }
        if (cancelled) return;
        url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
        setState({ status: 'ready', url });
      } catch (error) {
        if (cancelled) return;
        const timedOut = controller.signal.aborted;
        const hints = (error as { hints?: string[] }).hints ?? ['Is the webserver running?'];
        if (isDemo) hints.push('In demo mode there may be no webserver, and the report always comes from the server.');
        setState({
          status: 'error',
          message: timedOut
            ? `The report did not arrive within ${REPORT_TIMEOUT_MS / 1000} seconds.`
            : error instanceof TypeError // what fetch throws when there is no answer at all
              ? `Could not reach ${address}.`
              : error instanceof Error
                ? error.message
                : String(error),
          hints,
        });
      } finally {
        clearTimeout(timer);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
    };
  }, [attempt, isDemo]);

  // Escape closes, the page behind doesn't scroll, and focus starts on "Close".
  useEffect(() => {
    closeRef.current?.focus();
    document.body.classList.add('report-open');
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('report-open');
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <div className="report-overlay" role="dialog" aria-modal="true" aria-label="Crime forecast report">
      <div className="report-window">
        <header className="report-bar">
          <h2>Crime forecast report</h2>
          <div className="report-bar-actions">
            {state.status === 'ready' && (
              <>
                <a className="button button-primary" href={state.url} download={filename}>
                  <Download size={16} aria-hidden="true" /> Download PDF
                </a>
                <a className="button" href={state.url} target="_blank" rel="noopener">
                  <ExternalLink size={16} aria-hidden="true" /> Open in new tab
                </a>
              </>
            )}
            <button ref={closeRef} type="button" className="icon-button" onClick={onClose} aria-label="Close the report">
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="report-body">
          {state.status === 'loading' && (
            <div className="report-message" role="status">
              <RefreshCw size={22} className="spin" aria-hidden="true" />
              <p>Getting the report…</p>
              <p className="muted">The first one can take up to half a minute, because the report service asks Hive.</p>
            </div>
          )}
          {state.status === 'error' && (
            <div className="report-message report-message-error" role="alert">
              <TriangleAlert size={22} aria-hidden="true" />
              <p>The report could not be loaded.</p>
              <p className="muted">{state.message}</p>
              {state.hints.length > 0 && (
                <ul className="error-details">
                  {state.hints.map((hint) => (
                    <li key={hint}>{hint}</li>
                  ))}
                </ul>
              )}
              <button
                type="button"
                className="button"
                onClick={() => {
                  setState({ status: 'loading' });
                  setAttempt((n) => n + 1);
                }}
              >
                Try again
              </button>
            </div>
          )}
          {state.status === 'ready' && <iframe className="report-frame" src={state.url} title="Report PDF" />}
        </div>
      </div>
    </div>
  );
}
