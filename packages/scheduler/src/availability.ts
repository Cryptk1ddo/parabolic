/**
 * Free time. Fixed events and user-approved placements are hard constraints:
 * nothing produced here can overlap them.
 */
import {
  MINUTE, addDays, atMinuteOfDay,
  type EngineSettings, type FixedEvent, type Instant, type Task,
} from '@parabolic/shared';

export interface Interval {
  start: Instant;
  end: Instant;
}

export interface Busy extends Interval {
  label: string;
  kind: 'event' | 'scheduled_task';
  refId: string;
}

export const minutesOf = (i: Interval) => Math.round((i.end - i.start) / MINUTE);

/** Remove every busy interval from a range. Result is sorted and contains no fragment shorter than `minMin`. */
export function subtract(range: Interval, busy: Interval[], minMin = 5): Interval[] {
  let out: Interval[] = [range];
  for (const b of busy) {
    const next: Interval[] = [];
    for (const r of out) {
      if (b.end <= r.start || b.start >= r.end) {
        next.push(r);
        continue;
      }
      if (b.start > r.start) next.push({ start: r.start, end: b.start });
      if (b.end < r.end) next.push({ start: b.end, end: r.end });
    }
    out = next;
  }
  return out.filter(r => r.end - r.start >= minMin * MINUTE).sort((a, b) => a.start - b.start);
}

/** Tasks the user has approved a time for, as busy blocks. */
export function scheduledBusy(tasks: Task[], excludeTaskId?: string): Busy[] {
  return tasks
    .filter(t => t.scheduledAt != null && t.status !== 'done' && t.status !== 'archived' && t.id !== excludeTaskId)
    .map(t => ({ start: t.scheduledAt!, end: t.scheduledAt! + t.estimateMin * MINUTE, label: t.title, kind: 'scheduled_task' as const, refId: t.id }));
}

export function eventBusy(events: FixedEvent[]): Busy[] {
  return events.map(e => ({ start: e.start, end: e.end, label: e.title, kind: 'event' as const, refId: e.id }));
}

export function allBusy(events: FixedEvent[], tasks: Task[], excludeTaskId?: string): Busy[] {
  return [...eventBusy(events), ...scheduledBusy(tasks, excludeTaskId)].sort((a, b) => a.start - b.start);
}

/** Working-hours bounds of the local day containing `day`. */
export function workdayBounds(day: Instant, s: EngineSettings): Interval {
  return { start: atMinuteOfDay(day, s.workdayStart, s.timeZone), end: atMinuteOfDay(day, s.workdayEnd, s.timeZone) };
}

/** Free intervals of the local day containing `day`, from `from` onwards. */
export function freeIntervals(
  day: Instant, from: Instant, events: FixedEvent[], tasks: Task[], s: EngineSettings, excludeTaskId?: string,
): Interval[] {
  const wd = workdayBounds(day, s);
  const start = Math.max(wd.start, from);
  if (wd.end <= start) return [];
  return subtract({ start, end: wd.end }, allBusy(events, tasks, excludeTaskId), s.minWindowMin);
}

export interface Window extends Interval {
  minutes: number;
  /** Title of the commitment that ends the window, if any. */
  until?: string;
  /** The event happening at `now`, if the user is in one. */
  current?: FixedEvent;
  /** The window starts after `now`. */
  later: boolean;
  /** No opening left today; this window is on the next day. */
  tomorrow: boolean;
}

/** The next usable opening at or after `now`. Looks one day ahead. */
export function nextWindow(now: Instant, events: FixedEvent[], tasks: Task[], s: EngineSettings, excludeTaskId?: string): Window | null {
  const current = events.find(e => now >= e.start && now < e.end);
  let tomorrow = false;
  let free = freeIntervals(now, now, events, tasks, s, excludeTaskId);
  if (!free.length) {
    const next = addDays(now, 1, s.timeZone);
    free = freeIntervals(next, next, events, tasks, s, excludeTaskId);
    tomorrow = true;
  }
  const w = free[0];
  if (!w) return null;
  const busy = allBusy(events, tasks, excludeTaskId);
  const ender = busy.find(b => Math.abs(b.start - w.end) < MINUTE);
  return { ...w, minutes: minutesOf(w), until: ender?.label, current, later: w.start > now + MINUTE, tomorrow };
}

/** True when no two intervals in the list overlap. */
export function isDisjoint(list: Interval[]): boolean {
  const s = [...list].sort((a, b) => a.start - b.start);
  for (let i = 1; i < s.length; i++) if (s[i]!.start < s[i - 1]!.end) return false;
  return true;
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}
