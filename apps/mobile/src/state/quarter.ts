/**
 * The Quarter view as a runway (Paper: "Timeline / Quarter v2 · Runway"). The planner only lays out about a week,
 * so a quarter cannot be judged by planned blocks. It is judged by what is known that far out: fixed events and
 * deadlines. Each day has free focus time (working hours not taken by fixed events, after now, capped by the daily
 * budget), and deadlines are checked earliest first against the free time before each one. Pure, so it is testable.
 */
import {
  MINUTE, addDays, addMonths, mondayColumn, startOfDay, toWall,
  type EngineSettings, type FixedEvent, type Instant, type Task,
} from '@parabolic/shared';
import { subtract, workdayBounds, type Interval } from '@parabolic/scheduler';
import { quarterMonths } from './timeline';

export interface QuarterDay {
  day: Instant;
  inQuarter: boolean;
  /** The whole day is before now. */
  past: boolean;
  today: boolean;
  /** Share of the working hours that fixed events take, 0 to 1, for the whole day. */
  booked: number;
  /** Focus time the day has: working time after now that fixed events leave, capped by the daily budget. */
  freeMin: number;
  /** Deadline work placed on this day: each deadline's work fills the earliest focus time before it. */
  dueMin: number;
  /** Focus time left after that deadline work. */
  leftMin: number;
  /** After the end of the calendar read, so its events are not known yet. */
  unread: boolean;
  /** Title of a busy all-day event (a trip, out of office) that covers the day. */
  away?: string;
  /** Open tasks due this day. */
  due: { id: string; title: string; atRisk: boolean }[];
}

export interface QuarterWeek {
  monday: Instant;
  days: QuarterDay[];
  /** The week's focus time, deadline work placed on it and what is left, over its days inside the quarter. */
  freeMin: number;
  dueMin: number;
  leftMin: number;
  /** Some of its days are past the end of the calendar read. */
  unread: boolean;
  /** Every day of the week inside the quarter is past. */
  past: boolean;
  current: boolean;
  /** A deadline in this week is short of time. */
  atRisk: boolean;
}

export interface Runway {
  taskId: string;
  title: string;
  deadline: Instant;
  needMin: number;
  /** All open work due by this deadline, this task and every earlier one. */
  dueByMin: number;
  /** How many earlier deadlines share the time before this one. */
  earlier: number;
  /** Free focus minutes between now and the deadline. */
  freeMin: number;
  /** dueByMin − freeMin when positive: the time it is short of. */
  shortMin: number;
  /** Why it is short: the busy all-day event that takes the most days before it, or the meeting time. */
  cause: { away: string; days: number } | { meetingMin: number };
}

export interface ClearRun { start: Instant; days: number }

export interface Quarter {
  start: Instant;
  /** The local midnight after the quarter's last day. */
  end: Instant;
  weeks: QuarterWeek[];
  /** Deadlines inside the quarter, earliest first. */
  runways: Runway[];
  atRisk: Runway[];
  /** Focus time from now to the end of the quarter, and what deadline work leaves of it. */
  freeMin: number;
  leftMin: number;
  /** Work due by the deadlines inside the quarter. */
  dueMin: number;
  /** Days from today to the end of the quarter, today included. */
  daysLeft: number;
  /** The longest stretch ahead with nothing booked, three days or more. */
  clearRun: ClearRun | null;
}

const isOpen = (t: Task) => t.status === 'todo' || t.status === 'in_progress';
const overlap = (a: Interval, b: Interval) => Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
const sum = (xs: Interval[]) => xs.reduce((m, i) => m + (i.end - i.start), 0);

/** The free working time of a day after `from`, cut off once `budgetMin` is used: when focus work can happen. */
export function focusSlices(day: Instant, from: Instant, events: FixedEvent[], s: EngineSettings, budgetMin: number): Interval[] {
  const wd = workdayBounds(day, s);
  const start = Math.max(wd.start, from);
  if (wd.end <= start) return [];
  const free = subtract({ start, end: wd.end }, events, s.minWindowMin);
  const out: Interval[] = [];
  let left = budgetMin * MINUTE;
  for (const f of free) {
    if (left <= 0) break;
    const end = Math.min(f.end, f.start + left);
    out.push({ start: f.start, end });
    left -= end - f.start;
  }
  return out;
}

