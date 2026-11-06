/**
 * Device calendar events as `FixedEvent`s. Pure. Parabolic only reads the calendar: these events are protected time
 * the planner works around, never something it moves (AGENTS.md rule 3).
 */
import { addDays, addMonths, fromWall, startOfDay, toWall, type EventKind, type FixedEvent, type Id, type Instant } from '@parabolic/shared';

/** The fields we read from expo-calendar's event; nothing else is kept. */
export interface DeviceEvent {
  id: string;
  calendarId: string;
  title: string;
  startDate: string | Date;
  endDate: string | Date;
  allDay: boolean;
  status?: string;
  /** 'busy', 'free', 'tentative'; only a busy all-day event blocks the day. */
  availability?: string;
  location?: string | null;
}

/** Days of calendar history read: as many as the health window, so the links between sleep and work can use them. */
export const CALENDAR_DAYS_BACK = 60;

/**
 * 60 days back (for Insights) and up to the end of next quarter, so the Quarter view sees every event in this one and
 * the next. Calendar data is not stored.
 */
export function readWindow(now: Instant, tz: string): { start: Instant; end: Instant } {
  const today = startOfDay(now, tz);
  const w = toWall(today, tz);
  const quarter = fromWall(w.year, w.month - ((w.month - 1) % 3), 1, 0, 0, tz);
  return { start: addDays(today, -CALENDAR_DAYS_BACK, tz), end: addMonths(quarter, 6, tz) };
}

/**
 * The first day a connected calendar was read for, or null when none is connected or its latest read did not work. Days before it are unknown, not empty,
 * so the links between sleep and work do not count them as "no late meeting".
 */
export function calendarKnownFrom(a: { calendarIds: Id[] | null; calendarLoadedAt: Instant | null; now: Instant; tz: string }): Instant | null {
  const connected = a.calendarIds != null && a.calendarIds.length > 0 && a.calendarLoadedAt != null;
  return connected ? readWindow(a.now, a.tz).start : null;
}

const MEETING = /\b(meet(ing)?|call|sync|stand-?up|1:1|one[- ]on[- ]one|interview|review|demo|retro|workshop|catch[- ]?up|zoom|teams|webinar)\b/i;
const TRAINING = /\b(gym|run|running|workout|training|yoga|swim|swimming|cycling|ride|pilates|climb(ing)?|crossfit|football|tennis)\b/i;

/** A guess from the title, used only for meeting load and colour; it never changes when the event is. */
export function eventKind(title: string): EventKind {
  if (TRAINING.test(title)) return 'training';
  if (MEETING.test(title)) return 'meeting';
  return 'other';
}

/**
 * The local days an all-day event covers. Android stores all-day events at UTC midnight, so the calendar date is read
 * from the UTC fields and placed at local midnight in `tz`; the end is exclusive (the next day's midnight).
 */
export function allDaySpan(startDate: string | Date, endDate: string | Date, tz: string): { start: Instant; end: Instant } | null {
  const s = new Date(startDate), e = new Date(endDate);
  if (!Number.isFinite(s.getTime()) || !Number.isFinite(e.getTime())) return null;
  const start = fromWall(s.getUTCFullYear(), s.getUTCMonth() + 1, s.getUTCDate(), 0, 0, tz);
  const atMidnight = e.getUTCHours() === 0 && e.getUTCMinutes() === 0;
  let end = fromWall(e.getUTCFullYear(), e.getUTCMonth() + 1, e.getUTCDate(), 0, 0, tz);
  // An inclusive end (23:59 of the last day) or a zero-length one still covers that last day.
  if (!atMidnight || end <= start) end = addDays(end, 1, tz);
  return end > start ? { start, end } : null;
}

/**
 * One device event as protected time, or null when it should not block the day: cancelled events, events with no
 * real length, and all-day events that are not marked busy (birthdays, holidays). A busy all-day event (out of office,
 * a trip) blocks each local day it covers, so nothing is planned on it.
 */
export function toFixedEvent(e: DeviceEvent, tz: string): FixedEvent | null {
  if (e.status?.toUpperCase() === 'CANCELED' || e.status?.toUpperCase() === 'CANCELLED') return null;
  if (e.allDay) {
    if (e.availability?.toLowerCase() !== 'busy') return null;
    const span = allDaySpan(e.startDate, e.endDate, tz);
    if (!span) return null;
    return { id: `cal:${e.id}:${span.start}`, title: e.title.trim() || 'Busy', ...span, source: 'device_calendar', calendarId: e.calendarId, kind: 'other', allDay: true };
  }
  const start = new Date(e.startDate).getTime();
  const end = new Date(e.endDate).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  const title = e.title.trim() || 'Busy';
  return {
    // An occurrence of a repeating event shares the event id; the start keeps each occurrence distinct.
    id: `cal:${e.id}:${start}`,
    title, start, end,
    ...(e.location ? { detail: e.location } : {}),
    source: 'device_calendar', calendarId: e.calendarId, kind: eventKind(title),
  };
}

/**
 * All-day events that are not busy (birthdays, public holidays): shown as a label on their day, never handed to the
 * planner, so they can never block or move anything.
 */
export function toDayLabel(e: DeviceEvent, tz: string): FixedEvent | null {
  if (!e.allDay || e.availability?.toLowerCase() === 'busy') return null;
  if (e.status?.toUpperCase() === 'CANCELED' || e.status?.toUpperCase() === 'CANCELLED') return null;
  const span = allDaySpan(e.startDate, e.endDate, tz);
  if (!span) return null;
  return { id: `label:${e.id}:${span.start}`, title: e.title.trim() || 'All day', ...span, source: 'device_calendar', calendarId: e.calendarId, kind: 'other', allDay: true };
}

export function toDayLabels(events: DeviceEvent[], tz: string): FixedEvent[] {
  const seen = new Set<string>();
  const out: FixedEvent[] = [];
  for (const e of events) {
    const l = toDayLabel(e, tz);
    if (l && !seen.has(l.id)) { seen.add(l.id); out.push(l); }
  }
  return out.sort((a, b) => a.start - b.start);
}

export function toFixedEvents(events: DeviceEvent[], tz: string): FixedEvent[] {
  const seen = new Set<string>();
  const out: FixedEvent[] = [];
  for (const e of events) {
    const f = toFixedEvent(e, tz);
    if (f && !seen.has(f.id)) { seen.add(f.id); out.push(f); }
  }
  return out.sort((a, b) => a.start - b.start);
}
