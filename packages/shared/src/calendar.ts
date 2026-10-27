/**
 * Month grids for calendar widgets. Weeks start on Monday (ISO-8601).
 * Every cell is the local midnight of its day in the given zone, so grids stay
 * correct across DST changes.
 */
import { addDays, fromWall, startOfDay, toWall } from './time';
import type { Instant } from './types';

export interface DayCell {
  day: Instant;
  date: number;
  /** 0 = Monday … 6 = Sunday */
  column: number;
  inMonth: boolean;
}

export interface MonthGrid {
  year: number;
  month: number; // 1-12
  weeks: DayCell[][];
}

export const WEEKDAY_LETTERS_MON = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const;
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;

/** Monday-based column of the day containing t. */
export function mondayColumn(t: Instant, timeZone: string): number {
  return (toWall(t, timeZone).weekday + 6) % 7;
}

export function monthGrid(t: Instant, timeZone: string): MonthGrid {
  const w = toWall(t, timeZone);
  const first = fromWall(w.year, w.month, 1, 0, 0, timeZone);
  const daysInMonth = new Date(Date.UTC(w.year, w.month, 0)).getUTCDate();
  const lead = mondayColumn(first, timeZone);
  const rows = Math.ceil((lead + daysInMonth) / 7);
  const start = addDays(first, -lead, timeZone);
  const weeks: DayCell[][] = [];
  for (let r = 0; r < rows; r++) {
    const week: DayCell[] = [];
    for (let c = 0; c < 7; c++) {
      const day = addDays(start, r * 7 + c, timeZone);
      const dw = toWall(day, timeZone);
      week.push({ day, date: dw.day, column: c, inMonth: dw.month === w.month && dw.year === w.year });
    }
    weeks.push(week);
  }
  return { year: w.year, month: w.month, weeks };
}

/** Local midnight of the same day of the month, n months away. Clamps to the month's last day (31 Jan + 1 month = 28 Feb). */
export function addMonths(t: Instant, n: number, timeZone: string): Instant {
  const w = toWall(t, timeZone);
  const idx = w.year * 12 + (w.month - 1) + n;
  const year = Math.floor(idx / 12);
  const month = (idx % 12 + 12) % 12 + 1;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return fromWall(year, month, Math.min(w.day, daysInMonth), 0, 0, timeZone);
}

/** Row of the grid that contains t, or 0 when t is outside the grid. */
export function rowOf(grid: MonthGrid, t: Instant, timeZone: string): number {
  const d = startOfDay(t, timeZone);
  const i = grid.weeks.findIndex(w => w.some(c => c.day === d));
  return i < 0 ? 0 : i;
}
