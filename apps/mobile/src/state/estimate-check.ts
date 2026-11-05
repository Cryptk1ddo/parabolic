/**
 * How often the morning estimate was right (PAR-121). Each recorded day (`EstimateDay`) is compared with how much of
 * its plan was done by the end of that local day. A line of share against estimate is fitted to every other day, and a
 * day "matched" when it falls within a fixed band of the plan's share around that line. This grades the estimate, never the person. Pure: the
 * time and the zone come in as arguments, and nothing here changes a weight or a plan.
 */
import { MONTH_NAMES, WEEKDAY_SHORT, dateKey, dayDiff, fromWall, pad2, startOfDay, toWall, type EstimateDay, type HealthSample, type Instant, type Task } from '@parabolic/shared';
import { computeBaseline, dailyValues } from '@parabolic/scheduler';
import type { ReasonPart } from './insights';

/** Days needed before any day is called matched or missed. */
export const ESTIMATE_MIN_DAYS = 20;
/** Short-night days, all with the same sign, needed before the pattern sentence is said. */
export const PATTERN_MIN_DAYS = 5;
/** The page and the row show the last this many counted days. */
export const ESTIMATE_WINDOW_DAYS = 30;
/** A day matched when its leave-one-out residual is within this share of the plan either way. Fixed, so a poor estimate scores poorly. */
export const ESTIMATE_MATCH_BAND = 0.2;
/** The fitted rise across the observed estimates, in share of the plan, needed to say that higher estimates go with more done. */
export const ESTIMATE_MIN_RISE = 0.15;
/** A night counts as short when it is at least this many minutes under the person's usual. */
const SHORT_NIGHT_MIN = 30;
/** Rounding tolerance: a spread below this is no spread, and a residual this close to the band counts as inside it. */
const FLAT = 1e-9;

export const PATTERN_LEAD = 'It tends to underrate you after a short night';
export const PATTERN_TAIL = '.';
export const PATTERN = `${PATTERN_LEAD}${PATTERN_TAIL}`;

export interface CheckedDay {
  day: Instant;
  estimate: number;
  /** Tasks done that local day over tasks planned, at most 1. */
  share: number;
  matched: boolean | null;
  /** Share minus the share predicted by a line fitted without this day. */
  residual: number | null;
  done: number;
  planned: number;
  /** The night that ended that morning, when known. */
  sleepMin: number | null;
}

export interface EstimateCheck {
  state: 'collecting' | 'ready';
  daysSoFar: number;
  matched: number;
  total: number;
  days: CheckedDay[];
  line: { a: number; b: number } | null;
  /** Half the width of the expected range, in share: always `ESTIMATE_MATCH_BAND`. Null while collecting. */
  band: number | null;
  /** The fitted line's rise across the observed estimates, in share of the plan. Null while collecting. */
  rise: number | null;
  misses: CheckedDay[];
  pattern: string | null;
}

type Pt = readonly [number, number];
export interface Line { a: number; b: number }

/** Ordinary least squares of y on x. When every x is the same the fit is the mean of y. */
export function fitLine(pts: readonly Pt[]): Line {
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p[0], 0) / n;
  const my = pts.reduce((s, p) => s + p[1], 0) / n;
  let sxy = 0, sxx = 0;
  for (const [x, y] of pts) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; }
  if (sxx < FLAT) return { a: my, b: 0 };
  const b = sxy / sxx;
  return { a: my - b * mx, b };
}

/** For each point, its y minus what a line fitted to all the other points predicts. */
export function leaveOneOut(pts: readonly Pt[]): number[] {
  return pts.map((p, i) => {
    const f = fitLine(pts.filter((_, j) => j !== i));
    return p[1] - (f.a + f.b * p[0]);
  });
}

/** Noon on a 'YYYY-MM-DD' date in the zone: far from any midnight, so it names that date in the zone. */
function noonOf(date: string, tz: string): Instant {
  const [y, m, d] = date.split('-').map(Number);
  return fromWall(y ?? 1970, m ?? 1, d ?? 1, 12, 0, tz);
}

