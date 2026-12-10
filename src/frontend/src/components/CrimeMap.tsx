import L, { type LatLngBounds, type Layer, type LeafletMouseEvent, type PathOptions } from 'leaflet';
import { Maximize2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { GeoJSON, MapContainer, Marker, TileLayer, ZoomControl, useMap, useMapEvents } from 'react-leaflet';
import { BOROUGHS } from '../api/types';
import { BASEMAP, NYC_CENTER, NYC_ZOOM } from '../config';
import type { AreaRow, ViewLevel } from '../lib/aggregate';
import type { ColorScale } from '../lib/colors';
import * as fmt from '../lib/format';
import {
  BOROUGH_LABEL_POSITIONS,
  boroughName,
  precinctName,
  type AreaCollection,
  type AreaFeature,
} from '../lib/geo';

/*
 * The choropleth map, built with Leaflet (the map engine) and react-leaflet
 * (React components that wrap it).
 *
 * Leaflet draws the areas itself, outside React. To keep that simple, the
 * area layer is re-created whenever anything that affects its colours or
 * tooltips changes (see `paintKey`). With fewer than 100 areas that takes
 * a few milliseconds.
 */

/** Extra space at the bottom so the legend doesn't cover Staten Island. */
const FIT_OPTIONS: L.FitBoundsOptions = { paddingTopLeft: [16, 16], paddingBottomRight: [16, 130] };

interface CrimeMapProps {
  precincts: AreaCollection | null;
  boroughs: AreaCollection | null;
  view: ViewLevel;
  rowsByKey: Map<string, AreaRow>;
  scale: ColorScale;
  selectedKey: string | null;
  onSelect: (key: string | null) => void;
  /** "at 14:00 today", "at 14:00 on Friday": used in tooltips. */
  timePhrase: string;
  levelsLabel: string;
  /** Any string that changes whenever the areas must be repainted. */
  paintKey: string;
}

export function CrimeMap(props: CrimeMapProps) {
  const { precincts, boroughs, view, onSelect } = props;
  const [map, setMap] = useState<L.Map | null>(null);
  const cityBounds = useMemo(() => (boroughs ? L.geoJSON(boroughs).getBounds() : null), [boroughs]);
  const areas = view === 'precinct' ? precincts : boroughs;

  return (
    <>
      <MapContainer
        ref={setMap}
        center={NYC_CENTER}
        zoom={NYC_ZOOM}
        zoomSnap={0.25}
        minZoom={9}
        maxZoom={16}
        zoomControl={false}
        className="map"
      >
        {BASEMAP && (
          <TileLayer url={BASEMAP.url} attribution={BASEMAP.attribution} className={BASEMAP.className} maxZoom={19} />
        )}
        <ZoomControl position="topright" />
        {areas && <AreaLayer key={`${view}|${props.paintKey}`} areas={areas} {...props} />}
        <BoroughLabels />
        {view === 'precinct' && precincts && <PrecinctLabels precincts={precincts} />}
        <FitCity bounds={cityBounds} />
        <ClearSelectionOnMapClick onSelect={onSelect} />
      </MapContainer>
      {cityBounds && map && (
        <button
          type="button"
          className="map-button"
          onClick={() => map.fitBounds(cityBounds, FIT_OPTIONS)}
          title="Zoom out to the whole city"
        >
          <Maximize2 size={14} aria-hidden="true" /> Whole city
        </button>
      )}
    </>
  );
}

function AreaLayer({
  areas,
  rowsByKey,
  scale,
  selectedKey,
  onSelect,
  timePhrase,
  levelsLabel,
}: CrimeMapProps & { areas: AreaCollection }) {
  const style = (feature?: AreaFeature): PathOptions => {
    const key = feature?.properties.key ?? '';
    const selected = key === selectedKey;
    return {
      fillColor: scale.color(rowsByKey.get(key)),
      fillOpacity: 0.85,
      // The thin dark outline is the gap between neighbouring areas.
      color: selected ? '#ffffff' : '#0c1321',
      weight: selected ? 3 : 1,
      opacity: 1,
    };
  };

  const onEachFeature = (feature: AreaFeature, layer: Layer) => {
    const key = feature.properties.key;
    const path = layer as L.Path;
    layer.bindTooltip(tooltipHtml(feature, rowsByKey.get(key), timePhrase, levelsLabel), {
      sticky: true,
      direction: 'top',
      offset: [0, -14],
      opacity: 1,
      className: 'map-tooltip',
    });
    layer.on({
      mouseover: () => {
        path.setStyle({ weight: 3, color: '#e7ecf4' });
        path.bringToFront();
      },
      mouseout: () => path.setStyle(style(feature)),
      click: (event: LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(event); // don't let the map's "click = deselect" run
        onSelect(key === selectedKey ? null : key);
      },
      add: () => {
        if (key === selectedKey) path.bringToFront();
      },
    });
  };

  return <GeoJSON data={areas} style={style} onEachFeature={onEachFeature} />;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Leaflet tooltips take an HTML string. All text is escaped first. */
function tooltipHtml(feature: AreaFeature, row: AreaRow | undefined, timePhrase: string, levelsLabel: string): string {
  const p = feature.properties;
  const title = escapeHtml(p.precinct !== null ? precinctName(p.precinct) : boroughName(p.borough));
  const subtitle = escapeHtml(p.precinct !== null ? boroughName(p.borough) : 'Borough');
  const head = `<div class="tt-head"><strong>${title}</strong><span>${subtitle}</span></div>`;
  if (!row) return `${head}<div class="tt-empty">No prediction for this area ${escapeHtml(timePhrase)}.</div>`;

  const levels = (
    [
      ['Felonies', 'felony'],
      ['Misdemeanors', 'misdemeanor'],
      ['Violations', 'violation'],
    ] as const
  )
    .map(
      ([label, level]) =>
        `<tr><th>${label}</th><td>${fmt.amount(row.predictedByLevel[level])}</td><td>${fmt.amount(row.usualByLevel[level])}</td></tr>`,
    )
    .join('');

  return `${head}
    <div class="tt-value"><b>${fmt.amount(row.predicted)}</b> crimes expected ${escapeHtml(timePhrase)}</div>
    <div class="tt-change">${escapeHtml(fmt.describeChange(row.change))}, usual is ${fmt.amount(row.usual)}</div>
    <table class="tt-levels"><thead><tr><th></th><th>Expected</th><th>Usual</th></tr></thead><tbody>${levels}</tbody></table>
    <div class="tt-note">${escapeHtml(levelsLabel)} counted. Click for details.</div>`;
}

const iconCache = new Map<string, L.DivIcon>();
function textIcon(text: string, className: string): L.DivIcon {
  const id = `${className}:${text}`;
  let icon = iconCache.get(id);
  if (!icon) {
    icon = L.divIcon({ className, html: `<span>${escapeHtml(text)}</span>`, iconSize: [0, 0] });
    iconCache.set(id, icon);
  }
  return icon;
}

function BoroughLabels() {
  return (
    <>
      {BOROUGHS.map((b) => (
        <Marker
          key={b}
          position={BOROUGH_LABEL_POSITIONS[b]}
          icon={textIcon(boroughName(b), 'map-label map-label-borough')}
          interactive={false}
          keyboard={false}
        />
      ))}
    </>
  );
}

/** Precinct numbers, shown once you zoom in far enough for them to fit. */
function PrecinctLabels({ precincts }: { precincts: AreaCollection }) {
  const map = useMap();
  const [zoom, setZoom] = useState(() => map.getZoom());
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });

  const points = useMemo(
    () =>
      precincts.features.map((f) => {
        const label = f.properties.label;
        const position: [number, number] = label
          ? [label[1], label[0]]
          : (() => {
              const c = L.geoJSON(f).getBounds().getCenter();
              return [c.lat, c.lng];
            })();
        return { key: f.properties.key, position };
      }),
    [precincts],
  );

  if (zoom < 12) return null;
  return (
    <>
      {points.map((p) => (
        <Marker
          key={p.key}
          position={p.position}
          icon={textIcon(p.key, 'map-label map-label-precinct')}
          interactive={false}
          keyboard={false}
        />
      ))}
    </>
  );
}

/**
 * Keeps the whole city in view: fits it when the boundaries arrive, and again
 * whenever the map's box changes size (window resize, a banner appearing),
 * until the person zooms or drags the map themselves.
 */
function FitCity({ bounds }: { bounds: LatLngBounds | null }) {
  const map = useMap();
  const touched = useRef(false);

  useEffect(() => {
    const container = map.getContainer();
    const markTouched = () => {
      touched.current = true;
    };
    container.addEventListener('wheel', markTouched, { passive: true });
    container.addEventListener('pointerdown', markTouched);

    // Leaflet must be told when its box changes size, or it draws in the wrong place.
    const observer = new ResizeObserver(() => {
      map.invalidateSize();
      if (bounds && !touched.current) map.fitBounds(bounds, FIT_OPTIONS);
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      container.removeEventListener('wheel', markTouched);
      container.removeEventListener('pointerdown', markTouched);
    };
  }, [map, bounds]);

  return null;
}

/** Clicking the map outside any area clears the selection. */
function ClearSelectionOnMapClick({ onSelect }: { onSelect: (key: string | null) => void }) {
  useMapEvents({ click: () => onSelect(null) });
  return null;
}