export function buildQuarter({ anchor, now, events, tasks, settings, budgetMin, readUntil = Infinity }: {
  anchor: Instant; now: Instant; events: FixedEvent[]; tasks: Task[]; settings: EngineSettings; budgetMin: number;
  /** Where the calendar read ends; later days are marked unread. */
  readUntil?: Instant;
}): Quarter {
  const tz = settings.timeZone;
  const months = quarterMonths(anchor, tz);
  const start = months[0]!;
  const end = addMonths(start, 3, tz);
  const today = startOfDay(now, tz);
  const timed = events.filter(e => e.end > start && e.start < end);

  // Every day from the Monday of the first week to the Sunday of the last.
  const first = addDays(start, -mondayColumn(start, tz), tz);
  const days: { day: Instant; slices: Interval[]; base: QuarterDay }[] = [];
  for (let d = first; d < end || mondayColumn(d, tz) !== 0; d = addDays(d, 1, tz)) {
    const next = addDays(d, 1, tz);
    const inQuarter = d >= start && d < end;
    const wd = workdayBounds(d, settings);
    const wdMs = Math.max(1, wd.end - wd.start);
    const mine = timed.filter(e => e.end > d && e.start < next);
    const booked = inQuarter ? 1 - sum(subtract(wd, mine, 0)) / wdMs : 0;
    const slices = inQuarter && next > now ? focusSlices(d, now, mine, settings, budgetMin) : [];
    const away = mine.find(e => e.allDay && e.start <= d && e.end >= next)?.title;
    days.push({
      day: d, slices,
      base: {
        day: d, inQuarter, past: next <= now, today: d === today, booked: Math.min(1, Math.max(0, booked)),
        freeMin: Math.round(sum(slices) / MINUTE), dueMin: 0, leftMin: 0, unread: inQuarter && next > readUntil,
        ...(away ? { away } : {}), due: [],
      },
    });
  }

  // Earliest deadline first: each deadline needs its own work and every earlier deadline's, from the same free time.
  // A later quarter starts fresh: work due before it is assumed done by then, as its free time is not counted here.
  const deadlined = tasks.filter(t => isOpen(t) && t.deadline != null && t.deadline > Math.max(now, start) && t.deadline < end)
    .sort((a, b) => a.deadline! - b.deadline! || a.id.localeCompare(b.id));
  const runways: Runway[] = [];
  let dueBy = 0;
  // Minutes of deadline work placed on each day, earliest deadline first, each in the earliest focus time before it.
  const used = days.map(() => 0);
  deadlined.forEach((t, i) => {
    const deadline = t.deadline!; // filtered above
    dueBy += t.estimateMin;
    const window = { start: now, end: deadline };
    let need = t.estimateMin;
    for (let k = 0; k < days.length && need > 0; k++) {
      const before = days[k]!.slices.reduce((n, sl) => n + overlap(sl, window), 0) / MINUTE;
      const take = Math.max(0, Math.min(need, before - (used[k] ?? 0)));
      used[k] = (used[k] ?? 0) + take;
      need -= take;
    }
    const freeMs = days.reduce((m, d) => m + d.slices.reduce((n, s) => n + overlap(s, window), 0), 0);
    const freeMin = Math.round(freeMs / MINUTE);
    runways.push({
      taskId: t.id, title: t.title, deadline, needMin: t.estimateMin, dueByMin: dueBy, earlier: i, freeMin,
      shortMin: Math.max(0, dueBy - freeMin), cause: causeOf(timed, settings, window),
    });
  });

  days.forEach((d, k) => {
    d.base.dueMin = Math.round(used[k]!);
    d.base.leftMin = Math.max(0, d.base.freeMin - d.base.dueMin);
  });
  const atRisk = runways.filter(r => r.shortMin > 0);
  for (const r of runways) {
    const d = days.find(x => x.day === startOfDay(r.deadline, tz));
    d?.base.due.push({ id: r.taskId, title: r.title, atRisk: r.shortMin > 0 });
  }

  const weeks: QuarterWeek[] = [];
  for (let i = 0; i < days.length; i += 7) {
    const week = days.slice(i, i + 7).map(d => d.base);
    const inside = week.filter(d => d.inQuarter);
    weeks.push({
      monday: week[0]!.day, days: week,
      freeMin: inside.reduce((m, d) => m + d.freeMin, 0),
      dueMin: inside.reduce((m, d) => m + d.dueMin, 0),
      leftMin: inside.reduce((m, d) => m + d.leftMin, 0),
      unread: inside.some(d => d.unread),
      past: inside.every(d => d.past), current: week.some(d => d.today),
      atRisk: week.some(d => d.due.some(x => x.atRisk)),
    });
  }

  const ahead = days.map(d => d.base).filter(d => d.inQuarter && !d.past);
  return {
    start, end, weeks, runways, atRisk,
    freeMin: ahead.reduce((m, d) => m + d.freeMin, 0),
    leftMin: ahead.reduce((m, d) => m + d.leftMin, 0),
    dueMin: runways.reduce((m, r) => m + r.needMin, 0),
    daysLeft: ahead.length,
    clearRun: longestClear(ahead),
  };
}

