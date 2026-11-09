import { describe, expect, it } from 'vitest';
import { METRIC_UNIT, MINUTE, addDays, atMinuteOfDay, fromWall, type HealthMetric, type HealthSample } from '@parabolic/shared';
import { HYPOTHESIS_PRIOR_WEIGHTS, HYPOTHESIS_UNIT, hypothesisFeatures, hypothesisPoints, photoperiodRank, wakeBeforeSunriseMin, type HypothesisId } from '../src';

const TZ = 'Europe/Rome';
const ROME = { lat: 41.9, lon: 12.5 };
const NOW = fromWall(2026, 10, 20, 10, 40, TZ);
let seq = 0;
const at = (metric: HealthMetric, value: number, day: number, minute = 7 * 60, source = 'fitbit', now = NOW): HealthSample => {
  const t = atMinuteOfDay(addDays(now, day, TZ), minute, TZ);
  return { id: `h${seq++}`, metric, value, unit: METRIC_UNIT[metric], source, start: t, end: t };
};
/** One reading a day for 56 days, today included: `older` for the first 28, `recent` for the last 28. */
const twoWindows = (metric: HealthMetric, older: number, recent: number) =>
  Array.from({ length: 56 }, (_, i) => at(metric, i < 28 ? older : recent, -(55 - i)));
const night = (day: number, wakeMin: number, asleep = 420, now = NOW): HealthSample => {
  const end = atMinuteOfDay(addDays(now, day, TZ), wakeMin, TZ);
  return { id: `n${seq++}`, metric: 'sleep_duration', value: asleep, unit: 'min', source: 'fitbit', start: end - asleep * MINUTE, end };
};
const nights = (wakeMin: number, count = 15, now = NOW) => Array.from({ length: count }, (_, i) => night(-i, wakeMin, 420, now));

describe('trend features', () => {
  it('compares the last 28 days with the 28 before', () => {
    const f = hypothesisFeatures([...twoWindows('skin_temp_delta', 0.1, 0.4), ...twoWindows('respiratory_rate', 15, 14)], NOW, TZ);
    expect(f.warmthTrend).toBeCloseTo(0.3, 6);
    expect(f.breathingTrend).toBeCloseTo(-1, 6);
  });
  it('is missing, not zero, without enough readings in either window', () => {
    const recentOnly = Array.from({ length: 28 }, (_, i) => at('skin_temp_delta', 0.3, -i));
    expect(hypothesisFeatures(recentOnly, NOW, TZ).warmthTrend).toBeUndefined();
    expect(hypothesisFeatures([], NOW, TZ)).toEqual({});
  });
  it('counts the pulse trend only when it moves with warmth', () => {
    const warmer = twoWindows('skin_temp_delta', 0.1, 0.4);
    expect(hypothesisFeatures([...warmer, ...twoWindows('resting_hr', 56, 59)], NOW, TZ).pulseTrend).toBeCloseTo(3, 6);
    // a rising pulse beside a cooling trend is strain, not metabolic rate (rhr.band): it adds nothing here
    expect(hypothesisFeatures([...twoWindows('skin_temp_delta', 0.4, 0.1), ...twoWindows('resting_hr', 56, 59)], NOW, TZ).pulseTrend).toBe(0);
    // without a warmth trend there is nothing to pair it with
    expect(hypothesisFeatures(twoWindows('resting_hr', 56, 59), NOW, TZ).pulseTrend).toBeUndefined();
  });
});

