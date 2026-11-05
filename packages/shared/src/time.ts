/**
 * Time-zone-aware helpers built on Intl only (no dependencies).
 *
 * Rule for the whole codebase: store absolute instants (epoch ms, UTC) and
 * convert to wall-clock time only at the edges, with an explicit IANA zone.
 * Never call `new Date().getHours()` in domain code; it reads the machine's
 * zone, which is wrong on servers, in tests, and for travelling users.
 */
import type { Instant } from './types';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

export interface Wall {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number;
  second: number;
  weekday: number; // 0 = Sunday
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    formatter(timeZone);
    return true;
  } catch {
    return false;
  }
}

/**
 * `Intl` formatting is the slowest step in the engine, and startOfDay, addDays and dayDiff each call `toWall` several
 * times for the same few instants. A bounded cache per zone keeps the result exact and pure (same instant and zone,
 * same wall time) while the formatter runs once per instant. Results are shared, so they are read-only.
 */
const WALL_CACHE_MAX = 20_000;
const walls = new Map<string, Map<number, Readonly<Wall>>>();

export function toWall(t: Instant, timeZone: string): Readonly<Wall> {
  let byT = walls.get(timeZone);
  if (!byT) { byT = new Map(); walls.set(timeZone, byT); }
  const hit = byT.get(t);
  if (hit) return hit;
  const w = Object.freeze(computeWall(t, timeZone));
  if (byT.size >= WALL_CACHE_MAX) byT.clear();
  byT.set(t, w);
  return w;
}

function computeWall(t: Instant, timeZone: string): Wall {
  const parts = formatter(timeZone).formatToParts(new Date(t));
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '0';
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')) % 24,
    minute: Number(get('minute')),
    second: Number(get('second')),
    weekday: WEEKDAYS[get('weekday')] ?? 0,
  };
}

/** Offset of the zone from UTC at instant t, in minutes (Rome in winter: +60). */
export function offsetMinutes(t: Instant, timeZone: string): number {
  const w = toWall(t, timeZone);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return Math.round((asUtc - Math.floor(t / 1000) * 1000) / MINUTE);
}

/**
 * Instant for a wall-clock time in a zone. Wall times that do not exist
 * (spring-forward gap) resolve to the instant just after the gap; ambiguous
 * wall times (fall-back overlap) resolve to the first occurrence.
 */
export function fromWall(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): Instant {
  const naive = Date.UTC(year, month - 1, day, hour, minute);
  const o1 = offsetMinutes(naive - 12 * HOUR, timeZone); // before any same-day transition
  const o2 = offsetMinutes(naive + 12 * HOUR, timeZone); // after it
  const c1 = naive - o1 * MINUTE;
  const c2 = naive - o2 * MINUTE;
  const ok = (c: Instant) => {
    const w = toWall(c, timeZone);
    return w.year === year && w.month === month && w.day === day && w.hour === hour && w.minute === minute;
  };
  if (ok(c1)) return c1; // first occurrence wins in an overlap
  if (ok(c2)) return c2;
  return Math.max(c1, c2); // inside a gap: jump past it
}

/** Local midnight of the calendar day containing t. */
export function startOfDay(t: Instant, timeZone: string): Instant {
  const w = toWall(t, timeZone);
  return fromWall(w.year, w.month, w.day, 0, 0, timeZone);
}

/** Local midnight `n` calendar days after the day containing t. Correct across DST. */
export function addDays(t: Instant, n: number, timeZone: string): Instant {
  const w = toWall(t, timeZone);
  const d = new Date(Date.UTC(w.year, w.month - 1, w.day + n));
  return fromWall(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 0, 0, timeZone);
}

/** Instant at `minutes` after local midnight of the day containing t (wall-clock, not elapsed). */
export function atMinuteOfDay(t: Instant, minutes: number, timeZone: string): Instant {
  const w = toWall(t, timeZone);
  const clamped = Math.max(0, Math.min(24 * 60 - 1, Math.round(minutes)));
  return fromWall(w.year, w.month, w.day, Math.floor(clamped / 60), clamped % 60, timeZone);
}

/** Wall-clock minutes since local midnight. */
export function minuteOfDay(t: Instant, timeZone: string): number {
  const w = toWall(t, timeZone);
  return w.hour * 60 + w.minute;
}

/** Calendar-day difference between the days containing a and b (b - a), in the zone. */
export function dayDiff(a: Instant, b: Instant, timeZone: string): number {
  const wa = toWall(a, timeZone);
  const wb = toWall(b, timeZone);
  return Math.round((Date.UTC(wb.year, wb.month - 1, wb.day) - Date.UTC(wa.year, wa.month - 1, wa.day)) / (24 * HOUR));
}

export const pad2 = (n: number) => String(n).padStart(2, '0');

/** The local calendar date as 'YYYY-MM-DD'. Stays the same name for that date whatever zone the phone is in later. */
export function dateKey(t: Instant, timeZone: string): string {
  const w = toWall(t, timeZone);
  return `${String(w.year).padStart(4, '0')}-${pad2(w.month)}-${pad2(w.day)}`;
}

export function formatHM(t: Instant, timeZone: string): string {
  const w = toWall(t, timeZone);
  return `${pad2(w.hour)}:${pad2(w.minute)}`;
}

export function formatDuration(minutes: number): string {
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}h ${pad2(r)}m` : `${h}h`;
}

export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** "Overdue", "Today 14:30", "Tomorrow", "Fri", or "12 Nov". */
export function formatDeadline(deadline: Instant, now: Instant, timeZone: string): string {
  const dd = dayDiff(now, deadline, timeZone);
  if (deadline < now) return 'Overdue';
  if (dd === 0) return `Today ${formatHM(deadline, timeZone)}`;
  if (dd === 1) return 'Tomorrow';
  const w = toWall(deadline, timeZone);
  if (dd < 7) return WEEKDAY_SHORT[w.weekday] ?? '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${w.day} ${months[w.month - 1]}`;
}