/** The busy all-day event covering the most days in the window, or else the meeting time inside working hours. */
function causeOf(events: FixedEvent[], s: EngineSettings, window: Interval): Runway['cause'] {
  const tz = s.timeZone;
  const awayDays = new Map<string, number>();
  let meetingMs = 0;
  for (let d = startOfDay(window.start, tz); d < window.end; d = addDays(d, 1, tz)) {
    const wd = workdayBounds(d, s);
    const span = { start: Math.max(wd.start, window.start), end: Math.min(wd.end, window.end) };
    if (span.end <= span.start) continue;
    const mine = events.filter(e => e.end > span.start && e.start < span.end);
    const away = mine.find(e => e.allDay);
    if (away) { awayDays.set(away.title, (awayDays.get(away.title) ?? 0) + 1); continue; }
    meetingMs += span.end - span.start - sum(subtract(span, mine, 0));
  }
  const top = [...awayDays].sort((a, b) => b[1] - a[1])[0];
  return top ? { away: top[0], days: top[1] } : { meetingMin: Math.round(meetingMs / MINUTE) };
}

function longestClear(ahead: QuarterDay[]): ClearRun | null {
  let best: ClearRun | null = null;
  let run: ClearRun | null = null;
  for (const d of ahead) {
    const clear = d.booked === 0 && !d.away && d.freeMin > 0;
    run = clear ? (run ? { start: run.start, days: run.days + 1 } : { start: d.day, days: 1 }) : null;
    if (run && run.days >= 3 && (!best || run.days > best.days)) best = { ...run };
  }
  return best;
}

/** "26h", "40 min": the runway's numbers, as the rows show them. */
export const hours = (min: number) => (min < 60 ? `${Math.round(min)} min` : `${Math.round(min / 60)} h`);

/** The at-risk card's two lines: what does not fit, and why. */
export function explainRunway(r: Runway): { title: string; body: string } {
  const title = r.earlier === 0
    ? `${r.title} needs ${hours(r.needMin)}. You have ${hours(r.freeMin)} free before it.`
    : `${r.title} and ${r.earlier} earlier deadline${r.earlier === 1 ? '' : 's'} need ${hours(r.dueByMin)}. You have ${hours(r.freeMin)} free before it.`;
  const why = 'away' in r.cause
    ? `${r.cause.away} takes ${r.cause.days} day${r.cause.days === 1 ? '' : 's'} before then`
    : `Meetings take ${hours(r.cause.meetingMin)} of your working hours before then`;
  return { title, body: `${why}, so it is ${hours(r.shortMin)} short. Starting it earlier or moving the date closes the gap.` };
}

/** "16–22 Nov", "30 Nov – 6 Dec". */
export function weekRange(monday: Instant, tz: string, monthNames: readonly string[]): string {
  const a = toWall(monday, tz);
  const b = toWall(addDays(monday, 6, tz), tz);
  const m = (n: number) => monthNames[n - 1]!.slice(0, 3);
  return a.month === b.month ? `${a.day}–${b.day} ${m(b.month)}` : `${a.day} ${m(a.month)} – ${b.day} ${m(b.month)}`;
}
