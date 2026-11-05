/**
 * Which readings count. One primary source per metric; a reading outside the plausible range, from a night too short to
 * trust, or looking far better than the person's own history is rejected. Rejected means missing: it never lowers
 * capacity (AGENTS.md rule 6). Every consumer of per-day values goes through `gatedDaily`.
 */
import { addDays, dayDiff, type HealthMetric, type HealthSample, type Instant } from '@parabolic/shared';
import { OUTLIER_Z, modifiedZ } from './stats';

/** Readings outside these ranges are not physically believable. research: heur.plausibility */
export const PLAUSIBLE: Partial<Record<HealthMetric, readonly [number, number]>> = {
  hrv_rmssd: [5, 250],
  resting_hr: [30, 120],
  sleep_duration: [60, 960],
  sleep_consistency: [0, 100],
  steps: [0, 100_000],
  respiratory_rate: [6, 30],
  skin_temp_delta: [-3, 3],
  sleep_hr_min: [30, 120],
  sleep_hr_nadir_at: [0, 1],
};
/** Physiological metrics judged against the person's history; an extreme sleep or step day is often real. research: heur.plausibility */
export const GATED_METRICS: readonly HealthMetric[] = ['hrv_rmssd', 'resting_hr', 'respiratory_rate', 'skin_temp_delta', 'sleep_hr_min'];
/** The primary source is the one with most days in this many local days. research: heur.primary_source */
export const PRIMARY_WINDOW_DAYS = 14;
/** HRV from a shorter night is not representative. research: heur.hrv_min_sleep */
export const HRV_MIN_ASLEEP_MIN = 180;
/** How far back the baseline and the outlier gate look. research: heur.baseline_window */
export const BASELINE_DAYS = 60;
/** Days before a personal spread is usable. research: heur.baseline_window */
export const SPREAD_MIN_DAYS = 14;
/** Days before the outlier gate applies. research: heur.baseline_window */
export const OUTLIER_MIN_DAYS = 14;

/** Below these deviations a history is tighter than the sensor's resolution. Same units as the gate. research: stats.mad */
export const OUTLIER_MAD_FLOOR: Partial<Record<HealthMetric, number>> = {
  hrv_rmssd: 0.05, // ln(ms)
  resting_hr: 1.5,
  respiratory_rate: 0.5,
  skin_temp_delta: 0.1,
  sleep_hr_min: 1.5,
};
/** Days in a row, in one direction, that count as a real shift rather than a glitch. research: heur.outlier_direction */
export const SHIFT_RUN_DAYS = 3;
/** A primary source with nothing in this many local days has gone quiet. research: heur.primary_source */
export const PRIMARY_SILENT_DAYS = 2;

interface OutlierRun { direction: number; days: { day: number; scaled: number }[]; shifted: boolean }

/** `quality` says whether a reading counts today; `inBaseline` whether it may shape the person's usual range. */
export interface GatedDay { value: number; source: string; quality: 'ok' | 'rejected'; inBaseline: boolean }

let lastIndexer: { now: Instant; timeZone: string; of: (t: Instant) => number } | null = null;

/**
 * `dayDiff(now, t, timeZone)` for many samples at a small, fixed cost: the local midnights of the window are computed
 * once and looked up by binary search, so thousands of step samples do not each need time-zone conversions.
 */
export function dayIndexer(now: Instant, timeZone: string): (t: Instant) => number {
  if (lastIndexer?.now === now && lastIndexer.timeZone === timeZone) return lastIndexer.of;
  const starts = Array.from({ length: BASELINE_DAYS + 1 }, (_, k) => addDays(now, -k, timeZone));
  const oldest = starts[BASELINE_DAYS] ?? now;
  const of = (t: Instant): number => {
    if (t > now || t < oldest) return dayDiff(now, t, timeZone);
    let lo = 0;
    let hi = BASELINE_DAYS;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((starts[mid] ?? 0) <= t) hi = mid;
      else lo = mid + 1;
    }
    return lo === 0 ? 0 : -lo;
  };
  lastIndexer = { now, timeZone, of };
  return of;
}

export function isPlausible(metric: HealthMetric, value: number): boolean {
  if (!Number.isFinite(value)) return false;
  const r = PLAUSIBLE[metric];
  return !r || (value >= r[0] && value <= r[1]);
}

/**
 * The source with most days of believable data in the last 14 local days (newest sample breaks a tie), else in the last
 * 60. Sources with data today or yesterday go first, so a device that has gone quiet does not hold the metric.
 */
