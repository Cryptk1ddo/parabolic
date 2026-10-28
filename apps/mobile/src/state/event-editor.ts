/** The event editor's rules. Pure: a draft in, a decision or a number out. */
import { MINUTE, addDays, atMinuteOfDay, minuteOfDay, startOfDay, type EngineSettings, type EventKind, type FixedEvent, type Instant, type Task } from '@parabolic/shared';
import { scheduledBusy } from '@parabolic/scheduler';

export const DEFAULT_EVENT_MIN = 60;
const MIN_EVENT_MIN = 5;

export interface EventDraft {
  title: string;
  notes: string;
  start: Instant;
  end: Instant;
  kind: EventKind;
}

/** A new event starts where the person tapped, or at the next quarter hour, and lasts an hour. */
export function newDraft(a: { at?: Instant; now: Instant }): EventDraft {
  const quarter = 15 * MINUTE;
  const start = a.at ?? Math.ceil(a.now / quarter) * quarter;
  return { title: '', notes: '', start, end: start + DEFAULT_EVENT_MIN * MINUTE, kind: 'other' };
}

export const draftOf = (e: FixedEvent): EventDraft => ({ title: e.title, notes: e.detail ?? '', start: e.start, end: e.end, kind: e.kind });

/** Moves the start and keeps the length, as calendars do. */
export const moveStart = (d: EventDraft, start: Instant): EventDraft => ({ ...d, start, end: start + (d.end - d.start) });

/** Sets the end; it can never be at or before the start. */
export const withEnd = (d: EventDraft, end: Instant): EventDraft => ({ ...d, end: Math.max(end, d.start + MIN_EVENT_MIN * MINUTE) });

/** `instant`'s day with the wall-clock time of day `minutes`. */
export const atTimeOfDay = (instant: Instant, minutes: number, tz: string): Instant => atMinuteOfDay(startOfDay(instant, tz), minutes, tz);

/** `instant`'s wall-clock time on another day. */
export const onDay = (instant: Instant, day: Instant, tz: string): Instant => atMinuteOfDay(startOfDay(day, tz), minuteOfDay(instant, tz), tz);

/** Titles are optional, as in every calendar; an empty one saves as "New event". */
export function eventFromDraft(d: EventDraft, id: string): FixedEvent {
  return { id, title: d.title.trim() || 'New event', detail: d.notes.trim() || undefined, start: d.start, end: d.end, source: 'parabolic', kind: d.kind };
}

export interface DraftConflicts {
  /** Other fixed events it overlaps. Allowed: calendars overlap, and both stay where they are. */
  events: string[];
  /** Tasks the person already approved a time for in that window. Not allowed until one of them moves. */
  tasks: string[];
}

export function draftConflicts(d: EventDraft, events: FixedEvent[], tasks: Task[], ignoreId?: string): DraftConflicts {
  const hit = (s: Instant, e: Instant) => s < d.end && e > d.start;
  return {
    events: events.filter(e => e.id !== ignoreId && hit(e.start, e.end)).map(e => e.title),
    tasks: scheduledBusy(tasks).filter(b => hit(b.start, b.end)).map(b => b.label),
  };
}

export interface StripBlock { kind: 'event' | 'task' | 'draft'; start: Instant; end: Instant; label: string }

/** The day's fixed events and approved tasks plus the draft, clipped to the day, for the strip under the form. */
export function stripBlocks(a: { day: Instant; tz: string; draft: EventDraft; events: FixedEvent[]; tasks: Task[]; ignoreId?: string }): StripBlock[] {
  const d0 = startOfDay(a.day, a.tz);
  const d1 = addDays(d0, 1, a.tz);
  const clip = (kind: StripBlock['kind'], start: Instant, end: Instant, label: string): StripBlock | null => (end > d0 && start < d1 ? { kind, start: Math.max(start, d0), end: Math.min(end, d1), label } : null);
  return [
    ...a.events.filter(e => e.id !== a.ignoreId).map(e => clip('event', e.start, e.end, e.title)),
    ...scheduledBusy(a.tasks).map(b => clip('task', b.start, b.end, b.label)),
    clip('draft', a.draft.start, a.draft.end, a.draft.title.trim() || 'New event'),
  ].filter((b): b is StripBlock => b != null).sort((x, y) => x.start - y.start);
}

/**
 * Free minutes just before the draft: from the end of the last other item before it (or the start of the workday,
 * or now, whichever is latest) to its start. Zero when something touches it.
 */
export function freeBefore(a: { draft: EventDraft; blocks: StripBlock[]; settings: EngineSettings; now: Instant }): number {
  const d0 = startOfDay(a.draft.start, a.settings.timeZone);
  const floor = Math.max(atMinuteOfDay(d0, a.settings.workdayStart, a.settings.timeZone), startOfDay(a.now, a.settings.timeZone) === d0 ? a.now : 0);
  const prevEnd = a.blocks.filter(b => b.kind !== 'draft' && b.end <= a.draft.start).reduce((m, b) => Math.max(m, b.end), floor);
  return Math.max(0, Math.round((a.draft.start - Math.max(prevEnd, floor)) / MINUTE));
}
