/**
 * Capacity model: a probabilistic estimate of how demanding the work can
 * realistically be right now. It shapes suggestions; it never claims to
 * measure cognitive performance.
 *
 * Rules:
 *  - A missing signal contributes nothing (neutral). Unknown is not poor.
 *  - HRV and resting HR only count relative to the user's own baseline.
 *    Without a baseline they are reported as missing, not compared to population values.
 *  - Health signals are used only when settings.adaptToHealth is on.
 *
 * This file is the seam for the existing Capacity Engine: anything that
 * implements `CapacityModel` can replace `createCapacityModel`.
 */
import {
  MINUTE, addDays, dayDiff, minuteOfDay, startOfDay,
  type Confidence, type EngineSettings, type FixedEvent, type HealthMetric, type HealthSample, type Instant, type SubjectiveReport,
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

export interface CapacityEstimate {
  /** 5-100, rounded. */
  value: number;
  /** The same estimate before rounding, for curves and slopes. */
  exact: number;
  label: CapacityLabel;
  /** Recovery score from physiological signals, or null when unused or unavailable. */
  recovery: number | null;
  /** Score from self-report, or null when there is none today. */
  subjective: number | null;
  /** Before time-of-day and meeting-load adjustment. */
  readiness: number;
  confidence: Confidence;
  /** Human-readable names of signals that would have improved the estimate. */
  missing: string[];
  /** Points subtracted for meetings still ahead today. Energy without it is `value + loadPenalty`. */
  loadPenalty: number;
  /** When the user woke on this day, if known from sleep data. */
  wakeAt: Instant | null;
}

export type CapacityLabel = 'Peak' | 'Strong' | 'Steady' | 'Low' | 'Recover';

export interface CapacityModel {
  at(t: Instant): CapacityEstimate;
}

export const MIN_BASELINE_DAYS = 5; // research: heur.min_baseline_days
export const NEUTRAL_READINESS = 65; // research: heur.labels

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function capacityLabel(v: number): CapacityLabel {
  return v >= 80 ? 'Peak' : v >= 65 ? 'Strong' : v >= 50 ? 'Steady' : v >= 35 ? 'Low' : 'Recover';
}

function median(xs: number[]): number | undefined {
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
function dailyValues(samples: HealthSample[], metric: HealthMetric, timeZone: string, ref: Instant): Map<number, number> {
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

/**
 * Relative alertness by hour for someone who wakes at 07:00: morning peak, post-lunch dip,
 * late-afternoon second wind, evening decline. A population-shaped prior, shifted to the
 * user's actual wake time and later replaced by their own completion pattern.
 */
export const REFERENCE_WAKE_HOUR = 7; // research: heur.reference_wake
const CIRCADIAN: [number, number][] = [
  [0, 0.4], [6, 0.55], [8, 0.8], [10, 1], [12, 0.95], [14, 0.7], [15, 0.68], [16.5, 0.84], [18, 0.86], [20, 0.72], [22, 0.55], [24, 0.42],
];

/** Monotone cubic (Fritsch–Carlson) through the knots: smooth, no overshoot. */
const SLOPES = (() => {
  const n = CIRCADIAN.length;
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = CIRCADIAN[i]!;
    const [x1, y1] = CIRCADIAN[i + 1]!;
    d.push((y1 - y0) / (x1 - x0));
  }
  const m: number[] = [d[0]!];
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1]! * d[i]! <= 0 ? 0 : (d[i - 1]! + d[i]!) / 2);
  m.push(d[n - 2]!);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i]! / d[i]!;
    const b = m[i + 1]! / d[i]!;
    const h = a * a + b * b;
    if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]!; m[i + 1] = t * b * d[i]!; }
  }
  return m;
})();

export function circadian(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  for (let i = 1; i < CIRCADIAN.length; i++) {
    const [x0, y0] = CIRCADIAN[i - 1]!;
    const [x1, y1] = CIRCADIAN[i]!;
    if (h <= x1) {
      const w = x1 - x0;
      const t = (h - x0) / w;
      const t2 = t * t;
      const t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * w * SLOPES[i - 1]! + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * w * SLOPES[i]!;
    }
  }
  return 0.42;
}

/** Sleep inertia: grogginess after waking that fades with a ~36-minute time constant (≈95% gone after 110 min). */
export const INERTIA_DEPTH = 0.3; // research: circ.inertia
export const INERTIA_TAU_MIN = 36; // research: circ.inertia
export const INERTIA_END_MIN = 110; // research: circ.inertia
/** Multiplier while still asleep (before the recorded wake time). */
export const ASLEEP_FACTOR = 0.55; // research: heur.asleep_factor

export function inertiaFactor(minutesSinceWake: number): number {
  if (minutesSinceWake < 0) return ASLEEP_FACTOR;
  return 1 - INERTIA_DEPTH * Math.exp(-minutesSinceWake / INERTIA_TAU_MIN);
}

/** End of last night's sleep on the local day containing `now`, from sleep samples visible at `now`. */
export function wakeTime(samples: HealthSample[], now: Instant, timeZone: string): Instant | null {
  const day0 = startOfDay(now, timeZone);
  const sleeps = samples.filter(s => s.metric === 'sleep_duration' && s.end <= now && s.end >= day0 - 3 * 60 * MINUTE && s.end < addDays(now, 1, timeZone));
  if (!sleeps.length) return null;
  return sleeps.reduce((a, b) => (b.end > a.end ? b : a)).end;
}

export interface RecoveryResult {
  score: number | null;
  used: string[];
  missing: string[];
}

