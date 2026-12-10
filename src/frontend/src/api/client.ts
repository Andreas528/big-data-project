import type { ZodType } from 'zod';
import { API_BASE_URL, API_MODE, REQUEST_TIMEOUT_MS } from '../config';
import { toForecast } from './adapter';
import { mockForecast } from './mock';
import { forecastResponseSchema, type Forecast } from './types';

/**
 * The one data call the frontend makes. In mock mode it returns demo data,
 * in live mode it calls the webserver (see docs/API.md for the contract).
 * Either way the response is checked against the schema and then turned
 * into per-hour and per-day numbers (src/api/adapter.ts).
 */
export async function fetchForecast(): Promise<Forecast> {
  const response = API_MODE === 'mock' ? await mockForecast() : await getJson('/api/forecast', forecastResponseSchema);
  return toForecast(response);
}

/**
 * An error whose message says what went wrong and where to look.
 * kind: 'network' = no answer, 'http' = an error status, 'format' = the answer
 * was not the JSON the contract describes.
 */
export class ApiError extends Error {
  readonly kind: 'network' | 'http' | 'format';
  readonly details: string[];

  constructor(message: string, kind: ApiError['kind'], details: string[] = []) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.details = details;
  }
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  return new ApiError(error instanceof Error ? error.message : String(error), 'network');
}

/**
 * If a required field is missing but its camelCase twin is there
 * (generatedAt instead of generated_at), say so. The contract uses the Avro
 * schema's snake_case names.
 */
function camelCaseHint(body: unknown, path: readonly PropertyKey[]): string {
  const key = path[path.length - 1];
  if (typeof key !== 'string') return '';
  let parent: unknown = body;
  for (const part of path.slice(0, -1)) {
    if (parent === null || typeof parent !== 'object') return '';
    parent = (parent as Record<PropertyKey, unknown>)[part];
  }
  if (parent === null || typeof parent !== 'object' || key in parent) return '';
  const camel = key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
  return camel !== key && camel in parent ? ` (found "${camel}": use the Avro name, "${key}")` : '';
}

/** ["days", 0, "hours", 3, "timestamp"] -> "days[0].hours[3].timestamp" */
function formatPath(path: readonly PropertyKey[]): string {
  if (path.length === 0) return '(whole response)';
  return path
    .map((part, i) => (typeof part === 'number' ? `[${part}]` : `${i === 0 ? '' : '.'}${String(part)}`))
    .join('');
}

async function getJson<T>(path: string, schema: ZodType<T>): Promise<T> {
  const url = `${API_BASE_URL}${path}`;

  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new ApiError(`The webserver did not answer ${url} within ${REQUEST_TIMEOUT_MS / 1000} seconds.`, 'network');
    }
    throw new ApiError(`Could not reach ${url}. Is the webserver running?`, 'network', [
      'If it runs on another address, check API_PROXY_TARGET in .env.local (dev) or API_UPSTREAM (Docker).',
      'If you set VITE_API_BASE_URL, the webserver must allow CORS from this page.',
    ]);
  }

  if (!response.ok) {
    const status = `${response.status} ${response.statusText}`.trim();
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      throw new ApiError(`The proxy in front of the webserver answered ${status}: it could not reach the webserver.`, 'network', [
        'Is the webserver running?',
        'With `npm run dev`, requests go to API_PROXY_TARGET in .env.local (default http://localhost:8000).',
        'In Docker, requests go to API_UPSTREAM (default http://webserver:8000).',
      ]);
    }
    throw new ApiError(`${url} answered ${status}.`, 'http', [
      response.status === 404
        ? 'Check that the webserver serves this exact path, including the /api prefix.'
        : 'Check the webserver log for the reason.',
    ]);
  }

  const text = await response.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    const hints: string[] = [];
    if (/\bNaN\b|\bInfinity\b/.test(text)) {
      hints.push('The response contains NaN or Infinity, which JSON does not allow. Send null instead.');
    }
    if (text.trimStart().startsWith('<')) {
      hints.push('The response is HTML, not JSON. The request probably reached the frontend instead of the webserver.');
    }
    throw new ApiError(`${url} did not return valid JSON.`, 'format', hints);
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const details = parsed.error.issues
      .slice(0, 8)
      .map((issue) => `${formatPath(issue.path)}: ${issue.message}${camelCaseHint(body, issue.path)}`);
    if (parsed.error.issues.length > 8) details.push(`...and ${parsed.error.issues.length - 8} more problems.`);
    throw new ApiError(
      `${url} returned data in a different format than the frontend expects (see docs/API.md).`,
      'format',
      details,
    );
  }
  return parsed.data;
}
