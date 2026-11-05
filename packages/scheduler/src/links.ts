/**
 * Links between sleep and work: five fixed questions, each answered as a difference in means with a 90% Welch interval.
 * The list is written down in advance so the app never searches for patterns. Pure: inputs in, outputs out, no randomness.
 * Every day boundary goes through `@parabolic/shared` with an explicit zone. Rejected readings are missing, never low.
 * The wording is always "goes with", never "causes": days are not independent and calendars confound results.
 */
import {
  MINUTE, addDays, atMinuteOfDay, dayDiff, minuteOfDay, startOfDay, toWall,
  type FixedEvent, type FocusSession, type HealthSample, type Instant, type Task,
} from '@parabolic/shared';
import { BASELINE_DAYS } from './signals/quality';
import { computeBaseline, dailyValues } from './signals/daily';
import { sleepNights, type SleepNight } from './signals/sleep';
import { median } from './signals/stats';

export type LinkId = 'slept_7h' | 'asleep_before_usual' | 'meeting_after_18' | 'hrv_above_average' | 'weekend_shift';
export type LinkVerdict = 'looks_real' | 'cant_tell' | 'too_few';
export interface LinkDay { day: Instant; group: 'with' | 'without'; outcome: number }
/** `meetings` is mean meeting minutes per day; `tasks_planned` is mean tasks done or scheduled per day; `weekends` is the share of Saturdays and Sundays, 0 to 100. */
export interface LinkOther {
  factor: 'meetings' | 'tasks_planned' | 'weekends';
  withValue: number;
  withoutValue: number;
  differs: boolean;
  /** False when the factor cannot be compared: for meetings, no calendar was read for the days (the values are then 0 and `differs` is false). */
  comparable: boolean;
}
export interface LinkResult {
  id: LinkId;
  verdict: LinkVerdict;
  difference: number | null;
  lo: number | null;
  hi: number | null;
  nWith: number;
  nWithout: number;
  needed: number;
  days: LinkDay[];
  others: LinkOther[];
}

/** Days needed in each group before a daily link says anything. research: heur.links_sample */
export const LINK_MIN_DAYS = 8;
/** Weeks needed in total for the weekend link (at least `LINK_MIN_WEEKS_SIDE` on each side); the 60-day Health Connect window holds about 8. research: heur.links_sample */
export const LINK_MIN_WEEKS = 6;
/** Weeks needed on each side of the weekend link. research: heur.links_sample */
export const LINK_MIN_WEEKS_SIDE = 2;
/** Hours asleep that count as "slept 7 h or more". research: heur.links_conditions */
export const LINK_HOURS_THRESHOLD = 7;
/** A meeting ending after this local hour counts as a late meeting. research: heur.links_conditions */
export const LINK_LATE_MEETING_HOUR = 18;
/** Minutes later that Friday and Saturday sleep must start than Monday to Thursday to count as a weekend shift. research: heur.links_conditions */
export const WEEKEND_SHIFT_MIN = 30;
/** Smallest difference worth calling real, per link, in the link's own unit (minutes, tasks). research: heur.links_effect */
export const LINK_MIN_EFFECT: Record<LinkId, number> = {
  slept_7h: 15,
  asleep_before_usual: 5,
  meeting_after_18: 15,
  hrv_above_average: 0.5,
  weekend_shift: 5,
};
/** A factor that differs between the two groups by more than this is named as a possible explanation. research: heur.links_other */
export const LINK_OTHER_LIMITS = { meetings: 30, tasks_planned: 1, weekends: 20 } as const;

/** Two-sided 90% critical values of Student's t for 1 to 30 degrees of freedom; 1.645 beyond. research: stats.welch */
const T90 = [
  6.314, 2.92, 2.353, 2.132, 2.015, 1.943, 1.895, 1.86, 1.833, 1.812, 1.796, 1.782, 1.771, 1.761, 1.753,
  1.746, 1.74, 1.734, 1.729, 1.725, 1.721, 1.717, 1.714, 1.711, 1.708, 1.706, 1.703, 1.701, 1.699, 1.697,
] as const;
const T90_LARGE = 1.645;

