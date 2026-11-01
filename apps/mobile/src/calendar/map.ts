/**
 * Device calendar events as `FixedEvent`s. Pure. Parabolic only reads the calendar: these events are protected time
 * the planner works around, never something it moves (AGENTS.md rule 3).
 */
import { addDays, startOfDay, type EventKind, type FixedEvent, type Instant } from '@parabolic/shared';

/** The fields we read from expo-calendar's event; nothing else is kept. */
export interface DeviceEvent {
  id: string;
  calendarId: string;
  title: string;
  startDate: string | Date;
  endDate: string | Date;
  allDay: boolean;
  status?: string;
  location?: string | null;
}

/** A week back (for Yesterday and Insights) and six weeks ahead (the Month view). Calendar data is not stored. */
export function readWindow(now: Instant, tz: string): { start: Instant; end: Instant } {
  const today = startOfDay(now, tz);
  return { start: addDays(today, -7, tz), end: addDays(today, 42, tz) };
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
 * One device event as protected time, or null when it should not block the day: cancelled events, all-day
 * events (birthdays, holidays; the MVP does not show day labels yet), and events with no real length.
 */
export function toFixedEvent(e: DeviceEvent): FixedEvent | null {
  if (e.allDay || e.status?.toUpperCase() === 'CANCELED' || e.status?.toUpperCase() === 'CANCELLED') return null;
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

export function toFixedEvents(events: DeviceEvent[]): FixedEvent[] {
  const seen = new Set<string>();
  const out: FixedEvent[] = [];
  for (const e of events) {
    const f = toFixedEvent(e);
    if (f && !seen.has(f.id)) { seen.add(f.id); out.push(f); }
  }
  return out.sort((a, b) => a.start - b.start);
}
