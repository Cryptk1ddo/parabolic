/**
 * Which readings count. One primary source per metric, and a reading outside the plausible range, from a night too
 * short to trust, or far outside the person's own history is rejected. Rejected means missing: it never lowers
 * capacity (AGENTS.md rule 6). Every consumer of per-day values goes through `gatedDaily`.
 */
import { dayDiff, type HealthMetric, type HealthSample, type Instant } from '@parabolic/shared';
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

export interface GatedDay { value: number; source: string; quality: 'ok' | 'rejected' }

export function isPlausible(metric: HealthMetric, value: number): boolean {
  if (!Number.isFinite(value)) return false;
  const r = PLAUSIBLE[metric];
  return !r || (value >= r[0] && value <= r[1]);
}

/** The source with most days of believable data in the last 14 local days (newest sample breaks a tie), else in the last 60. */
export function primarySource(samples: HealthSample[], metric: HealthMetric, now: Instant, timeZone: string): string | undefined {
  const usable = samples
    .filter(s => s.metric === metric && s.end <= now && isPlausible(metric, s.value))
    .map(s => ({ s, day: dayDiff(now, s.end, timeZone) }));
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
    for (const [source, e] of [...bySource].sort(([a], [b]) => a.localeCompare(b))) {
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
    const day = dayDiff(now, s.end, timeZone);
    out.set(day, Math.max(out.get(day) ?? 0, s.value));
  }
  return out;
}

/**
 * One entry per local day (0 is today) up to `now`, primary source only. A corrupt sample is dropped on its own, so it
 * behaves exactly like one that was never written; a day left with nothing believable reads `rejected`.
 * Each day is judged only against the days before it, so its verdict never changes later.
 */
export function gatedDaily(samples: HealthSample[], metric: HealthMetric, now: Instant, timeZone: string): Map<number, GatedDay> {
  const primary = primarySource(samples, metric, now, timeZone);
  const kept = new Map<number, { value: number; end: Instant; source: string }>();
  const corrupt = new Map<number, GatedDay>();
  for (const s of samples) {
    if (s.metric !== metric || s.end > now || (primary != null && s.source !== primary)) continue;
    const day = dayDiff(now, s.end, timeZone);
    if (!isPlausible(metric, s.value)) {
      corrupt.set(day, { value: s.value, source: s.source, quality: 'rejected' });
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
  const out = new Map<number, GatedDay>(corrupt);
  const accepted: { day: number; scaled: number }[] = [];
  for (const [day, { value, source }] of [...kept].sort(([a], [b]) => a - b)) {
    let ok = isPlausible(metric, value);
    const night = nights?.get(day);
    if (night != null && night < HRV_MIN_ASLEEP_MIN) ok = false;
    if (ok && gated) {
      const history = accepted.filter(a => a.day >= day - BASELINE_DAYS).map(a => a.scaled);
      const z = history.length >= OUTLIER_MIN_DAYS ? modifiedZ(scale(value), history) : undefined;
      if (z != null && Math.abs(z) > OUTLIER_Z) ok = false;
    }
    if (ok) accepted.push({ day, scaled: scale(value) });
    out.set(day, { value, source, quality: ok ? 'ok' : 'rejected' });
  }
  return out;
}
