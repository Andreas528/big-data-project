import { useCallback, useMemo, useState } from 'react';
import { fetchCorrelations, fetchForecast } from './api/client';
import { OFFENSE_LEVELS, type OffenseLevel } from './api/types';
import { AreaDetails } from './components/AreaDetails';
import { AreaRanking } from './components/AreaRanking';
import { CorrelationsPanel } from './components/CorrelationsPanel';
import { CrimeMap } from './components/CrimeMap';
import { FilterBar } from './components/FilterBar';
import { ForecastDays } from './components/ForecastDays';
import { Header } from './components/Header';
import { InsightsPanel } from './components/InsightsPanel';
import { LiveWeatherPanel } from './components/LiveWeatherPanel';
import { MapLegend } from './components/MapLegend';
import { ReportView } from './components/ReportView';
import { StatusBanner } from './components/StatusBanner';
import { TrendPanel } from './components/TrendPanel';
import {
  API_MODE,
  CORRELATIONS_REFRESH_MS,
  REFRESH_INTERVAL_MS,
  RETRY_INTERVAL_MS,
  STALE_AFTER_MS,
} from './config';
import { useGeoData } from './hooks/useGeoData';
import { usePolling } from './hooks/usePolling';
import { useStoredState } from './hooks/useStoredState';
import { buildAreaRows, cityTotals, hasPrecinctData, type ViewLevel } from './lib/aggregate';
import { changeScale, countScale, niceChangeExtent, type ColorMode } from './lib/colors';
import { dayPhrase, longDayLabel, newYorkDate } from './lib/dates';
import { UNIT_OPTIONS } from './lib/format';
import { buildInsights } from './lib/insights';
import { levelsLabel } from './lib/labels';
import { getDataStatus, isStale } from './lib/status';

/**
 * The whole dashboard. App keeps the state (what is selected) and passes data
 * down to the components, which only display it. Data flows one way:
 *
 *   webserver -> usePolling -> App (filters, selection) -> components
 */
export default function App() {
  // 1. Data, fetched now and refreshed automatically (NF1: every 5 minutes).
  const forecast = usePolling(fetchForecast, REFRESH_INTERVAL_MS, RETRY_INTERVAL_MS);
  const correlations = usePolling(fetchCorrelations, CORRELATIONS_REFRESH_MS, 2 * 60 * 1000);
  const geo = useGeoData();

  // 2. What the person has chosen.
  const [dayIndex, setDayIndex] = useState(0);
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
  const sorted = useMemo(
    () => (data ? { ...data, days: [...data.days].sort((a, b) => a.date.localeCompare(b.date)) } : null),
    [data],
  );
  const days = useMemo(() => sorted?.days ?? [], [sorted]);
  const activeDay = Math.min(dayIndex, Math.max(0, days.length - 1));
  const day = days[activeDay];
  const precinctsAvailable = days.length === 0 || hasPrecinctData(days[0]);
  const activeView: ViewLevel = precinctsAvailable ? view : 'borough';

  const rowsByDay = useMemo(() => days.map((d) => buildAreaRows(d, activeView, levels)), [days, activeView, levels]);
  const rows = useMemo(() => rowsByDay[activeDay] ?? [], [rowsByDay, activeDay]);
  const rowsByKey = useMemo(() => new Map(rows.map((r) => [r.key, r])), [rows]);
  const cityByDay = useMemo(() => days.map((d) => cityTotals(d, levels)), [days, levels]);

  // The colour scale covers all days, so the same colour means the same thing on every day.
  const scale = useMemo(() => {
    const all = rowsByDay.flat();
    return colorMode === 'count'
      ? countScale(Math.max(0, ...all.map((r) => r.predicted)))
      : changeScale(niceChangeExtent(Math.max(0, ...all.map((r) => Math.abs(r.change ?? 0)))));
  }, [rowsByDay, colorMode]);

  const insights = useMemo(
    () => (sorted ? buildInsights(sorted, activeDay, activeView, levels, today) : []),
    [sorted, activeDay, activeView, levels, today],
  );

  const selectedRow = selectedKey ? (rowsByKey.get(selectedKey) ?? null) : null;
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
        reportDisabled={!sorted}
      />

      <FilterBar
        days={days}
        today={today}
        activeDay={activeDay}
        onDayChange={setDayIndex}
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
          <CrimeMap
            precincts={geo.precincts}
            boroughs={geo.boroughs}
            view={activeView}
            rowsByKey={rowsByKey}
            scale={scale}
            selectedKey={selectedKey}
            onSelect={setSelectedKey}
            dayPhrase={day ? dayPhrase(day.date, today) : 'today'}
            levelsLabel={levelsText}
            paintKey={`${activeDay}|${levels.join()}|${colorMode}|${selectedKey}|${data?.generatedAt ?? ''}`}
          />
          <MapLegend
            scale={scale}
            view={activeView}
            levelsLabel={levelsText}
            dayLabel={day ? longDayLabel(day.date, today) : 'Today'}
          />
          {selectedRow && selectedSeries && (
            <AreaDetails
              row={selectedRow}
              series={selectedSeries}
              days={days}
              activeDay={activeDay}
              today={today}
              onSelectDay={setDayIndex}
              onClose={closeDetails}
            />
          )}
          {!data && !forecast.error && <div className="map-message">Loading the forecast…</div>}
          {geo.error && <div className="map-message map-message-error">{geo.error}</div>}
        </section>

        <aside className="rail" aria-label="Forecast details">
          {sorted ? (
            <>
              <ForecastDays
                days={days}
                cityByDay={cityByDay}
                activeDay={activeDay}
                onSelectDay={setDayIndex}
                today={today}
                units={units}
                levelsText={levelsText}
              />
              <LiveWeatherPanel live={sorted.liveWeather} units={units} />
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
                rows={rows}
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
          <CorrelationsPanel state={correlations} />
          <footer className="rail-footer">
            {data ? (
              <>
                Predictions made {new Date(data.generatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.
                {data.modelVersion && ` Model: ${data.modelVersion}.`} The page refreshes every{' '}
                {Math.round(REFRESH_INTERVAL_MS / 60_000)} minutes.
              </>
            ) : (
              'Waiting for data.'
            )}
          </footer>
        </aside>
      </main>

      {reportOpen && sorted && (
        <ReportView
          forecast={sorted}
          correlations={correlations.data}
          today={today}
          units={units}
          isDemo={isDemo}
          onClose={closeReport}
        />
      )}
    </div>
  );
}
