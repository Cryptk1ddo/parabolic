/**
 * Manual placement: where a task the user times by hand can go. Fixed events and tasks
 * already placed at a time are hard constraints, so a conflict is reported rather than overlapped.
 */
import { MINUTE, addDays, type EngineSettings, type FixedEvent, type Instant, type Task } from '@parabolic/shared';
import { allBusy, freeIntervals, overlaps, type Busy, type Interval } from './availability';

const GRID = 5 * MINUTE;
const ceilToGrid = (t: Instant) => Math.ceil(t / GRID) * GRID;

/** Fixed events and placed tasks that a task of `minutes` starting at `start` would overlap. */
export function placementConflicts(start: Instant, minutes: number, events: FixedEvent[], tasks: Task[], excludeTaskId?: string): Busy[] {
  const iv: Interval = { start, end: start + minutes * MINUTE };
  return allBusy(events, tasks, excludeTaskId).filter(b => overlaps(iv, b));
}

/**
 * The free slots of `minutes` closest to `near`, inside working hours, never before `notBefore`.
 * Slots start on a 5-minute grid, either at `near` (when it falls inside free time) or where free time begins.
 */
export function nearestSlots(
  near: Instant, minutes: number, events: FixedEvent[], tasks: Task[], settings: EngineSettings, notBefore: Instant,
  opts: { count?: number; days?: number; excludeTaskId?: string } = {},
): Interval[] {
  const { count = 3, days = 3, excludeTaskId } = opts;
  const need = minutes * MINUTE;
  const found = new Map<Instant, Interval>();
  for (let d = 0; d < days; d++) {
    const day = addDays(near, d, settings.timeZone);
    for (const free of freeIntervals(day, notBefore, events, tasks, settings, excludeTaskId)) {
      const first = ceilToGrid(free.start);
      const tryStart = (s: Instant) => { if (s >= first && s + need <= free.end) found.set(s, { start: s, end: s + need }); };
      tryStart(first);
      tryStart(ceilToGrid(near));
      tryStart(free.end - need - ((free.end - need) % GRID)); // flush against the end of the opening
    }
  }
  return [...found.values()].sort((a, b) => Math.abs(a.start - near) - Math.abs(b.start - near) || a.start - b.start).slice(0, count);
}