describe('early-morning arousal', () => {
  it('adds one for waking 45 minutes or more before the habitual time', () => {
    const habitual = nights(7 * 60).filter(n => n.end < NOW - 12 * 60 * MINUTE);
    expect(hypothesisFeatures([...habitual, night(0, 6 * 60 + 10)], NOW, TZ).earlyMorningArousal).toBe(1);
    expect(hypothesisFeatures([...habitual, night(0, 6 * 60 + 20)], NOW, TZ).earlyMorningArousal).toBe(0);
  });
  it('adds one for the lowest sleeping heart rate falling late in the night', () => {
    expect(hypothesisFeatures([at('sleep_hr_nadir_at', 0.8, 0)], NOW, TZ).earlyMorningArousal).toBe(1);
    expect(hypothesisFeatures([at('sleep_hr_nadir_at', 0.5, 0)], NOW, TZ).earlyMorningArousal).toBe(0);
  });
  it('is missing with no sleep history and no heart-rate low', () => {
    expect(hypothesisFeatures([night(0, 6 * 60)], NOW, TZ).earlyMorningArousal).toBeUndefined();
  });
  it('holds across the night the clocks go back', () => {
    const now = fromWall(2026, 10, 25, 10, 0, TZ); // 25-hour day
    const habitual = Array.from({ length: 14 }, (_, i) => night(-(i + 1), 7 * 60, 420, now));
    const f = hypothesisFeatures([...habitual, night(0, 7 * 60, 420, now)], now, TZ);
    expect(f.earlyMorningArousal).toBe(0); // 07:00 wall time on the long night is not "early"
  });
});

describe('light features', () => {
  it('measures waking before sunrise, and 0 once the sun is up', () => {
    const wakeDark = fromWall(2026, 12, 20, 6, 0, TZ); // Rome sunrise is about 07:35 then
    expect(wakeBeforeSunriseMin(wakeDark, ROME, TZ)).toBeGreaterThan(80);
    expect(wakeBeforeSunriseMin(wakeDark, ROME, TZ)).toBeLessThan(100);
    expect(wakeBeforeSunriseMin(fromWall(2026, 6, 20, 8, 0, TZ), ROME, TZ)).toBe(0);
  });
  it('ranks short winter days near 0 and long summer days near 1, and flips in the south', () => {
    const dec = fromWall(2026, 12, 21, 12, 0, TZ), jun = fromWall(2026, 6, 21, 12, 0, TZ);
    expect(photoperiodRank(dec, ROME, TZ)!).toBeLessThan(0.05);
    expect(photoperiodRank(jun, ROME, TZ)!).toBeGreaterThan(0.9);
    const SYD = 'Australia/Sydney', sydney = { lat: -33.9, lon: 151.2 };
    expect(photoperiodRank(fromWall(2026, 12, 21, 12, 0, SYD), sydney, SYD)!).toBeGreaterThan(0.9);
  });
  it('is missing in polar night and with no saved place', () => {
    const TROMSO = 'Europe/Oslo';
    expect(photoperiodRank(fromWall(2026, 12, 21, 12, 0, TROMSO), { lat: 69.6, lon: 18.9 }, TROMSO)).toBeUndefined();
    const f = hypothesisFeatures([night(0, 6 * 60)], NOW, TZ);
    expect(f.darkWake).toBeUndefined();
    expect(f.shortDays).toBeUndefined();
  });
  it('gives dark wake and short days from a night and a place', () => {
    const now = fromWall(2026, 12, 20, 10, 0, TZ);
    const f = hypothesisFeatures([night(0, 6 * 60, 420, now)], now, TZ, ROME);
    expect(f.darkWake).toBeGreaterThan(80);
    expect(f.shortDays).toBeGreaterThan(0.4); // 0.5 - rank, near the top of -0.5..0.5
  });
});

describe('weights', () => {
  const all: HypothesisId[] = ['warmthTrend', 'pulseTrend', 'breathingTrend', 'earlyMorningArousal', 'darkWake', 'shortDays'];
  it('start at 0, so the features change nothing', () => {
    expect(all.every(id => HYPOTHESIS_PRIOR_WEIGHTS[id] === 0)).toBe(true);
    const f = { warmthTrend: 0.4, pulseTrend: 3, breathingTrend: -1, earlyMorningArousal: 2, darkWake: 90, shortDays: 0.45 };
    expect(hypothesisPoints(f)).toBe(0);
  });
  it('sum only the features that exist once calibration gives a weight', () => {
    const w = { ...HYPOTHESIS_PRIOR_WEIGHTS, darkWake: -0.01, shortDays: 0.5 };
    expect(hypothesisPoints({ darkWake: 60 }, w)).toBeCloseTo(-0.01 * 60 * HYPOTHESIS_UNIT.darkWake, 9);
    expect(hypothesisPoints({ shortDays: 0.25 }, w)).toBeCloseTo(0.5 * 0.25 * 40, 9);
    expect(hypothesisPoints({}, w)).toBe(0);
  });
});