export function recoveryScore(s: DailySignals, b: PhysioBaseline): RecoveryResult {
  const used: string[] = [];
  const missing: string[] = [];
  let delta = 0;
  if (s.sleepMin != null) {
    // Relative to the personal norm when known, else to 7 hours.
    const ref = b.sleepMin ?? 420;
    delta += ((s.sleepMin - ref) / 60) * 12;
    used.push('sleep');
  } else missing.push('sleep');
  if (s.hrvMs != null && b.hrvMs) {
    delta += ((s.hrvMs - b.hrvMs) / b.hrvMs) * 100 * 0.9;
    used.push('hrv');
  } else missing.push(s.hrvMs != null ? 'HRV baseline' : 'HRV');
  if (s.restingHr != null && b.restingHr) {
    delta -= (s.restingHr - b.restingHr) * 2.5;
    used.push('resting HR');
  } else missing.push(s.restingHr != null ? 'resting HR baseline' : 'resting HR');
  if (s.sleepConsistency != null) {
    delta += (s.sleepConsistency - 70) * 0.3;
    used.push('sleep consistency');
  }
  if (s.steps != null) {
    delta += s.steps > 6000 ? 2 : s.steps < 2500 ? -2 : 0;
    used.push('movement');
  }
  if (!used.length) return { score: null, used, missing };
  return { score: Math.round(clamp(50 + delta, 8, 100)), used, missing };
}

export function subjectiveScore(s: DailySignals): number | null {
  if (s.energy == null && s.fatigue == null) return null;
  if (s.energy != null && s.fatigue != null) return Math.round(clamp(s.energy * 0.7 + (100 - s.fatigue) * 0.3, 0, 100));
  return Math.round(clamp(s.energy ?? 100 - (s.fatigue ?? 50), 0, 100));
}

/** Minutes of meetings remaining today after t, beyond a 45-minute allowance, cost up to 5 points. */
export function meetingLoadPenalty(events: FixedEvent[], t: Instant, timeZone: string): number {
  const dayEnd = addDays(t, 1, timeZone);
  const mins = events
    .filter(e => e.kind === 'meeting' && e.end > t && e.start < dayEnd)
    .reduce((a, e) => a + (e.end - Math.max(e.start, t)) / MINUTE, 0);
  return clamp((mins - 45) / 20, 0, 5);
}

export interface CapacityInputs {
  samples: HealthSample[];
  reports: SubjectiveReport[];
  events: FixedEvent[];
  settings: EngineSettings;
  /** Signals are read as of this instant (normally "now"). */
  asOf: Instant;
}

/** Default capacity model. Signals are frozen at `asOf`; only time of day and meeting load vary with `t`. */
export function createCapacityModel(input: CapacityInputs): CapacityModel {
  const { settings, asOf } = input;
  const tz = settings.timeZone;
  const signals = signalsForDay(input.samples, input.reports, asOf, tz);
  const baseline = computeBaseline(input.samples, asOf, tz);
  const rec = settings.adaptToHealth ? recoveryScore(signals, baseline) : { score: null, used: [], missing: [] };
  const sub = subjectiveScore(signals);
  const missing = [...rec.missing];
  if (sub == null) missing.push('energy check-in');

  let readiness: number;
  let confidence: Confidence;
  if (rec.score != null && sub != null) {
    readiness = Math.round(0.5 * rec.score + 0.5 * sub);
    confidence = rec.used.length >= 3 ? 'high' : 'medium';
  } else if (rec.score != null) {
    readiness = rec.score;
    confidence = rec.used.length >= 3 ? 'medium' : 'low';
  } else if (sub != null) {
    readiness = sub;
    confidence = 'medium';
  } else {
    readiness = NEUTRAL_READINESS;
    confidence = 'low';
  }

  const wake = settings.adaptToHealth ? wakeTime(input.samples, asOf, tz) : null;
  const wakeHour = wake != null ? minuteOfDay(wake, tz) / 60 : REFERENCE_WAKE_HOUR;

  return {
    at(t: Instant): CapacityEstimate {
      const hour = minuteOfDay(t, tz) / 60;
      const sameDay = startOfDay(t, tz) === startOfDay(asOf, tz);
      // Beyond today, today's signals say little; regress halfway to neutral.
      const base = sameDay ? readiness : Math.round((readiness + NEUTRAL_READINESS) / 2);
      // The day's rhythm is anchored to when the user actually woke; other days assume the same wake hour.
      const shape = circadian(hour - (wakeHour - REFERENCE_WAKE_HOUR));
      const inertia = sameDay && wake != null ? inertiaFactor((t - wake) / MINUTE) : 1;
      const loadPenalty = meetingLoadPenalty(input.events, t, tz);
      const exact = clamp(base * (0.8 + 0.2 * shape) * inertia - loadPenalty, 5, 100);
      const value = Math.round(exact);
      return {
        value,
        exact,
        label: capacityLabel(value),
        recovery: sameDay ? rec.score : null,
        subjective: sameDay ? sub : null,
        readiness: base,
        confidence: sameDay ? confidence : 'low',
        missing,
        loadPenalty: Math.round(loadPenalty * 10) / 10,
        wakeAt: sameDay ? wake : null,
      };
    },
  };
}

/** A fixed-value model, useful in tests and for a capacity supplied by another engine. */
export function constantCapacity(value: number, confidence: Confidence = 'medium'): CapacityModel {
  return {
    at: () => ({ value, exact: value, label: capacityLabel(value), recovery: null, subjective: null, readiness: value, confidence, missing: [], loadPenalty: 0, wakeAt: null }),
  };
}


