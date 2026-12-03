/**
 * Date helpers. Forecast dates are plain "YYYY-MM-DD" strings in New York
 * time, so "today" means today in New York, wherever the viewer is.
 */

function newYorkParts(date: Date): Record<string, string> {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(parts.map((p) => [p.type, p.value]));
}

/** Today's date in New York, e.g. "2026-12-02". */
export function newYorkDate(now: Date = new Date()): string {
  const p = newYorkParts(now);
  return `${p.year}-${p.month}-${p.day}`;
}

/** The current hour (0-23) in New York. */
export function newYorkHour(now: Date = new Date()): number {
  return Number(newYorkParts(now).hour) % 24;
}

function toUtc(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** addDays("2026-12-31", 1) -> "2027-01-01" */
export function addDays(date: string, days: number): string {
  const t = toUtc(date);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}

/** 0 = Sunday ... 6 = Saturday */
export function weekdayIndex(date: string): number {
  return toUtc(date).getUTCDay();
}

/** 1 = January 1st */
export function dayOfYear(date: string): number {
  const t = toUtc(date);
  return Math.round((t.getTime() - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86_400_000) + 1;
}

const weekdayLong = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' });
const weekdayShort = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });
const monthDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** "Wednesday" */
export function weekdayName(date: string): string {
  return weekdayLong.format(toUtc(date));
}

/** "Dec 2" */
export function shortDate(date: string): string {
  return monthDay.format(toUtc(date));
}

/** "Today", "Tomorrow" or "Fri" */
export function dayLabel(date: string, today: string): string {
  if (date === today) return 'Today';
  if (date === addDays(today, 1)) return 'Tomorrow';
  return weekdayShort.format(toUtc(date));
}

/** "Today (Wednesday)", "Tomorrow (Thursday)" or "Friday" */
export function longDayLabel(date: string, today: string): string {
  const short = dayLabel(date, today);
  return short === 'Today' || short === 'Tomorrow' ? `${short} (${weekdayName(date)})` : weekdayName(date);
}

/** For use inside sentences: "today", "tomorrow", "on Friday" */
export function dayPhrase(date: string, today: string): string {
  if (date === today) return 'today';
  if (date === addDays(today, 1)) return 'tomorrow';
  return `on ${weekdayName(date)}`;
}

/** Clock time in the viewer's own locale and time zone, e.g. "17:31" or "5:31 PM". */
export function clockTime(value: Date | string): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

/** Minutes between a timestamp and now. */
export function minutesSince(value: Date | string, now: Date = new Date()): number {
  const d = typeof value === 'string' ? new Date(value) : value;
  return (now.getTime() - d.getTime()) / 60_000;
}

/** "just now", "4 min ago", "3 h ago" */
export function timeAgo(value: Date | string, now: Date = new Date()): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  const minutes = Math.round((now.getTime() - d.getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}
