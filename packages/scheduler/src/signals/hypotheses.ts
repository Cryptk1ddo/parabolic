/**
 * Hypothesis features from Ray Peat's work (docs/research/peat.md), made testable on one person.
 * Each has a prior weight of 0, so on day 1 they change nothing: only calibration (spec section 8) may give one weight,
 * and only if it predicts that person's focus sessions better on held-out data. Nothing in `capacity.ts` reads this file.
 * A missing input makes the feature missing, never negative (rule 6). Pure: the clock and the place are arguments.
 */
import { MINUTE, minuteOfDay, sunTimes, startOfDay, addDays, type HealthSample, type Instant } from '@parabolic/shared';
import { dailySeries } from './daily';
import { sleepNights } from './sleep';

/** Days in each of the two windows a trend compares: the last 28 and the 28 before. research: peat.warmth */
export const TREND_DAYS = 28;
/** Readings each window needs before its mean counts. research: peat.warmth */
export const TREND_MIN_READINGS = 10;
/** Minutes before the habitual wake-up that count as early waking. research: peat.stress_rhythm */
export const EARLY_WAKE_MIN = 45;
/** Share of the night after which the lowest sleeping heart rate counts as late. research: peat.stress_rhythm */
export const LATE_NADIR_AT = 0.66;
/** Earlier nights that make up the habitual wake-up, and the least it needs. research: peat.stress_rhythm */
export const HABITUAL_NIGHTS = 14;
/** research: peat.stress_rhythm */
export const HABITUAL_MIN_NIGHTS = 5;
/** Days apart at which the length of the day is sampled to rank today's. research: peat.darkness */
export const PHOTOPERIOD_STEP_DAYS = 5;

export type HypothesisId = 'warmthTrend' | 'pulseTrend' | 'breathingTrend' | 'earlyMorningArousal' | 'darkWake' | 'shortDays';

export type HypothesisFeatures = Partial<Record<HypothesisId, number>>;

/** Prior weights: all 0, centred on 0 with SD 0.25 (spec section 7). research: peat.warmth, peat.pulse, peat.breathing, peat.stress_rhythm, peat.darkness */
export const HYPOTHESIS_PRIOR_WEIGHTS: Readonly<Record<HypothesisId, number>> = {
  warmthTrend: 0,
  pulseTrend: 0,
  breathingTrend: 0,
  earlyMorningArousal: 0,
  darkWake: 0,
  shortDays: 0,
};

/**
 * Points per unit of each feature, so one typical person-level SD of a feature is about 10 readiness points when its
 * weight is 1 (warmth 0.2 degC, pulse 2 bpm, breathing 0.5 per minute, 1 arousal point, 30 dark minutes, 0.25 of rank; 10 points per SD, i.e. 10 times the 1/SD z-score multipliers).
 * A heuristic scale, not a measured one; fixed constants, not per-person standardisation, so a stored weight means the
 * same in `hypothesisPoints` and in calibration. research: peat.warmth, peat.pulse, peat.breathing, peat.stress_rhythm, peat.darkness
 */
export const HYPOTHESIS_UNIT: Readonly<Record<HypothesisId, number>> = {
  warmthTrend: 50,
  pulseTrend: 5,
  breathingTrend: 20,
  earlyMorningArousal: 10,
  darkWake: 1 / 3,
  shortDays: 40,
};

export interface Place { lat: number; lon: number }

const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Mean of the last window minus the mean of the one before; undefined unless both have enough readings. */
function trend(samples: HealthSample[], metric: 'skin_temp_delta' | 'resting_hr' | 'respiratory_rate', now: Instant, tz: string): number | undefined {
  const series = dailySeries(samples, metric, tz, now, 2 * TREND_DAYS);
  const recent = series.slice(TREND_DAYS).filter((v): v is number => v != null);
  const before = series.slice(0, TREND_DAYS).filter((v): v is number => v != null);
  if (recent.length < TREND_MIN_READINGS || before.length < TREND_MIN_READINGS) return undefined;
  return mean(recent) - mean(before);
}

