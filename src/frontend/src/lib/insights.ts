import type { DayForecast, Forecast, OffenseLevel } from '../api/types';
import { buildAreaRows, changeByLevel, cityTotals, type ViewLevel } from './aggregate';
import { addDays, dayPhrase, hourLabel, weekdayName } from './dates';
import * as fmt from './format';
import { boroughName } from './geo';
import { LEVEL_LABELS } from './labels';

/**
 * "Key insights": short sentences generated from the forecast, so planners
 * don't have to read the map pixel by pixel. Pure functions, easy to change.
 */
export interface Insight {
  tone: 'up' | 'down' | 'neutral';
  text: string;
}


const toneOf = (change: number | null): Insight['tone'] =>
  change === null || Math.abs(change) < 0.005 ? 'neutral' : change > 0 ? 'up' : 'down';

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Today", "Tomorrow" or "Friday" */
function dayName(date: string, today: string): string {
  if (date === today) return 'Today';
  if (date === addDays(today, 1)) return 'Tomorrow';
  return weekdayName(date);
}

/** Same, but for the middle of a sentence: "today", "tomorrow", "Friday" */
function dayNameInSentence(date: string, today: string): string {
  const name = dayName(date, today);
  return name === 'Today' || name === 'Tomorrow' ? name.toLowerCase() : name;
}

function countWord(n: number): string {
  return ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'][n] ?? String(n);
}

/** Explains a day's number by how its weather differs from the other days. */
function weatherReason(day: DayForecast, days: DayForecast[], direction: 'up' | 'down'): string {
  const others = days.filter((d) => d !== day);
  if (others.length === 0) return '';
  const w = day.weather;
  const n = countWord(days.length);
  if (direction === 'up') {
    if (others.every((o) => w.tempMax >= o.weather.tempMax + 1.5)) return `, the warmest of the ${n} days`;
    if (w.precipitationSum < 0.5 && others.some((o) => o.weather.precipitationSum >= 2)) return ', when it stays dry';
    return '';
  }
  if ((w.snowfallSum ?? 0) > 0.2) return ', when snow is expected';
  if (w.precipitationSum >= 2 && others.every((o) => w.precipitationSum >= o.weather.precipitationSum + 1)) {
    return ', the wettest of the days';
  }
  if (others.every((o) => w.tempMax <= o.weather.tempMax - 1.5)) return `, the coldest of the ${n} days`;
  return '';
}

/** Which forecast day stands out citywide. */
export function periodInsight(forecast: Forecast, levels: readonly OffenseLevel[], today: string): Insight {
  const days = forecast.days;
  const totals = days.map((d) => cityTotals(d, levels));
  if (days.length === 1) {
    return {
      tone: toneOf(totals[0].change),
      text: `Citywide, crime ${dayPhrase(days[0].date, today)} is expected to be ${fmt.describeChange(totals[0].change)}.`,
    };
  }
  const changes = totals.map((t) => t.change ?? 0);
  const busiest = changes.indexOf(Math.max(...changes));
  const quietest = changes.indexOf(Math.min(...changes));
  if (changes[busiest] > 0.02) {
    const d = days[busiest];
    return {
      tone: 'up',
      text: `${dayName(d.date, today)} looks busiest: ${Math.round(changes[busiest] * 100)}% more crimes than usual citywide${weatherReason(d, days, 'up')}.`,
    };
  }
  const d = days[quietest];
  return {
    tone: toneOf(changes[quietest]),
    text: `None of the ${countWord(days.length)} days is clearly above usual. The quietest is ${dayNameInSentence(d.date, today)} (${fmt.percentChange(changes[quietest])})${weatherReason(d, days, 'down')}.`,
  };
}

