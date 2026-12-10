/**
 * App-wide settings.
 *
 * Most of these can be changed without touching code: put VITE_* variables in
 * a file called .env.local (copy .env.example). Vite reads that file when
 * `npm run dev` or `npm run build` starts, so restart the dev server after
 * editing it.
 */

export const APP_TITLE = 'NYC crime forecast';
export const APP_SUBTITLE = 'Expected crimes for the next three days, hour by hour, adjusted for the weather';

const env = import.meta.env;
const query = new URLSearchParams(window.location.search);

/**
 * Where the data comes from:
 *  - 'mock': demo data generated in the browser (no webserver needed)
 *  - 'live': the real webserver's /api/forecast
 *
 * You can also override it per visit with ?mode=mock or ?mode=live in the URL.
 */
export type ApiMode = 'mock' | 'live';
const requestedMode = query.get('mode') ?? env.VITE_API_MODE ?? 'mock';
export const API_MODE: ApiMode = requestedMode === 'live' ? 'live' : 'mock';

/**
 * Prefix for API calls. Leave it empty so the app calls /api/... on the same
 * address it was loaded from. That is what the dev-server proxy and the nginx
 * container expect. Only set a full URL (e.g. http://localhost:8000) if the
 * webserver runs somewhere else AND has CORS enabled.
 */
export const API_BASE_URL = (env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

function seconds(value: string | undefined, fallbackSeconds: number): number {
  const n = Number(value);
  return (Number.isFinite(n) && n > 0 ? n : fallbackSeconds) * 1000;
}

/** NF1: the interface updates every 5 minutes. */
export const REFRESH_INTERVAL_MS = seconds(env.VITE_REFRESH_SECONDS, 300);
/** After a failed request, try again sooner than the normal interval. */
export const RETRY_INTERVAL_MS = seconds(env.VITE_RETRY_SECONDS, 30);
/** Show a warning when the newest predictions are older than this. */
export const STALE_AFTER_MS = seconds(env.VITE_STALE_AFTER_SECONDS, 15 * 60);
/** Give up on a request after this long. */
export const REQUEST_TIMEOUT_MS = 15_000;
/** The report PDF can take a while: the report service asks Hive first. */
export const REPORT_TIMEOUT_MS = 120_000;
/** Where the report comes from (the webserver passes it on from the report service). */
export const REPORT_PATH = '/api/report.pdf';
/** How long each hour is shown when the time slider plays. */
export const PLAY_STEP_MS = 700;

/** The map opens on this view before the boundaries have loaded. */
export const NYC_CENTER: [number, number] = [40.7, -73.94];
export const NYC_ZOOM = 10;

/**
 * The map tiles drawn underneath the coloured areas.
 *  - 'osm'   OpenStreetMap, darkened with a CSS filter. No key needed. (default)
 *  - 'carto' CARTO Dark Matter. Needs a free key from carto.com/basemaps/apikey
 *            in VITE_CARTO_API_KEY. Without a key CARTO shows a blank map.
 *  - 'none'  No tiles at all, e.g. for demos without internet.
 */
export interface Basemap {
  url: string;
  attribution: string;
  className?: string;
}

const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

function pickBasemap(): Basemap | null {
  const key = env.VITE_CARTO_API_KEY?.trim() ?? '';
  const choice = env.VITE_BASEMAP?.trim() || (key ? 'carto' : 'osm');
  if (choice === 'none') return null;
  if (choice === 'carto') {
    if (key) {
      return {
        url: `https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(key)}`,
        attribution: `${OSM_ATTRIBUTION}, &copy; <a href="https://carto.com/attribution">CARTO</a>`,
      };
    }
    console.warn('VITE_BASEMAP=carto needs VITE_CARTO_API_KEY. Falling back to OpenStreetMap tiles.');
  }
  return {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: OSM_ATTRIBUTION,
    className: 'basemap-darkened',
  };
}

export const BASEMAP = pickBasemap();