/** 1 if last night's wake-up was at least 45 minutes before the habitual one, else 0; undefined without enough earlier nights. */
function earlyWake(samples: HealthSample[], now: Instant, tz: string): number | undefined {
  const nights = sleepNights(samples, now, tz, HABITUAL_NIGHTS + 1);
  const last = nights.find(n => n.day === 0);
  const earlier = nights.filter(n => n.day < 0).map(n => minuteOfDay(n.wake, tz)).sort((a, b) => a - b);
  if (!last || earlier.length < HABITUAL_MIN_NIGHTS) return undefined;
  const mid = earlier.length >> 1;
  const habitual = earlier.length % 2 ? earlier[mid]! : (earlier[mid - 1]! + earlier[mid]!) / 2; // invariant: length >= 5
  return habitual - minuteOfDay(last.wake, tz) >= EARLY_WAKE_MIN ? 1 : 0;
}

/**
 * Today's day length ranked among the year's, 0 for the shortest and 1 for the longest. The year is sampled every
 * few days from the start of the local year, so it works in either hemisphere. Undefined in polar day or night.
 */
export function photoperiodRank(now: Instant, place: Place, tz: string): number | undefined {
  const length = (t: Instant): number | undefined => {
    const s = sunTimes(t, place.lat, place.lon, tz);
    return s ? s.sunset - s.sunrise : undefined;
  };
  const today = length(now);
  if (today == null) return undefined;
  const sample: number[] = [];
  const day0 = startOfDay(now, tz);
  for (let k = -183; k <= 183; k += PHOTOPERIOD_STEP_DAYS) {
    const l = length(addDays(day0, k, tz) + 12 * 60 * MINUTE);
    if (l == null) return undefined;
    sample.push(l);
  }
  return sample.filter(l => l < today).length / sample.length;
}

/** Minutes between last night's wake-up and that day's sunrise, 0 when the sun was already up. */
export function wakeBeforeSunriseMin(wake: Instant, place: Place, tz: string): number | undefined {
  const s = sunTimes(wake, place.lat, place.lon, tz);
  return s ? Math.max(0, Math.round((s.sunrise - wake) / MINUTE)) : undefined;
}

/**
 * The six features as of `now`. `place` is the weather city the person already saved; without it the two light
 * features are missing. The spec's "awake minutes in the last two hours of the night" is not here: stored sleep
 * keeps stage totals, not when each stage happened, so early waking and a late heart-rate low stand in for it.
 */
export function hypothesisFeatures(samples: HealthSample[], now: Instant, tz: string, place?: Place): HypothesisFeatures {
  const warmth = trend(samples, 'skin_temp_delta', now, tz);
  const pulse = trend(samples, 'resting_hr', now, tz);
  const breathing = trend(samples, 'respiratory_rate', now, tz);

  const wake = earlyWake(samples, now, tz);
  const nadir = dailySeries(samples, 'sleep_hr_nadir_at', tz, now, 1)[0];
  const arousal = wake == null && nadir == null ? undefined : (wake ?? 0) + (nadir != null && nadir > LATE_NADIR_AT ? 1 : 0);

  const lastWake = sleepNights(samples, now, tz, 1).find(n => n.day === 0)?.wake;
  const rank = place ? photoperiodRank(now, place, tz) : undefined;

  const out: HypothesisFeatures = {};
  if (warmth != null) out.warmthTrend = warmth;
  // Counted only when the warmth trend has the same sign: a rising pulse alone is the mainstream strain signal (rhr.band).
  if (pulse != null && warmth != null) out.pulseTrend = Math.sign(pulse) === Math.sign(warmth) ? pulse : 0;
  if (breathing != null) out.breathingTrend = breathing;
  if (arousal != null) out.earlyMorningArousal = arousal;
  if (place && lastWake != null) {
    const dark = wakeBeforeSunriseMin(lastWake, place, tz);
    if (dark != null) out.darkWake = dark;
  }
  if (rank != null) out.shortDays = 0.5 - rank; // centred: the middle of the year is 0, so a missing value is neutral (rule 6)
  return out;
}

/** Weighted sum of the features that exist, each scaled by `HYPOTHESIS_UNIT`. With the prior weights it is exactly 0, so readiness is unchanged. */
export function hypothesisPoints(features: HypothesisFeatures, weights: Readonly<Record<HypothesisId, number>> = HYPOTHESIS_PRIOR_WEIGHTS): number {
  let sum = 0;
  for (const id of Object.keys(weights) as HypothesisId[]) {
    const v = features[id];
    if (v != null) sum += weights[id] * v * HYPOTHESIS_UNIT[id];
  }
  return sum;
}
