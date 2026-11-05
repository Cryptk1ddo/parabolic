/**
 * Capacity parts: the same number as `createCapacityModel(...).at(t).value`, split into the steps that make it.
 * Every step uses the model's own arithmetic (`recoverySteps`, `circadian`, `inertiaFactor`, `meetingLoadPenalty`),
 * so the explanation and the number cannot disagree. Pure: inputs in, parts out.
 *
 * Any change to the readiness model has to change this file in the same commit.
 */
import { MINUTE, minuteOfDay, startOfDay, type Confidence, type Instant } from '@parabolic/shared';
import {
  REFERENCE_WAKE_HOUR, circadian, clampRecovery, createCapacityModel, inertiaFactor, meetingLoadPenalty,
  meetingMinutesLeft, readinessCase, recoverySteps, regressToNeutral, regressToNeutralExact, shapeFactor, subjectiveScore, type CapacityInputs,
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
  facts: {
    value?: number; baseline?: number; energy?: number; fatigue?: number; score?: number; weight?: number; minutesLeft?: number;
    /** HRV and resting heart rate only: there is a reading but not enough earlier days for a baseline. The part stays missing, at 0 points. */
    learning?: boolean;
    /** Earlier days the baseline has so far (with `learning`). */
    daysSoFar?: number;
    /** Sleep only: no personal baseline yet, so the model counted it against 7 hours. */
    baselineIsDefault?: boolean;
  };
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

  // The four cases of the readiness formula, shared with the model.
  const rc = readinessCase(hasSignals ? 0 : null, sub, rec.used.length);
  const weight = rc.weight;
  // Beyond today the model regresses halfway to neutral; the steps shrink by the share that survives.
  const regress = sameDay ? 1 : regressToNeutralExact(1) - regressToNeutralExact(0);
  const base = est.readiness;
  const start = sameDay ? rc.start : regressToNeutral(rc.start);

  const parts: CapacityPart[] = [];
  const signalPart = (key: CapacityPartKey): CapacityPart => {
    const step = rec.steps.find(s => s.key === key);
    const own = key === 'hrv' ? { reading: signals.hrvMs, days: baseline.days.hrv_rmssd } : key === 'resting_hr' ? { reading: signals.restingHr, days: baseline.days.resting_hr } : null;
    if (!step) {
      if (!own) return { key, points: 0, shown: 0, missing: true, facts: {} };
      // A reading without a baseline is not "no reading": it stays neutral (0 points) but says it is learning.
      const learning = settings.adaptToHealth && own.reading != null;
      return { key, points: 0, shown: 0, missing: true, facts: learning ? { learning: true, value: own.reading!, daysSoFar: own.days ?? 0 } : { learning: false } };
    }
    return {
      key, points: step.delta * weight * regress, shown: 0, missing: false,
      facts: {
        value: step.value, ...(step.baseline != null ? { baseline: step.baseline } : {}), weight,
        ...(own ? { learning: false } : {}), ...(key === 'sleep' ? { baselineIsDefault: baseline.sleepMin == null } : {}),
      },
    };
  };
  for (const key of SIGNAL_KEYS) parts.push(signalPart(key));

  // With a check-in alone, the check-in is the start and adds nothing on top of it.
  const checkInPoints = sub != null ? rc.checkInWeight * (sub - 50) * regress : 0;
  parts.push(sub == null
    ? { key: 'check_in', points: 0, shown: 0, missing: true, facts: {} }
    : {
      key: 'check_in', points: checkInPoints, shown: 0, missing: false,
      facts: {
        score: sub, weight: hasSignals ? rc.checkInWeight : 1,
        ...(signals.energy != null ? { energy: signals.energy } : {}),
        ...(signals.fatigue != null ? { fatigue: signals.fatigue } : {}),
      },
    });

  // Time of day: base × (factor − 1), the factor including wake inertia.
  const wake = settings.adaptToHealth ? wakeTime(input.samples, asOf, tz) : null;
  const wakeHour = wake != null ? minuteOfDay(wake, tz) / 60 : REFERENCE_WAKE_HOUR;
  const shape = circadian(minuteOfDay(t, tz) / 60 - (wakeHour - REFERENCE_WAKE_HOUR));
  const inertia = sameDay && wake != null ? inertiaFactor((t - wake) / MINUTE) : 1;
  const factor = shapeFactor(shape) * inertia;
  parts.push({ key: 'time_of_day', points: base * (factor - 1), shown: 0, missing: false, facts: { value: factor } });

  const penalty = meetingLoadPenalty(input.events, t, tz);
  parts.push({
    key: 'meetings', points: -penalty, shown: 0, missing: false,
    facts: { minutesLeft: Math.round(meetingMinutesLeft(input.events, t, tz)) },
  });

  // Limit: what the clamps took away or added. The recovery score is held to 8-100, the result to 5-100.
  const rawScore = 50 + rec.delta;
  const recoveryClamp = hasSignals ? (clampRecovery(rawScore) - rawScore) * weight * regress : 0;
  const finalClamp = est.exact - (base * factor - penalty);
  const limit = recoveryClamp + finalClamp;
  if (Math.abs(limit) > 1e-9) parts.push({ key: 'limit', points: limit, shown: 0, missing: false, facts: {} });

  // Round so that start + Σ shown === value.
  // The leftover (under two points) goes only to parts that have points; a part at exactly 0 stays 0.
  const live = parts.filter(p => !p.missing);
  const movable = live.filter(p => Math.abs(p.points) > 1e-9);
  const share = movable.length ? movable : live;
  const rounded = apportion(share.map(p => p.points), est.value - start);
  share.forEach((p, i) => { p.shown = rounded[i]!; });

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
