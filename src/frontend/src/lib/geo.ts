import type { Feature, FeatureCollection, Geometry } from 'geojson';
import type { Borough } from '../api/types';

/** Properties every map feature has after normalising (see normalize* below). */
export interface AreaProperties {
  /** Matches AreaRow.key: "75" for a precinct, "BROOKLYN" for a borough. */
  key: string;
  borough: Borough;
  precinct: number | null;
  /** [longitude, latitude] for the precinct-number label, if known. */
  label?: [number, number];
}

export type AreaFeature = Feature<Geometry, AreaProperties>;
export type AreaCollection = FeatureCollection<Geometry, AreaProperties>;

/** NYPD numbers precincts by borough, so the number tells you the borough. */
export function boroughForPrecinct(precinct: number): Borough {
  if (precinct < 40) return 'MANHATTAN';
  if (precinct < 60) return 'BRONX';
  if (precinct < 100) return 'BROOKLYN';
  if (precinct < 120) return 'QUEENS';
  return 'STATEN ISLAND';
}

const BOROUGH_NAMES: Record<Borough, string> = {
  MANHATTAN: 'Manhattan',
  BRONX: 'Bronx',
  BROOKLYN: 'Brooklyn',
  QUEENS: 'Queens',
  'STATEN ISLAND': 'Staten Island',
};

export function boroughName(borough: Borough): string {
  return BOROUGH_NAMES[borough];
}

/** Where the borough names are drawn on the map. */
export const BOROUGH_LABEL_POSITIONS: Record<Borough, [number, number]> = {
  MANHATTAN: [40.787, -73.968],
  BRONX: [40.852, -73.866],
  BROOKLYN: [40.645, -73.946],
  QUEENS: [40.708, -73.818],
  'STATEN ISLAND': [40.58, -74.152],
};

const SPECIAL_PRECINCT_NAMES: Record<number, string> = {
  14: 'Midtown South Precinct',
  18: 'Midtown North Precinct',
  22: 'Central Park Precinct',
};

function ordinal(n: number): string {
  const lastTwo = n % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${n}th`;
  const suffix = { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th';
  return `${n}${suffix}`;
}

/** 75 -> "75th Precinct", 14 -> "Midtown South Precinct" */
export function precinctName(precinct: number): string {
  return SPECIAL_PRECINCT_NAMES[precinct] ?? `${ordinal(precinct)} Precinct`;
}

export function normalizeBoroughName(raw: unknown): Borough | null {
  if (typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase().replace(/^THE\s+/, '');
  return upper in BOROUGH_NAMES ? (upper as Borough) : null;
}

/** Reads the first property that exists, so files from different sources work. */
function pick(props: Record<string, unknown> | null, names: string[]): unknown {
  if (!props) return undefined;
  for (const name of names) if (props[name] != null) return props[name];
  return undefined;
}

/**
 * Accepts the bundled precinct file or the official NYC Open Data download
 * (which calls the property "precinct" too, sometimes as a string).
 */
export function normalizePrecincts(raw: FeatureCollection): AreaCollection {
  const features: AreaFeature[] = [];
  for (const f of raw.features) {
    const props = f.properties as Record<string, unknown> | null;
    const precinct = Number(pick(props, ['precinct', 'Precinct', 'PRECINCT', 'police_precinct_id']));
    if (!Number.isFinite(precinct) || precinct <= 0 || !f.geometry) continue;
    const label = pick(props, ['label']);
    features.push({
      type: 'Feature',
      geometry: f.geometry,
      properties: {
        key: String(precinct),
        borough: boroughForPrecinct(precinct),
        precinct,
        label: Array.isArray(label) && label.length === 2 ? [Number(label[0]), Number(label[1])] : undefined,
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

/** Accepts the bundled borough file or NYC Open Data's (property "boro_name"). */
export function normalizeBoroughs(raw: FeatureCollection): AreaCollection {
  const features: AreaFeature[] = [];
  for (const f of raw.features) {
    const props = f.properties as Record<string, unknown> | null;
    const borough = normalizeBoroughName(pick(props, ['borough', 'boro_name', 'BoroName', 'BORONAME', 'boroname']));
    if (!borough || !f.geometry) continue;
    features.push({ type: 'Feature', geometry: f.geometry, properties: { key: borough, borough, precinct: null } });
  }
  return { type: 'FeatureCollection', features };
}
