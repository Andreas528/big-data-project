import type { FeatureCollection } from 'geojson';
import { useEffect, useState } from 'react';
import { normalizeBoroughs, normalizePrecincts, type AreaCollection } from '../lib/geo';

interface GeoData {
  precincts: AreaCollection | null;
  boroughs: AreaCollection | null;
  error: string | null;
}

async function loadGeoJson(file: string): Promise<FeatureCollection> {
  // BASE_URL is "./" (see vite.config.ts), so this works from any folder.
  const url = `${import.meta.env.BASE_URL}geo/${file}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url} (${response.status}). Is the file in public/geo/?`);
  return response.json();
}

/** Loads the map boundaries from public/geo/ once, when the app starts. */
export function useGeoData(): GeoData {
  const [state, setState] = useState<GeoData>({ precincts: null, boroughs: null, error: null });

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadGeoJson('precincts.geojson'), loadGeoJson('boroughs.geojson')])
      .then(([precincts, boroughs]) => {
        if (!cancelled) {
          setState({ precincts: normalizePrecincts(precincts), boroughs: normalizeBoroughs(boroughs), error: null });
        }
      })
      .catch((error: Error) => {
        if (!cancelled) setState((s) => ({ ...s, error: error.message }));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
