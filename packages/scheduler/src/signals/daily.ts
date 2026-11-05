/**
 * Per-day health signals: one value per local day per metric, personal baselines and today's readings.
 * Pure: samples in, values out (AGENTS.md rule 1).
 */
import {
  MINUTE, addDays, dayDiff, startOfDay,
  type HealthMetric, type HealthSample, type Instant, type SubjectiveReport,
} from '@parabolic/shared';
import { BASELINE_DAYS, gatedDaily, isPlausible, primarySource } from './quality';
import { median } from './stats';

export interface DailySignals {
  sleepMin?: number;
  sleepConsistency?: number;
  hrvMs?: number;
  restingHr?: number;
  steps?: number;
  energy?: number;
  fatigue?: number;
}

export interface PhysioBaseline {
  sleepMin?: number;
  hrvMs?: number;
  restingHr?: number;
  /** Number of days that contributed, per metric. */
  days: Partial<Record<HealthMetric, number>>;
}

export const MIN_BASELINE_DAYS = 5; // research: heur.min_baseline_days

/** One value per local day for a metric: the readings that pass the quality gates, from the primary source. */
export function dailyValues(samples: HealthSample[], metric: HealthMetric, timeZone: string, ref: Instant): Map<number, number> {
  const out = new Map<number, number>();
  for (const [day, d] of gatedDaily(samples, metric, ref, timeZone)) if (d.quality === 'ok') out.set(day, d.value);
  return out;
}

/** Personal baseline from the `days` calendar days before `now` (today excluded). */
export function computeBaseline(samples: HealthSample[], now: Instant, timeZone: string, days = BASELINE_DAYS): PhysioBaseline {
  const res: PhysioBaseline = { days: {} };
  const pick = (metric: HealthMetric) => {
    const vals = [...gatedDaily(samples, metric, now, timeZone)].filter(([d, g]) => g.inBaseline && d < 0 && d >= -days).map(([, g]) => g.value);
    res.days[metric] = vals.length;
    return vals.length >= MIN_BASELINE_DAYS ? median(vals) : undefined;
  };
  res.sleepMin = pick('sleep_duration');
  res.hrvMs = pick('hrv_rmssd');
  res.restingHr = pick('resting_hr');
  return res;
}

export interface UsualBand {
  /** The 10th and 90th percentile of the baseline's days. */
  lo: number;
  hi: number;
  /** The median, the same value `computeBaseline` returns. */
  centre: number;
  /** Days that went into it. */
  days: number;
}

/** A value `q` of the way through sorted values, interpolating between neighbours. */
function quantile(sorted: number[], q: number): number {
  const i = (sorted.length - 1) * q;
  const f = Math.floor(i);
  return sorted[f]! + (sorted[Math.min(f + 1, sorted.length - 1)]! - sorted[f]!) * (i - f);
}

/**
 * The span a person's readings usually fall in, from exactly the days `computeBaseline` takes its median from (the
 * 60 days before today that may shape the baseline). Null exactly when the baseline is null, so a page and the model
 * can never disagree about whether a usual exists.
 */
export function usualBand(samples: HealthSample[], metric: HealthMetric, now: Instant, timeZone: string, days = BASELINE_DAYS): UsualBand | null {
  const vals = [...gatedDaily(samples, metric, now, timeZone)]
    .filter(([d, g]) => g.inBaseline && d < 0 && d >= -days)
    .map(([, g]) => g.value)
    .sort((a, b) => a - b);
  if (vals.length < MIN_BASELINE_DAYS) return null;
  return { lo: quantile(vals, 0.1), hi: quantile(vals, 0.9), centre: median(vals)!, days: vals.length };
}

/**
 * One value per local day for the last `days` days, oldest first and today last; `undefined` where there is
 * no reading. The same de-duplication as the baseline, so a chart never shows a number the model did not use.
 */
export function dailySeries(samples: HealthSample[], metric: HealthMetric, timeZone: string, now: Instant, days: number): (number | undefined)[] {
  const byDay = dailyValues(samples.filter(s => s.end <= now), metric, timeZone, now);
  return Array.from({ length: days }, (_, i) => byDay.get(i - (days - 1)));
}

/** Today's signals: last night's sleep and the latest readings and self-report of the current local day, up to `now`. */
export function signalsForDay(samples: HealthSample[], reports: SubjectiveReport[], now: Instant, timeZone: string): DailySignals {
  const visible = samples.filter(s => s.end <= now);
  const today = (m: HealthMetric) => dailyValues(visible, m, timeZone, now).get(0);
  const report = [...reports]
    .filter(r => r.recordedAt <= now && dayDiff(now, r.recordedAt, timeZone) === 0)
    .sort((a, b) => b.recordedAt - a.recordedAt)[0];
  return {
    sleepMin: today('sleep_duration'),
    sleepConsistency: today('sleep_consistency'),
    hrvMs: today('hrv_rmssd'),
    restingHr: today('resting_hr'),
    steps: today('steps'),
    energy: report?.energy,
    fatigue: report?.fatigue,
  };
}

/** End of last night's sleep on the local day containing `now`, from sleep samples visible at `now`. */
export function wakeTime(samples: HealthSample[], now: Instant, timeZone: string): Instant | null {
  const day0 = startOfDay(now, timeZone);
  const primary = primarySource(samples, 'sleep_duration', now, timeZone);
  const sleeps = samples.filter(s => s.metric === 'sleep_duration' && s.source === primary && isPlausible('sleep_duration', s.value) && s.end <= now && s.end >= day0 - 3 * 60 * MINUTE && s.end < addDays(now, 1, timeZone));
  if (!sleeps.length) return null;
  return sleeps.reduce((a, b) => (b.end > a.end ? b : a)).end;
}
