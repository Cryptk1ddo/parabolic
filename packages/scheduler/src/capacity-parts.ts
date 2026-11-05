/**
 * Capacity parts: the same number as `createCapacityModel(...).at(t).value`, split into the steps that make it.
 * Every step uses the model's own arithmetic (`recoverySteps`, `circadian`, `inertiaFactor`, `meetingLoadPenalty`),
 * so the explanation and the number cannot disagree. Pure: inputs in, parts out.
 *
 * Any change to the readiness model has to change this file in the same commit.
 */
import { MINUTE, minuteOfDay, startOfDay, type Confidence, type Instant } from '@parabolic/shared';
import {
  NEUTRAL_READINESS, REFERENCE_WAKE_HOUR, circadian, createCapacityModel, inertiaFactor, meetingLoadPenalty,
  meetingMinutesLeft, recoverySteps, subjectiveScore, type CapacityInputs,
} from './capacity';
import { computeBaseline, signalsForDay, wakeTime } from './signals';

export type CapacityPartKey = 'sleep' | 'hrv' | 'resting_hr' | 'sleep_consistency' | 'movement'
  | 'check_in' | 'time_of_day' | 'meetings' | 'limit';

export interface CapacityPart {
  key: CapacityPartKey;
  /** Exact points on the capacity scale. */
  points: number;
  /** Whole points after largest-remainder rounding. */
  shown: number;
  /** No reading or no baseline: 0 points, drawn dashed. */
  missing: boolean;
  /** What the explanation needs, so text and number cannot disagree. */
  facts: { value?: number; baseline?: number; energy?: number; fatigue?: number; score?: number; weight?: number; minutesLeft?: number };
}

export interface CapacityBreakdown {
  start: number;
  parts: CapacityPart[];
  value: number;
  /** Sum of `shown` over the five signal keys. */
  bodyShown: number;
  confidence: Confidence;
  usedSignals: number;
  hasCheckIn: boolean;
}

const SIGNAL_KEYS: CapacityPartKey[] = ['sleep', 'hrv', 'resting_hr', 'sleep_consistency', 'movement'];
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Remove floating-point dust so that a value like -4.000000000000001 does not floor to -5. */
const tidy = (v: number) => Math.round(v * 1e9) / 1e9;

/** Whole numbers that add up to `target`, each within one step of its exact value (largest remainder). */
function apportion(exact: number[], target: number): number[] {
  const n = exact.length;
  if (!n) return [];
  const out = exact.map(v => Math.floor(tidy(v)));
  const rem = exact.map((v, i) => tidy(v) - out[i]!);
  let d = target - out.reduce((a, b) => a + b, 0);
  const order = [...rem.keys()];
  if (d >= 0) order.sort((a, b) => rem[b]! - rem[a]! || a - b);
  else order.sort((a, b) => rem[a]! - rem[b]! || a - b);
  const step = d >= 0 ? 1 : -1;
  for (let k = 0; d !== 0; k++, d -= step) out[order[k % n]!]! += step;
  return out.map(v => v + 0); // no negative zero
}

export function capacityParts(input: CapacityInputs, t: Instant): CapacityBreakdown {
  const { settings, asOf } = input;
  const tz = settings.timeZone;
  const est = createCapacityModel(input).at(t);
  const signals = signalsForDay(input.samples, input.reports, asOf, tz);
  const baseline = computeBaseline(input.samples, asOf, tz);
  const rec = settings.adaptToHealth ? recoverySteps(signals, baseline) : { steps: [], delta: 0, used: [] as string[], missing: [] as string[] };
  const hasSignals = rec.used.length > 0;
  const sub = subjectiveScore(signals);
  const sameDay = startOfDay(t, tz) === startOfDay(asOf, tz);

  // The four cases of the readiness formula.
  let start: number;
  let weight = 1;
  if (hasSignals && sub != null) { start = 50; weight = 0.5; }
  else if (hasSignals) start = 50;
  else if (sub != null) start = sub;
  else start = NEUTRAL_READINESS;
  // Beyond today the model regresses halfway to neutral; the steps shrink by the same half.
  const regress = sameDay ? 1 : 0.5;
  const base = est.readiness;
  if (!sameDay) start = Math.round((start + NEUTRAL_READINESS) / 2);

  const parts: CapacityPart[] = [];
  const signalPart = (key: CapacityPartKey): CapacityPart => {
    const step = rec.steps.find(s => s.key === key);
    if (!step) return { key, points: 0, shown: 0, missing: true, facts: {} };
    return {
      key, points: step.delta * weight * regress, shown: 0, missing: false,
      facts: { value: step.value, ...(step.baseline != null ? { baseline: step.baseline } : {}), weight },
    };
  };
  for (const key of SIGNAL_KEYS) parts.push(signalPart(key));

  // With a check-in alone, the check-in is the start and adds nothing on top of it.
  const checkInPoints = hasSignals && sub != null ? 0.5 * (sub - 50) * regress : 0;
  parts.push(sub == null
    ? { key: 'check_in', points: 0, shown: 0, missing: true, facts: {} }
    : {
      key: 'check_in', points: checkInPoints, shown: 0, missing: false,
      facts: {
        score: sub, weight: hasSignals ? 0.5 : 1,
        ...(signals.energy != null ? { energy: signals.energy } : {}),
        ...(signals.fatigue != null ? { fatigue: signals.fatigue } : {}),
      },
    });

  // Time of day: base × (factor − 1), the factor including wake inertia.
  const wake = settings.adaptToHealth ? wakeTime(input.samples, asOf, tz) : null;
  const wakeHour = wake != null ? minuteOfDay(wake, tz) / 60 : REFERENCE_WAKE_HOUR;
  const shape = circadian(minuteOfDay(t, tz) / 60 - (wakeHour - REFERENCE_WAKE_HOUR));
  const inertia = sameDay && wake != null ? inertiaFactor((t - wake) / MINUTE) : 1;
  const factor = (0.8 + 0.2 * shape) * inertia;
  parts.push({ key: 'time_of_day', points: base * (factor - 1), shown: 0, missing: false, facts: { value: factor } });

  const penalty = meetingLoadPenalty(input.events, t, tz);
  parts.push({
    key: 'meetings', points: -penalty, shown: 0, missing: false,
    facts: { minutesLeft: Math.round(meetingMinutesLeft(input.events, t, tz)) },
  });

  // Limit: what the clamps took away or added. The recovery score is held to 8-100, the result to 5-100.
  const rawScore = 50 + rec.delta;
  const recoveryClamp = hasSignals ? (clamp(rawScore, 8, 100) - rawScore) * weight * regress : 0;
  const finalClamp = est.exact - (base * factor - penalty);
  const limit = recoveryClamp + finalClamp;
  if (Math.abs(limit) > 1e-9) parts.push({ key: 'limit', points: limit, shown: 0, missing: false, facts: {} });

  // Round so that start + Σ shown === value.
  const live = parts.filter(p => !p.missing);
  const rounded = apportion(live.map(p => p.points), est.value - start);
  live.forEach((p, i) => { p.shown = rounded[i]!; });

  return {
    start,
    parts,
    value: est.value,
    bodyShown: parts.filter(p => SIGNAL_KEYS.includes(p.key)).reduce((a, p) => a + p.shown, 0),
    confidence: est.confidence,
    usedSignals: rec.used.length,
    hasCheckIn: sub != null,
  };
}