const mean = (xs: number[]) => xs.reduce((n, x) => n + x, 0) / xs.length;
const variance = (xs: number[]) => {
  const m = mean(xs);
  return xs.reduce((n, x) => n + (x - m) ** 2, 0) / (xs.length - 1);
};

/**
 * Mean of `a` minus mean of `b`, with a 90% Welch interval: standard error from each side's own variance, degrees of
 * freedom by Welch–Satterthwaite rounded down. Null under 2 values on either side. With no spread at all the interval
 * collapses to the difference (no NaN).
 */
export function welchInterval(a: number[], b: number[]): { difference: number; lo: number; hi: number } | null {
  if (a.length < 2 || b.length < 2) return null;
  const difference = mean(a) - mean(b);
  const va = variance(a) / a.length;
  const vb = variance(b) / b.length;
  const se2 = va + vb;
  if (!(se2 > 0)) return { difference, lo: difference, hi: difference };
  const df = Math.floor(se2 ** 2 / (va ** 2 / (a.length - 1) + vb ** 2 / (b.length - 1)) + 1e-9);
  const t = df > 30 ? T90_LARGE : (T90[Math.max(1, df) - 1] ?? T90_LARGE);
  const margin = t * Math.sqrt(se2);
  return { difference, lo: difference - margin, hi: difference + margin };
}

export interface LinksInput {
  samples: HealthSample[]; sessions: FocusSession[]; tasks: Task[]; events: FixedEvent[]; now: Instant; timeZone: string;
  /**
   * The start of the earliest day a connected calendar was read for, or null when no calendar is connected. Days before it
   * are unknown, not empty: a day with no meetings on record is only "no meeting" when the calendar could have shown one.
   * Parabolic's own events never make a day known.
   */
  calendarKnownFrom: Instant | null;
}

/** One comparison point: a day, or for the weekend link a week (keyed by its Monday), with the days it spans. */
interface Unit { day: number; group: 'with' | 'without'; outcome: number; span: number[] }

const ORDER: LinkId[] = ['slept_7h', 'asleep_before_usual', 'meeting_after_18', 'hrv_above_average', 'weekend_shift'];
const DAY_MIN = 24 * 60;

