/** When a repeating task comes back. Local days in an explicit zone, so a clock change never shifts the day. */
import { addDays, startOfDay, toWall } from './time';
import type { Instant, Repeat } from './types';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

/** The start of the first local day after the day of `after` that the rule falls on. */
export function nextOccurrence(rule: Repeat, after: Instant, timeZone: string): Instant {
  let day = startOfDay(after, timeZone);
  for (let i = 0; i < 8; i++) {
    day = addDays(day, 1, timeZone);
    const wd = toWall(day, timeZone).weekday;
    if (rule.every === 'day') return day;
    if (rule.every === 'weekday' && wd >= 1 && wd <= 5) return day;
    if (rule.every === 'week' && wd === (rule.weekday ?? wd)) return day;
  }
  return day; // unreachable: every rule matches within a week
}

/** "every day", "every weekday", "every Monday". */
export function repeatLabel(rule: Repeat): string {
  if (rule.every === 'day') return 'every day';
  if (rule.every === 'weekday') return 'every weekday';
  return `every ${WEEKDAYS[rule.weekday ?? 1]}`;
}
