/**
 * Per-day health signals: one value per local day per metric, personal baselines and today's readings.
 * Pure: samples in, values out (AGENTS.md rule 1). Moved unchanged from capacity.ts (PAR-075).
 */
import {
  MINUTE, addDays, dayDiff, startOfDay,
  type HealthMetric, type HealthSample, type Instant, type SubjectiveReport,
} from '@parabolic/shared';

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

export function median(xs: number[]): number | undefined {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
}

/**
 * One value per calendar day per metric. Duplicate samples from several
 * sources on the same day are not summed; the highest-quality source wins,
 * then the most recent sample.
 */
export function dailyValues(samples: HealthSample[], metric: HealthMetric, timeZone: string, ref: Instant): Map<number, number> {
  const rank = (q?: string) => (q === 'high' ? 3 : q === 'medium' ? 2 : q === 'low' ? 1 : 2);
  const bySourceDay = new Map<string, { day: number; value: number; q: number; end: Instant }>();
  for (const s of samples) {
    if (s.metric !== metric) continue;
    const day = dayDiff(ref, s.end, timeZone);
    const key = `${s.source}|${day}`;
    const prev = bySourceDay.get(key);
    // Steps: sum within one source and day. Everything else: latest sample of the day.
    if (metric === 'steps') {
      bySourceDay.set(key, { day, value: (prev?.value ?? 0) + s.value, q: rank(s.quality), end: Math.max(prev?.end ?? 0, s.end) });
    } else if (!prev || s.end > prev.end) {
      bySourceDay.set(key, { day, value: s.value, q: rank(s.quality), end: s.end });
    }
  }
  const out = new Map<number, { value: number; q: number; end: Instant }>();
  for (const v of bySourceDay.values()) {
    const cur = out.get(v.day);
    if (!cur || v.q > cur.q || (v.q === cur.q && v.end > cur.end)) out.set(v.day, v);
  }
  return new Map([...out].map(([d, v]) => [d, v.value]));
}

/** Personal baseline from the `days` calendar days before `now` (today excluded). */
export function computeBaseline(samples: HealthSample[], now: Instant, timeZone: string, days = 28): PhysioBaseline {
  const res: PhysioBaseline = { days: {} };
  const pick = (metric: HealthMetric) => {
    const vals = [...dailyValues(samples, metric, timeZone, now)].filter(([d]) => d < 0 && d >= -days).map(([, v]) => v);
    res.days[metric] = vals.length;
    return vals.length >= MIN_BASELINE_DAYS ? median(vals) : undefined;
  };
  res.sleepMin = pick('sleep_duration');
  res.hrvMs = pick('hrv_rmssd');
  res.restingHr = pick('resting_hr');
  return res;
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
  const sleeps = samples.filter(s => s.metric === 'sleep_duration' && s.end <= now && s.end >= day0 - 3 * 60 * MINUTE && s.end < addDays(now, 1, timeZone));
  if (!sleeps.length) return null;
  return sleeps.reduce((a, b) => (b.end > a.end ? b : a)).end;
}
