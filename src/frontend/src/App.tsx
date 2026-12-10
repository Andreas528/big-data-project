import { useCallback, useMemo, useState } from 'react';
import { fetchForecast } from './api/client';
import { OFFENSE_LEVELS, type OffenseLevel } from './api/types';
import { AreaDetails } from './components/AreaDetails';
import { AreaRanking } from './components/AreaRanking';
import { CrimeMap } from './components/CrimeMap';
import { FilterBar } from './components/FilterBar';
import { ForecastDays } from './components/ForecastDays';
import { Header } from './components/Header';
import { HourWeatherPanel } from './components/HourWeatherPanel';
import { InsightsPanel } from './components/InsightsPanel';
import { MapLegend } from './components/MapLegend';
import { ReportViewer } from './components/ReportViewer';
import { StatusBanner } from './components/StatusBanner';
import { TimeSlider } from './components/TimeSlider';
import { TrendPanel } from './components/TrendPanel';
import { API_MODE, REFRESH_INTERVAL_MS, RETRY_INTERVAL_MS, STALE_AFTER_MS } from './config';
import { useGeoData } from './hooks/useGeoData';
import { usePolling } from './hooks/usePolling';
import { useStoredState } from './hooks/useStoredState';
import { buildAreaRows, cityTotals, hasPrecinctData, type ViewLevel } from './lib/aggregate';
import { changeScale, countScale, niceChangeExtent, quantile, type ColorMode } from './lib/colors';
import {
  currentHourIndex,
  hourPhrase,
  hourRange,
  longDayLabel,
  newYorkDate,
  newYorkHour,
} from './lib/dates';
import { UNIT_OPTIONS } from './lib/format';
import { buildInsights } from './lib/insights';
import { levelsLabel } from './lib/labels';
import { getDataStatus, isStale } from './lib/status';

/**
 * The whole dashboard. App keeps the state (what is selected) and passes data
 * down to the components, which only display it. Data flows one way:
 *
 *   webserver -> usePolling -> App (filters, selected hour) -> components
 *
 * The map shows one hour (picked with the time slider under it). The panels
 * on the right show the whole day that hour belongs to.
 */