export function computeLinks(a: LinksInput): LinkResult[] {
  const { now, timeZone: tz } = a;
  const today = startOfDay(now, tz);
  const dayStart = (d: number) => addDays(today, d, tz);
  const dayOf = (t: Instant) => dayDiff(now, t, tz);
  const weekday = (d: number) => toWall(dayStart(d), tz).weekday;
  const firstDay = -BASELINE_DAYS;

  // Sessions as the Estimates page counts them: no seed data, a planned length, a task that still exists.
  const sessions = a.sessions.filter(s =>
    s.id !== 'seed-session' && s.plannedMin > 0 && s.startedAt <= now && dayOf(s.startedAt) >= firstDay && a.tasks.some(t => t.id === s.taskId));
  const sessionsOn = new Map<number, FocusSession[]>();
  for (const s of sessions) {
    const d = dayOf(s.startedAt);
    sessionsOn.set(d, [...(sessionsOn.get(d) ?? []), s]);
  }
  const kindOf = (s: FocusSession) => a.tasks.find(t => t.id === s.taskId)?.kind;

  const nights = sleepNights(a.samples, now, tz, BASELINE_DAYS);
  const nightEndingOn = new Map<number, SleepNight>(nights.map(n => [n.day, n]));
  /** Minutes after 18:00 on the wall clock, wrapping at midnight, so 00:30 is later than 23:30 and a clock change does not move it. */
  const onsetRel = (n: SleepNight) => (minuteOfDay(n.onset, tz) - LINK_LATE_MEETING_HOUR * 60 + DAY_MIN) % DAY_MIN;

  const meetings = a.events.filter(e => e.kind === 'meeting' && !e.allDay);
  const meetingMin = (d: number) => {
    const from = dayStart(d), to = dayStart(d + 1);
    return meetings.reduce((n, e) => n + Math.max(0, Math.min(e.end, to) - Math.max(e.start, from)) / MINUTE, 0);
  };
  const tasksOn = (d: number) => {
    const from = dayStart(d), to = dayStart(d + 1);
    return a.tasks.filter(t => (t.completedAt != null && t.completedAt >= from && t.completedAt < to) || (t.scheduledAt != null && t.scheduledAt >= from && t.scheduledAt < to)).length;
  };
  const doneOn = (d: number) => {
    const from = dayStart(d), to = dayStart(d + 1);
    return a.tasks.filter(t => t.status === 'done' && t.completedAt != null && t.completedAt >= from && t.completedAt < to).length;
  };
  const focusedMin = (d: number) => (sessionsOn.get(d) ?? []).reduce((n, s) => n + s.activeMin, 0);

  const calendarKnown = (d: number) => a.calendarKnownFrom != null && dayStart(d) >= a.calendarKnownFrom;

  const others = (units: Unit[]): LinkOther[] => {
    const per = (group: 'with' | 'without', f: (d: number) => number, only: (d: number) => boolean = () => true) => {
      const days = units.filter(u => u.group === group).flatMap(u => u.span).filter(only);
      return days.length ? mean(days.map(f)) : 0;
    };
    const daysOf = (group: 'with' | 'without', only: (d: number) => boolean) => units.filter(u => u.group === group).flatMap(u => u.span).filter(only).length;
    const factors: { factor: LinkOther['factor']; f: (d: number) => number }[] = [
      { factor: 'meetings', f: meetingMin },
      { factor: 'tasks_planned', f: tasksOn },
      { factor: 'weekends', f: d => (weekday(d) === 0 || weekday(d) === 6 ? 100 : 0) },
    ];
    return factors.map(({ factor, f }) => {
      // Meetings are only compared over days the calendar covers, and only when both groups have some.
      if (factor === 'meetings' && (daysOf('with', calendarKnown) === 0 || daysOf('without', calendarKnown) === 0)) {
        return { factor, withValue: 0, withoutValue: 0, differs: false, comparable: false };
      }
      const only = factor === 'meetings' ? calendarKnown : undefined;
      const withValue = per('with', f, only), withoutValue = per('without', f, only);
      return { factor, withValue, withoutValue, differs: Math.abs(withValue - withoutValue) > LINK_OTHER_LIMITS[factor], comparable: true };
    });
  };

  /** A link has enough when each side has `perSide` units and, for weeks, the two sides together have `needed`. */
  const build = (id: LinkId, needed: number, units: Unit[], perSide = needed): LinkResult => {
    const sorted = [...units].sort((x, y) => x.day - y.day);
    const w = sorted.filter(u => u.group === 'with'), wo = sorted.filter(u => u.group === 'without');
    const days: LinkDay[] = sorted.map(u => ({ day: dayStart(u.day), group: u.group, outcome: u.outcome }));
    const base = { id, nWith: w.length, nWithout: wo.length, needed, days };
    const interval = w.length >= perSide && wo.length >= perSide && w.length + wo.length >= needed ? welchInterval(w.map(u => u.outcome), wo.map(u => u.outcome)) : null;
    if (!interval) return { ...base, verdict: 'too_few', difference: null, lo: null, hi: null, others: [] };
    const { difference, lo, hi } = interval;
    const real = hi > lo && (lo > 0 || hi < 0) && Math.abs(difference) >= LINK_MIN_EFFECT[id];
    return { ...base, verdict: real ? 'looks_real' : 'cant_tell', difference, lo, hi, others: others(sorted) };
  };

  const daily = (id: LinkId, days: { day: number; with: boolean; outcome: number }[]) =>
    build(id, LINK_MIN_DAYS, days.map(d => ({ day: d.day, group: d.with ? 'with' : 'without', outcome: d.outcome, span: [d.day] })));

  // 1. Slept 7 h or more -> focused minutes that day. A day without sessions is a real 0, but only for someone with any sessions.
  const hasSessions = sessions.length > 0;
  const slept = daily('slept_7h', nights
    .filter(n => n.day <= -1 && hasSessions)
    .map(n => ({ day: n.day, with: n.asleepMin >= LINK_HOURS_THRESHOLD * 60, outcome: focusedMin(n.day) })));

  // 2. Asleep earlier than the usual onset -> mean overrun of deep work sessions that day.
  const usual = median(nights.map(onsetRel));
  const early = daily('asleep_before_usual', usual == null ? [] : nights.flatMap(n => {
    if (n.day > -1) return [];
    const deep = (sessionsOn.get(n.day) ?? []).filter(s => kindOf(s) === 'deep');
    return deep.length ? [{ day: n.day, with: onsetRel(n) < usual, outcome: mean(deep.map(s => s.activeMin - s.plannedMin)) }] : [];
  }));

  // 3. A meeting ending after 18:00 on day D -> when sleep began that night (the night that ends on D + 1).
  const lateMeeting = (d: number) => {
    const after = atMinuteOfDay(dayStart(d), LINK_LATE_MEETING_HOUR * 60, tz), end = dayStart(d + 1);
    return meetings.some(e => e.end > after && e.start < end);
  };
  // Only days the calendar covers: before that, or with no calendar, "no meeting on record" is not "no meeting".
  const meet = daily('meeting_after_18', nights.flatMap(n => (n.day - 1 <= -1 && calendarKnown(n.day - 1) ? [{ day: n.day - 1, with: lateMeeting(n.day - 1), outcome: onsetRel(n) }] : [])));

  // 4. HRV above the person's own average that morning -> tasks done that day.
  const baseHrv = computeBaseline(a.samples.filter(s => s.end <= now), now, tz).hrvMs;
  const hrv = dailyValues(a.samples.filter(s => s.end <= now), 'hrv_rmssd', tz, now);
  const hrvLink = daily('hrv_above_average', baseHrv == null ? [] : [...hrv]
    .filter(([d]) => d <= -1 && d >= firstDay)
    .map(([d, v]) => ({ day: d, with: v > baseHrv, outcome: doneOn(d) })));

  // 5. A weekend shift -> lateness starting planned work the next Monday. Nights are placed by the evening they start on.
  const weeks: Unit[] = [];
  for (let m = firstDay; m <= -1; m++) {
    if (weekday(m) !== 1) continue;
    const onsets = (from: number, to: number) => {
      const out: number[] = [];
      for (let d = from; d <= to; d++) { const n = nightEndingOn.get(d); if (n) out.push(onsetRel(n)); }
      return out;
    };
    const weekdayOnsets = onsets(m - 6, m - 3), weekendOnsets = onsets(m - 2, m - 1); // nights starting Mon-Thu, Fri-Sat
    const late = (sessionsOn.get(m) ?? []).flatMap(s => (s.plannedStart != null ? [(s.startedAt - s.plannedStart) / MINUTE] : []));
    if (!weekdayOnsets.length || !weekendOnsets.length || !late.length) continue;
    const shift = (median(weekendOnsets) ?? 0) - (median(weekdayOnsets) ?? 0);
    weeks.push({ day: m, group: shift > WEEKEND_SHIFT_MIN ? 'with' : 'without', outcome: mean(late), span: Array.from({ length: 7 }, (_, i) => m - 7 + i) });
  }
  const weekend = build('weekend_shift', LINK_MIN_WEEKS, weeks, LINK_MIN_WEEKS_SIDE);

  const byId: Record<LinkId, LinkResult> = { slept_7h: slept, asleep_before_usual: early, meeting_after_18: meet, hrv_above_average: hrvLink, weekend_shift: weekend };
  return ORDER.map(id => byId[id]);
}