export function estimateCheck(a: { days: EstimateDay[]; tasks: Task[]; samples: HealthSample[]; now: Instant; tz: string }): EstimateCheck {
  const { tasks, samples, now, tz } = a;
  const today = dateKey(now, tz);
  // Days are compared by local date. A completed task's date uses the zone the phone is in now, so a move to another
  // zone cannot make earlier days look like they had nothing done.
  const doneByDate = new Map<string, number>();
  for (const t of tasks) {
    if (t.status !== 'done' || t.completedAt == null) continue;
    const d = dateKey(t.completedAt, tz);
    doneByDate.set(d, (doneByDate.get(d) ?? 0) + 1);
  }
  const sleepByOffset = dailyValues(samples, 'sleep_duration', tz, now);
  const seen = new Set<string>();
  const usable = a.days
    .filter(e => e.plannedCount > 0 && e.date < today)
    .sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0))
    .filter(e => (seen.has(e.date) ? false : (seen.add(e.date), true)));
  const counted = usable.map((e): CheckedDay => {
    const done = doneByDate.get(e.date) ?? 0;
    const day = startOfDay(noonOf(e.date, tz), tz);
    return {
      day, estimate: e.estimateAt10, share: Math.min(1, done / e.plannedCount), matched: null, residual: null,
      done, planned: e.plannedCount, sleepMin: sleepByOffset.get(dayDiff(now, day, tz)) ?? null,
    };
  });
  const daysSoFar = counted.length;
  if (daysSoFar < ESTIMATE_MIN_DAYS) {
    return { state: 'collecting', daysSoFar, matched: 0, total: 0, days: counted, line: null, band: null, rise: null, misses: [], pattern: null };
  }

  const days = counted.slice(-ESTIMATE_WINDOW_DAYS);
  const pts = days.map((d): Pt => [d.estimate, d.share]);
  const residuals = leaveOneOut(pts);
  const graded = days.map((d, i): CheckedDay => {
    const r = residuals[i] ?? 0;
    return { ...d, residual: r, matched: Math.abs(r) <= ESTIMATE_MATCH_BAND + FLAT };
  });
  const misses = graded.filter(d => d.matched === false)
    .sort((x, y) => Math.abs(y.residual ?? 0) - Math.abs(x.residual ?? 0)).slice(0, 2);
  const line = fitLine(pts);
  const xs = pts.map(p => p[0]);
  const rise = line.b * (Math.max(...xs) - Math.min(...xs));
  return {
    state: 'ready', daysSoFar, matched: graded.filter(d => d.matched).length, total: graded.length, days: graded,
    line, band: ESTIMATE_MATCH_BAND, rise, misses, pattern: patternFor(graded, computeBaseline(samples, now, tz).sleepMin),
  };
}

/** The pattern sentence when enough short nights all went the same way (the estimate too low); otherwise null. */
function patternFor(days: CheckedDay[], usual: number | undefined): string | null {
  if (usual == null) return null;
  const short = days.filter(d => d.sleepMin != null && d.sleepMin <= usual - SHORT_NIGHT_MIN);
  if (short.length < PATTERN_MIN_DAYS) return null;
  return short.every(d => (d.residual ?? 0) > 0) ? PATTERN : null;
}

/* ---------- Words ---------- */

export const READY_FOOT = 'This grades the estimate, not you. A day with little done is never counted against you, and nothing changes without your approval.';
export const collectingFoot = () => 'This grades the estimate, not you. Saved only on this phone, and included when you export or delete your data.';

export function estimateStatement(r: EstimateCheck): string {
  return r.state === 'collecting' ? 'Too early to grade the estimate' : `The morning estimate matched ${r.matched} of your last ${r.total} recorded days`;
}

export function estimateReason(r: EstimateCheck): ReasonPart[] {
  if (r.state === 'collecting') {
    const have = r.daysSoFar === 1 ? 'There is 1 so far' : `There are ${r.daysSoFar} so far`;
    return [{ text: 'It needs ' }, { text: `${ESTIMATE_MIN_DAYS} days`, strong: true }, { text: ` to know what's expected. ${have}, so no day is called right or wrong yet.` }];
  }
  const rises = r.rise != null && r.rise >= ESTIMATE_MIN_RISE - FLAT;
  const first = rises ? 'Higher estimates do go with more done.' : "Higher estimates haven't gone with more done so far.";
  return r.pattern ? [{ text: `${first} ` }, { text: PATTERN_LEAD, strong: true }, { text: PATTERN_TAIL }] : [{ text: first }];
}

/** The health readings the check may look at: none when health signals are off. */
export const samplesForCheck = (adaptToHealth: boolean, samples: HealthSample[]): HealthSample[] => (adaptToHealth ? samples : []);

/** What a screen reader says about the scatter. */
export function estimateSummary(r: EstimateCheck): string {
  if (r.state === 'collecting') {
    return `${r.daysSoFar} recorded ${r.daysSoFar === 1 ? 'day' : 'days'} so far, each a dot of morning estimate against the share of the plan done. No expected range yet. Use the list for every day.`;
  }
  return `${r.total} recorded days. Each dot is a morning estimate against the share of the plan done. ${r.matched} fell inside the expected range. Use the list for every day.`;
}

/** The value on Today's row. */
export const estimateRowValue = (r: EstimateCheck): string =>
  (r.state === 'collecting' ? `${r.daysSoFar} of ${ESTIMATE_MIN_DAYS} days` : `${r.matched} of ${r.total}`);

/** "Tue 27 Oct". */
export function estimateDayDate(day: Instant, tz: string): string {
  const w = toWall(day, tz);
  return `${WEEKDAY_SHORT[w.weekday]} ${w.day} ${MONTH_NAMES[w.month - 1]!.slice(0, 3)}`;
}

/** "5h 50": hours, then minutes with two digits. */
export const sleepText = (min: number): string => `${Math.floor(Math.round(min) / 60)}h ${pad2(Math.round(min) % 60)}`;

/** One row of "Where it missed". Sleep is only said when it is known. */
export function missRow(d: CheckedDay, tz: string): { title: string; detail: string; value: string } {
  return {
    title: `${estimateDayDate(d.day, tz)}, did ${(d.residual ?? 0) > 0 ? 'more' : 'less'} than expected`,
    detail: `Estimate ${Math.round(d.estimate)}${d.sleepMin != null ? ` after ${sleepText(d.sleepMin)} of sleep` : ''}`,
    value: `${d.done} of ${d.planned}`,
  };
}

/** What a held dot says. */
export const estimateReadout = (d: CheckedDay, tz: string): string => `${estimateDayDate(d.day, tz)} · estimate ${Math.round(d.estimate)} · ${d.done} of ${d.planned} done`;