export function primarySource(samples: HealthSample[], metric: HealthMetric, now: Instant, timeZone: string): string | undefined {
  const dayOf = dayIndexer(now, timeZone);
  const usable = samples
    .filter(s => s.metric === metric && s.end <= now && isPlausible(metric, s.value))
    .map(s => ({ s, day: dayOf(s.end) }));
  const pick = (window: number): string | undefined => {
    const bySource = new Map<string, { days: Set<number>; newest: Instant }>();
    for (const { s, day } of usable) {
      if (day <= -window) continue;
      const e = bySource.get(s.source) ?? { days: new Set<number>(), newest: 0 };
      e.days.add(day);
      e.newest = Math.max(e.newest, s.end);
      bySource.set(s.source, e);
    }
    let best: string | undefined;
    let bestDays = 0;
    let bestNewest = 0;
    // A device that has gone quiet gives way to one still writing, so a switch does not wait a week.
    const entries = [...bySource].sort(([a], [b]) => a.localeCompare(b));
    const recent = entries.filter(([, e]) => [...e.days].some(d => d > -PRIMARY_SILENT_DAYS));
    for (const [source, e] of recent.length ? recent : entries) {
      if (e.days.size > bestDays || (e.days.size === bestDays && e.newest > bestNewest)) {
        best = source; bestDays = e.days.size; bestNewest = e.newest;
      }
    }
    return best;
  };
  return pick(PRIMARY_WINDOW_DAYS) ?? pick(BASELINE_DAYS);
}

/** The longest believable night per local day, from any source: the HRV gate asks how long the person slept, not who measured it. */
function asleepByDay(samples: HealthSample[], now: Instant, timeZone: string): Map<number, number> {
  const out = new Map<number, number>();
  for (const s of samples) {
    if (s.metric !== 'sleep_duration' || s.end > now || !isPlausible('sleep_duration', s.value)) continue;
    const day = dayIndexer(now, timeZone)(s.end);
    out.set(day, Math.max(out.get(day) ?? 0, s.value));
  }
  return out;
}

/**
 * One entry per local day (0 is today) up to `now`, primary source only. A corrupt sample is dropped on its own, so it
 * behaves exactly like one that was never written; a day left with nothing believable reads `rejected`.
 *
 * Far from the person's history, direction decides. A reading that looks better than usual is dropped: nothing should
 * make a day look good on a glitch. A reading that looks worse counts, because a sick morning is exactly what the model
 * is for, but stays out of the baseline so it does not move the person's range. Three days in a row in one direction
 * are a real shift: from the third on they count, and all of them join the baseline.
 */
export function gatedDaily(samples: HealthSample[], metric: HealthMetric, now: Instant, timeZone: string): Map<number, GatedDay> {
  const dayOf = dayIndexer(now, timeZone);
  const primary = primarySource(samples, metric, now, timeZone);
  const kept = new Map<number, { value: number; end: Instant; source: string }>();
  const corrupt = new Map<number, GatedDay>();
  for (const s of samples) {
    if (s.metric !== metric || s.end > now || (primary != null && s.source !== primary)) continue;
    const day = dayOf(s.end);
    if (!isPlausible(metric, s.value)) {
      corrupt.set(day, { value: s.value, source: s.source, quality: 'rejected', inBaseline: false });
      continue;
    }
    const prev = kept.get(day);
    // Steps: sum within the day. Everything else: latest sample of the day.
    if (metric === 'steps') kept.set(day, { value: (prev?.value ?? 0) + s.value, end: Math.max(prev?.end ?? 0, s.end), source: s.source });
    else if (!prev || s.end > prev.end) kept.set(day, { value: s.value, end: s.end, source: s.source });
  }

  const nights = metric === 'hrv_rmssd' ? asleepByDay(samples, now, timeZone) : null;
  const gated = GATED_METRICS.includes(metric);
  const scale = metric === 'hrv_rmssd' ? Math.log : (x: number) => x;
  const higherIsBetter = metric === 'hrv_rmssd';
  const out = new Map<number, GatedDay>(corrupt);
  const history: { day: number; scaled: number }[] = [];
  const empty = (): OutlierRun => ({ direction: 0, days: [], shifted: false });
  let run = empty();
  for (const [day, { value, source }] of [...kept].sort(([a], [b]) => a - b)) {
    const night = nights?.get(day);
    if (!isPlausible(metric, value) || (night != null && night < HRV_MIN_ASLEEP_MIN)) {
      out.set(day, { value, source, quality: 'rejected', inBaseline: false });
      continue;
    }
    const scaled = scale(value);
    const reference = history.filter(a => a.day >= day - BASELINE_DAYS).map(a => a.scaled);
    const z = gated && reference.length >= OUTLIER_MIN_DAYS ? modifiedZ(scaled, reference, OUTLIER_MAD_FLOOR[metric] ?? 0) : undefined;
    if (z == null || Math.abs(z) <= OUTLIER_Z) {
      run = empty();
      history.push({ day, scaled });
      out.set(day, { value, source, quality: 'ok', inBaseline: true });
      continue;
    }
    const direction = Math.sign(z);
    if (run.direction !== direction) run = { ...empty(), direction };
    run.days.push({ day, scaled });
    if (run.days.length >= SHIFT_RUN_DAYS) run.shifted = true;
    const looksBetter = direction > 0 === higherIsBetter;
    out.set(day, { value, source, quality: run.shifted || !looksBetter ? 'ok' : 'rejected', inBaseline: run.shifted });
    if (run.shifted) {
      for (const d of run.days) {
        history.push(d);
        const entry = out.get(d.day);
        if (entry) entry.inBaseline = true;
      }
      run.days = [];
    }
  }
  return out;
}
