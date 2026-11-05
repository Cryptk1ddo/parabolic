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
  MINUTE, addDays, minuteOfDay, startOfDay,
  type Confidence, type EngineSettings, type FixedEvent, type HealthSample, type Instant, type SubjectiveReport,
} from '@parabolic/shared';
import { computeBaseline, signalsForDay, wakeTime, type DailySignals, type PhysioBaseline } from './signals';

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

export const NEUTRAL_READINESS = 65; // research: heur.labels

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function capacityLabel(v: number): CapacityLabel {
  return v >= 80 ? 'Peak' : v >= 65 ? 'Strong' : v >= 50 ? 'Steady' : v >= 35 ? 'Low' : 'Recover';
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

export interface RecoveryResult {
  score: number | null;
  used: string[];
  missing: string[];
}

/** One signal's share of the recovery delta, before the 50-point start and before any weighting. */
export interface RecoveryStep {
  key: 'sleep' | 'hrv' | 'resting_hr' | 'sleep_consistency' | 'movement';
  /** Points on the recovery scale. */
  delta: number;
  /** Today's reading and what it is compared with. */
  value: number;
  baseline?: number;
}

export interface RecoverySteps {
  steps: RecoveryStep[];
  /** Sum of the steps, in the order `recoveryScore` has always added them. */
  delta: number;
  used: string[];
  missing: string[];
}

/** The arithmetic of `recoveryScore`, step by step, so a breakdown can never drift from the score. */
export function recoverySteps(s: DailySignals, b: PhysioBaseline): RecoverySteps {
  const steps: RecoveryStep[] = [];
  const used: string[] = [];
  const missing: string[] = [];
  if (s.sleepMin != null) {
    // Relative to the personal norm when known, else to 7 hours.
    const ref = b.sleepMin ?? 420;
    steps.push({ key: 'sleep', delta: ((s.sleepMin - ref) / 60) * 12, value: s.sleepMin, baseline: ref });
    used.push('sleep');
  } else missing.push('sleep');
  if (s.hrvMs != null && b.hrvMs) {
    steps.push({ key: 'hrv', delta: ((s.hrvMs - b.hrvMs) / b.hrvMs) * 100 * 0.9, value: s.hrvMs, baseline: b.hrvMs });
    used.push('hrv');
  } else missing.push(s.hrvMs != null ? 'HRV baseline' : 'HRV');
  if (s.restingHr != null && b.restingHr) {
    steps.push({ key: 'resting_hr', delta: -((s.restingHr - b.restingHr) * 2.5), value: s.restingHr, baseline: b.restingHr });
    used.push('resting HR');
  } else missing.push(s.restingHr != null ? 'resting HR baseline' : 'resting HR');
  if (s.sleepConsistency != null) {
    steps.push({ key: 'sleep_consistency', delta: (s.sleepConsistency - 70) * 0.3, value: s.sleepConsistency, baseline: 70 });
    used.push('sleep consistency');
  }
  if (s.steps != null) {
    steps.push({ key: 'movement', delta: s.steps > 6000 ? 2 : s.steps < 2500 ? -2 : 0, value: s.steps });
    used.push('movement');
  }
  let delta = 0;
  for (const st of steps) delta += st.delta;
  return { steps, delta, used, missing };
}

export function recoveryScore(s: DailySignals, b: PhysioBaseline): RecoveryResult {
  const { delta, used, missing } = recoverySteps(s, b);
  if (!used.length) return { score: null, used, missing };
  return { score: Math.round(clampRecovery(50 + delta)), used, missing };
}

/** The recovery score is held to 8-100. */
export function clampRecovery(v: number): number {
  return clamp(v, 8, 100);
}

export function subjectiveScore(s: DailySignals): number | null {
  if (s.energy == null && s.fatigue == null) return null;
  if (s.energy != null && s.fatigue != null) return Math.round(clamp(s.energy * 0.7 + (100 - s.fatigue) * 0.3, 0, 100));
  return Math.round(clamp(s.energy ?? 100 - (s.fatigue ?? 50), 0, 100));
}

/** Minutes of meetings still ahead on the local day after t. */
export function meetingMinutesLeft(events: FixedEvent[], t: Instant, timeZone: string): number {
  const dayEnd = addDays(t, 1, timeZone);
  return events
    .filter(e => e.kind === 'meeting' && e.end > t && e.start < dayEnd)
    .reduce((a, e) => a + (e.end - Math.max(e.start, t)) / MINUTE, 0);
}

/** Minutes of meetings remaining today after t, beyond a 45-minute allowance, cost up to 5 points. */
export function meetingLoadPenalty(events: FixedEvent[], t: Instant, timeZone: string): number {
  return clamp((meetingMinutesLeft(events, t, timeZone) - 45) / 20, 0, 5);
}

/**
 * The four cases of the readiness formula. `start` and `weight` describe the same result as a sum:
 * readiness = start + weight * (recovery delta) + checkInWeight * (check-in - 50) before rounding.
 */
export interface ReadinessCase {
  readiness: number;
  confidence: Confidence;
  /** Where the sum starts: 50, the check-in score alone, or the neutral score. */
  start: number;
  /** Share of each signal step that counts: 0.5 beside a check-in, else 1. */
  weight: number;
  /** Share of (check-in - 50) that counts on top of `start`: 0.5 beside signals, else 0. */
  checkInWeight: number;
}

export function readinessCase(recovery: number | null, subjective: number | null, usedSignals: number): ReadinessCase {
  if (recovery != null && subjective != null) {
    return { readiness: Math.round(0.5 * recovery + 0.5 * subjective), confidence: usedSignals >= 3 ? 'high' : 'medium', start: 50, weight: 0.5, checkInWeight: 0.5 };
  }
  if (recovery != null) return { readiness: recovery, confidence: usedSignals >= 3 ? 'medium' : 'low', start: 50, weight: 1, checkInWeight: 0 };
  if (subjective != null) return { readiness: subjective, confidence: 'medium', start: subjective, weight: 1, checkInWeight: 0 };
  return { readiness: NEUTRAL_READINESS, confidence: 'low', start: NEUTRAL_READINESS, weight: 1, checkInWeight: 0 };
}

/** Beyond today, today's signals say little: halfway to neutral. Linear, so `regressToNeutralExact(1) - regressToNeutralExact(0)` is the share that survives. */
export function regressToNeutralExact(readiness: number): number {
  return (readiness + NEUTRAL_READINESS) / 2;
}
export function regressToNeutral(readiness: number): number {
  return Math.round(regressToNeutralExact(readiness));
}

/** How much of the base the time of day leaves: 0.8 at the lowest point of the day's rhythm, 1 at the highest. */
export function shapeFactor(shape: number): number {
  return 0.8 + 0.2 * shape;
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

  const { readiness, confidence } = readinessCase(rec.score, sub, rec.used.length);

  const wake = settings.adaptToHealth ? wakeTime(input.samples, asOf, tz) : null;
  const wakeHour = wake != null ? minuteOfDay(wake, tz) / 60 : REFERENCE_WAKE_HOUR;

  return {
    at(t: Instant): CapacityEstimate {
      const hour = minuteOfDay(t, tz) / 60;
      const sameDay = startOfDay(t, tz) === startOfDay(asOf, tz);
      // Beyond today, today's signals say little; regress halfway to neutral.
      const base = sameDay ? readiness : regressToNeutral(readiness);
      // The day's rhythm is anchored to when the user actually woke; other days assume the same wake hour.
      const shape = circadian(hour - (wakeHour - REFERENCE_WAKE_HOUR));
      const inertia = sameDay && wake != null ? inertiaFactor((t - wake) / MINUTE) : 1;
      const loadPenalty = meetingLoadPenalty(input.events, t, tz);
      const exact = clamp(base * shapeFactor(shape) * inertia - loadPenalty, 5, 100);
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