export default function App() {
  // 1. Data, fetched now and refreshed automatically (NF1: every 5 minutes).
  const forecast = usePolling(fetchForecast, REFRESH_INTERVAL_MS, RETRY_INTERVAL_MS);
  const geo = useGeoData();

  // 2. What the person has chosen.
  /** The start of the hour the map shows, or null to follow the current hour. */
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [view, setView] = useState<ViewLevel>('precinct');
  const [colorMode, setColorMode] = useState<ColorMode>('change');
  const [levels, setLevels] = useState<OffenseLevel[]>([...OFFENSE_LEVELS]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [units, setUnits] = useStoredState('units', 'us', UNIT_OPTIONS);
  const [reportOpen, setReportOpen] = useState(false);
  const closeReport = useCallback(() => setReportOpen(false), []);
  const closeDetails = useCallback(() => setSelectedKey(null), []);

  // 3. Everything else is calculated from 1 and 2.
  const today = newYorkDate();
  const data = forecast.data;
  const days = useMemo(() => data?.days ?? [], [data]);
  const hours = useMemo(() => data?.hours ?? [], [data]);

  const nowIndex = currentHourIndex(hours.map((h) => h.timestamp));
  const pickedIndex = selectedTime ? hours.findIndex((h) => h.timestamp === selectedTime) : -1;
  const hourIndex = pickedIndex >= 0 ? pickedIndex : nowIndex;
  const hour = hours[hourIndex];
  const activeDay = hour ? Math.max(0, days.findIndex((d) => d.date === hour.date)) : 0;
  const day = days[activeDay];

  const precinctsAvailable = hours.length === 0 || hasPrecinctData(hours[0]);
  const activeView: ViewLevel = precinctsAvailable ? view : 'borough';

  const rowsByDay = useMemo(() => days.map((d) => buildAreaRows(d, activeView, levels)), [days, activeView, levels]);
  const rowsByHour = useMemo(() => hours.map((h) => buildAreaRows(h, activeView, levels)), [hours, activeView, levels]);
  const dayRows = useMemo(() => rowsByDay[activeDay] ?? [], [rowsByDay, activeDay]);
  const hourRows = useMemo(() => rowsByHour[hourIndex] ?? [], [rowsByHour, hourIndex]);
  const dayRowsByKey = useMemo(() => new Map(dayRows.map((r) => [r.key, r])), [dayRows]);
  const hourRowsByKey = useMemo(() => new Map(hourRows.map((r) => [r.key, r])), [hourRows]);
  const cityByDay = useMemo(() => days.map((d) => cityTotals(d, levels)), [days, levels]);
  const cityByHour = useMemo(() => hours.map((h) => cityTotals(h, levels)), [hours, levels]);

  // The colour scale covers all hours, so a colour means the same thing in every hour.
  // For changes it uses the 90th percentile, so a few tiny areas can't wash out the rest.
  const scale = useMemo(() => {
    const all = rowsByHour.flat();
    if (colorMode === 'count') return countScale(Math.max(0, ...all.map((r) => r.predicted)));
    const changes = all.flatMap((r) => (r.change === null ? [] : [Math.abs(r.change)]));
    return changeScale(niceChangeExtent(quantile(changes, 0.9)));
  }, [rowsByHour, colorMode]);

  const insights = useMemo(
    () => (data ? buildInsights(data, activeDay, activeView, levels, today) : []),
    [data, activeDay, activeView, levels, today],
  );

  const selectedRow = selectedKey ? (dayRowsByKey.get(selectedKey) ?? null) : null;
  const selectedHourRow = selectedKey ? (hourRowsByKey.get(selectedKey) ?? null) : null;
  const selectedSeries = selectedKey ? rowsByDay.map((r) => r.find((row) => row.key === selectedKey) ?? null) : null;

  const levelsText = levelsLabel(levels);
  const isDemo = API_MODE === 'mock';
  const stale = !forecast.error && data && isStale(data.generatedAt, STALE_AFTER_MS) ? data.generatedAt : null;
  const status = getDataStatus({
    isDemo,
    hasData: data !== null,
    hasError: forecast.error !== null,
    formatError: forecast.error?.kind === 'format',
    generatedAt: data?.generatedAt ?? null,
    lastSuccessAt: forecast.lastSuccessAt,
    staleAfterMs: STALE_AFTER_MS,
  });

  const selectHour = useCallback(
    (index: number) => {
      const h = hours[index];
      if (h) setSelectedTime(h.timestamp);
    },
    [hours],
  );
  const followNow = useCallback(() => setSelectedTime(null), []);

  /** Switching day keeps the time of day: Thursday 14:00 -> Friday 14:00. */
  function selectDay(index: number) {
    const target = days[index];
    if (!target) return;
    const inDay = hours.filter((h) => h.date === target.date);
    const clock = hour ? newYorkHour(new Date(hour.timestamp)) : 0;
    const same = inDay.find((h) => newYorkHour(new Date(h.timestamp)) === clock) ?? inDay[0];
    if (same) setSelectedTime(same.timestamp);
  }

  function changeView(next: ViewLevel) {
    setView(next);
    setSelectedKey(null); // precinct and borough keys are different
  }

  return (
    <div className="app">
      <Header
        status={status}
        nextRefreshAt={forecast.nextAttemptAt}
        refreshing={forecast.loading && data !== null}
        onRefresh={forecast.refresh}
        units={units}
        onUnitsChange={setUnits}
        onOpenReport={() => setReportOpen(true)}
      />

      <FilterBar
        days={days}
        today={today}
        activeDay={activeDay}
        onDayChange={selectDay}
        view={activeView}
        onViewChange={changeView}
        precinctsAvailable={precinctsAvailable}
        colorMode={colorMode}
        onColorModeChange={setColorMode}
        levels={levels}
        onLevelsChange={setLevels}
      />

      <StatusBanner
        error={forecast.error}
        hasData={data !== null}
        lastSuccessAt={forecast.lastSuccessAt}
        nextAttemptAt={forecast.nextAttemptAt}
        onRetry={forecast.refresh}
        staleSince={stale}
        isDemo={isDemo}
      />

      <main className="workspace">
        <section className="map-area" aria-label="Map of predicted crime">
          <div className="map-stage">
            <CrimeMap
              precincts={geo.precincts}
              boroughs={geo.boroughs}
              view={activeView}
              rowsByKey={hourRowsByKey}
              scale={scale}
              selectedKey={selectedKey}
              onSelect={setSelectedKey}
              timePhrase={hour ? hourPhrase(hour.timestamp, hour.date, today) : 'now'}
              levelsLabel={levelsText}
              paintKey={`${hour?.timestamp ?? ''}|${levels.join()}|${colorMode}|${selectedKey}|${data?.generatedAt ?? ''}`}
            />
            <MapLegend
              scale={scale}
              view={activeView}
              levelsLabel={levelsText}
              timeLabel={hour ? `${longDayLabel(hour.date, today)}, ${hourRange(hour.timestamp)}` : 'Now'}
            />
            {selectedRow && selectedSeries && (
              <AreaDetails
                row={selectedRow}
                hourRow={selectedHourRow}
                hourText={hour ? hourRange(hour.timestamp) : ''}
                series={selectedSeries}
                days={days}
                activeDay={activeDay}
                today={today}
                onSelectDay={selectDay}
                onClose={closeDetails}
              />
            )}
            {!data && !forecast.error && <div className="map-message">Loading the forecast…</div>}
            {geo.error && <div className="map-message map-message-error">{geo.error}</div>}
          </div>

          {hours.length > 0 && (
            <TimeSlider
              hours={hours}
              index={hourIndex}
              nowIndex={nowIndex}
              onChange={selectHour}
              onNow={followNow}
              cityByHour={cityByHour}
              today={today}
              levelsText={levelsText}
            />
          )}
        </section>

        <aside className="rail" aria-label="Forecast details">
          {data ? (
            <>
              <ForecastDays
                days={days}
                cityByDay={cityByDay}
                activeDay={activeDay}
                onSelectDay={selectDay}
                today={today}
                units={units}
                levelsText={levelsText}
              />
              <HourWeatherPanel hour={hour} focusBorough={selectedRow?.borough ?? null} today={today} units={units} />
              <InsightsPanel insights={insights} />
              <TrendPanel
                days={days}
                values={selectedSeries ?? cityByDay}
                scopeLabel={selectedRow ? selectedRow.name : 'Citywide'}
                activeDay={activeDay}
                today={today}
                levelsText={levelsText}
              />
              <AreaRanking
                rows={dayRows}
                view={activeView}
                selectedKey={selectedKey}
                onSelect={setSelectedKey}
                dayText={day ? longDayLabel(day.date, today) : 'Today'}
              />
            </>
          ) : (
            <div className="rail-empty">
              {forecast.error ? 'The forecast panels appear once the webserver answers.' : 'Loading the forecast…'}
            </div>
          )}
          <footer className="rail-footer">
            {data ? (
              <>
                Predictions made{' '}
                {new Date(data.generatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}. The
                page refreshes every {Math.round(REFRESH_INTERVAL_MS / 60_000)} minutes. Map times are New York time.
              </>
            ) : (
              'Waiting for data.'
            )}
          </footer>
        </aside>
      </main>

      {reportOpen && <ReportViewer isDemo={isDemo} onClose={closeReport} />}
    </div>
  );
}