/** Which boroughs are furthest above usual on one day. */
export function boroughInsight(day: DayForecast, levels: readonly OffenseLevel[], today: string): Insight {
  const when = dayPhrase(day.date, today);
  const boroughs = buildAreaRows(day, 'borough', levels).sort((a, b) => (b.change ?? -1) - (a.change ?? -1));
  const risers = boroughs.filter((b) => (b.change ?? 0) > 0.03).slice(0, 2);
  if (risers.length === 0) return { tone: 'neutral', text: `${capitalize(when)}, no borough is clearly above its usual level.` };
  const list = risers.map((b) => `${b.name} (${fmt.percentChange(b.change)})`).join(' and ');
  return { tone: 'up', text: `${capitalize(when)}, ${list} ${risers.length > 1 ? 'are' : 'is'} furthest above usual.` };
}

/** The hour of the day where citywide crime is furthest above usual. */
export function peakHourInsight(forecast: Forecast, day: DayForecast, levels: readonly OffenseLevel[], today: string): Insight | null {
  const hours = forecast.hours.filter((h) => h.date === day.date);
  let best: { timestamp: string; change: number } | null = null;
  for (const hour of hours) {
    const change = cityTotals(hour, levels).change;
    if (change !== null && (best === null || change > best.change)) best = { timestamp: hour.timestamp, change };
  }
  if (!best || best.change < 0.03) return null;
  return {
    tone: 'up',
    text: `${capitalize(dayPhrase(day.date, today))}, crime is furthest above usual around ${hourLabel(best.timestamp)} (${fmt.percentChange(best.change)} citywide).`,
  };
}

/** All insights for the selected day, view and offense levels (at most five). */
export function buildInsights(
  forecast: Forecast,
  dayIndex: number,
  view: ViewLevel,
  levels: readonly OffenseLevel[],
  today: string,
): Insight[] {
  const days = forecast.days;
  const day = days[dayIndex];
  if (!day) return [];
  const insights: Insight[] = [];
  const when = dayPhrase(day.date, today);

  // 1. Which day stands out citywide? 2. Which boroughs on the selected day?
  insights.push(periodInsight(forecast, levels, today));
  insights.push(boroughInsight(day, levels, today));

  // 3. Which hour of the selected day stands out?
  const peak = peakHourInsight(forecast, day, levels, today);
  if (peak) insights.push(peak);

  // 4. Where is the most crime expected, and 5. where is the biggest jump?
  const rows = buildAreaRows(day, view, levels);
  const top = [...rows].sort((a, b) => b.predicted - a.predicted)[0];
  if (top) {
    const where = top.precinct === null ? top.name : `The ${top.name} (${boroughName(top.borough)})`;
    insights.push({
      tone: toneOf(top.change),
      text: `${where} expects the most crimes ${when}: about ${fmt.count(top.predicted)}, ${fmt.describeChange(top.change)}.`,
    });
  }
  if (view === 'precinct') {
    const jump = [...rows].sort((a, b) => b.predicted - b.usual - (a.predicted - a.usual))[0];
    if (jump && jump.key !== top?.key && jump.predicted - jump.usual >= 1) {
      insights.push({
        tone: 'up',
        text: `The biggest jump is in the ${jump.name} (${boroughName(jump.borough)}): ${fmt.count(jump.predicted - jump.usual)} more crimes than usual.`,
      });
    }
  }

  // 6. Do the offense levels move differently?
  const byLevel = changeByLevel(day);
  const ranked = (Object.entries(byLevel) as [OffenseLevel, number | null][])
    .filter((e): e is [OffenseLevel, number] => e[1] !== null)
    .sort((a, b) => b[1] - a[1]);
  if (ranked.length >= 2) {
    const [maxLevel, maxChange] = ranked[0];
    const [minLevel, minChange] = ranked[ranked.length - 1];
    if (maxChange - minChange >= 0.08) {
      insights.push(
        maxChange > 0
          ? { tone: 'up', text: `${LEVEL_LABELS[maxLevel]} show the biggest rise ${when} (${fmt.percentChange(maxChange)}), ${LEVEL_LABELS[minLevel].toLowerCase()} the smallest (${fmt.percentChange(minChange)}).` }
          : { tone: 'down', text: `${LEVEL_LABELS[minLevel]} drop the most ${when} (${fmt.percentChange(minChange)}).` },
      );
    }
  }

  return insights.slice(0, 5);
}
