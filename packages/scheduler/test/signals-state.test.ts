import { describe, expect, it } from 'vitest';
import { METRIC_UNIT, addDays, atMinuteOfDay, fromWall, type HealthMetric, type HealthSample } from '@parabolic/shared';
import { MAD_TO_SD, computeBaseline, mad, median, signalState, usualBand } from '../src';

const TZ = 'Europe/Rome';
const NOW = fromWall(2026, 10, 20, 10, 40, TZ);
let seq = 0;
const sample = (metric: HealthMetric, value: number, day = 0, source = 'fitbit'): HealthSample => {
  const t = atMinuteOfDay(addDays(NOW, day, TZ), 7 * 60, TZ);
  return { id: `s${seq++}`, metric, value, unit: METRIC_UNIT[metric], source, start: t, end: t };
};
const hrvDays = (n: number, from = 1) => Array.from({ length: n }, (_, i) => sample('hrv_rmssd', 60 * (1 + 0.08 * Math.sin(i * 1.7)), -(i + from)));
/** Resting HR 55, 56, 57 on days −7 and older: centre 56, MAD 1, and nothing inside the 7-day mean. */
const rhrBase = (n: number) => Array.from({ length: n }, (_, i) => sample('resting_hr', 55 + (i % 3), -(i + 7)));
const SPREAD = MAD_TO_SD;

describe('signal state', () => {
  it('reports today, the 7-day mean and the baseline centre', () => {
    const s = signalState([...hrvDays(20), sample('hrv_rmssd', 62)], 'hrv_rmssd', NOW, TZ);
    expect(s.today).toBe(62);
    expect(s.rolling7).toBeDefined();
    expect(s.baseline.days).toBe(20);
    expect(s.baseline.centre).toBeGreaterThan(55);
    expect(s.baseline.centre).toBeLessThan(65);
  });
  it('needs 3 values in the last 7 days for the 7-day mean', () => {
    const old = hrvDays(10, 8);
    expect(signalState([...old, sample('hrv_rmssd', 60, -1), sample('hrv_rmssd', 60)], 'hrv_rmssd', NOW, TZ).rolling7).toBeUndefined();
    expect(signalState([...old, sample('hrv_rmssd', 60, -2), sample('hrv_rmssd', 60, -1), sample('hrv_rmssd', 60)], 'hrv_rmssd', NOW, TZ).rolling7).toBeCloseTo(60, 6);
  });
  it('has no 7-day mean for other metrics', () => {
    expect(signalState(Array.from({ length: 7 }, (_, i) => sample('sleep_duration', 450, -i)), 'sleep_duration', NOW, TZ).rolling7).toBeUndefined();
  });
  it('compares HRV on the log scale', () => {
    const samples = [...hrvDays(30), sample('hrv_rmssd', 50)];
    const s = signalState(samples, 'hrv_rmssd', NOW, TZ);
    const ln = samples.map(x => Math.log(x.value));
    const baseLn = ln.slice(0, 30);
    const recent = [...ln.slice(0, 6), ln[30]!];
    const mean = recent.reduce((a, b) => a + b, 0) / 7;
    expect(s.z).toBeCloseTo((mean - median(baseLn)!) / (MAD_TO_SD * mad(baseLn)!), 6);
    expect(s.rolling7).toBeCloseTo(Math.exp(mean), 6);
    expect(s.baseline.centre).toBeCloseTo(Math.exp(median(baseLn)!), 6);
    expect(s.baseline.spread).toBeCloseTo(MAD_TO_SD * mad(baseLn)!, 6);
  });
  it('compares resting HR on the raw scale', () => {
    const s = signalState([...rhrBase(30), sample('resting_hr', 60)], 'resting_hr', NOW, TZ);
    expect(s.baseline.centre).toBe(56);
    expect(s.z).toBeCloseTo(4 / SPREAD, 6);
    expect(s.band).toBe('above');
  });
  it('reads normal inside the smallest worthwhile change', () => {
    const band = (z: number) => signalState([...rhrBase(30), sample('resting_hr', 56 + z * SPREAD)], 'resting_hr', NOW, TZ).band;
    expect(band(0.49)).toBe('normal');
    expect(band(-0.49)).toBe('normal');
    expect(band(0.51)).toBe('above');
    expect(band(-0.51)).toBe('below');
  });
  it('has a centre from 5 baseline days', () => {
    expect(signalState(rhrBase(4), 'resting_hr', NOW, TZ).baseline.centre).toBeUndefined();
    expect(signalState(rhrBase(5), 'resting_hr', NOW, TZ).baseline.centre).toBeDefined();
  });
  it('has no spread or band before 14 baseline days', () => {
    const before = signalState([...rhrBase(13), sample('resting_hr', 70)], 'resting_hr', NOW, TZ);
    expect(before.baseline.spread).toBeUndefined();
    expect(before.z).toBeUndefined();
    expect(before.band).toBe('normal');
    expect(signalState([...rhrBase(14), sample('resting_hr', 60)], 'resting_hr', NOW, TZ).baseline.spread).toBeCloseTo(SPREAD, 6);
  });
  it('has no spread when every baseline value is the same', () => {
    const same = Array.from({ length: 20 }, (_, i) => sample('resting_hr', 56, -(i + 1)));
    const s = signalState([...same, sample('resting_hr', 70)], 'resting_hr', NOW, TZ);
    expect(s.baseline.spread).toBeUndefined();
    expect(s.z).toBeUndefined();
    expect(s.band).toBe('normal');
  });
  it('says missing when there is no reading today', () => {
    expect(signalState(rhrBase(20), 'resting_hr', NOW, TZ).quality).toBe('missing');
    expect(signalState([], 'resting_hr', NOW, TZ)).toEqual({ metric: 'resting_hr', baseline: { days: 0 }, band: 'normal', quality: 'missing' });
  });
  it('says rejected when today was gated out, and leaves it out of today', () => {
    const s = signalState([...rhrBase(20), sample('resting_hr', 200)], 'resting_hr', NOW, TZ);
    expect(s.quality).toBe('rejected');
    expect(signalState([...rhrBase(20), sample('resting_hr', 80)], 'resting_hr', NOW, TZ)).toMatchObject({ quality: 'ok', today: 80, band: 'above' });
    expect(signalState([...rhrBase(20), sample('resting_hr', 80, -8), sample('resting_hr', 56)], 'resting_hr', NOW, TZ).baseline.days).toBe(20);
    expect(s.today).toBeUndefined();
  });
  it('names the primary source and keeps others out of the baseline', () => {
    const s = signalState([...rhrBase(20), sample('resting_hr', 56), ...Array.from({ length: 3 }, (_, i) => sample('resting_hr', 90, -(i + 1), 'phone'))], 'resting_hr', NOW, TZ);
    expect(s.source).toBe('fitbit');
    expect(s.baseline.days).toBe(20);
  });
});

describe('usualBand', () => {
  it('is the 10th to 90th percentile of the same 60 days the baseline uses, with the same median', () => {
    const samples = [...hrvDays(60), sample('hrv_rmssd', 61)];
    const band = usualBand(samples, 'hrv_rmssd', NOW, TZ)!;
    const s = signalState(samples, 'hrv_rmssd', NOW, TZ);
    expect(band.days).toBe(s.baseline.days);
    expect(band.centre).toBe(computeBaseline(samples, NOW, TZ).hrvMs);
    const sorted = hrvDays(60).map(x => x.value).sort((a, b) => a - b);
    expect(band.lo).toBeCloseTo(sorted[5]! + (sorted[6]! - sorted[5]!) * 0.9, 6);
    expect(band.hi).toBeGreaterThan(band.lo);
  });

  it('is null exactly when there is no baseline', () => {
    expect(usualBand(hrvDays(4), 'hrv_rmssd', NOW, TZ)).toBeNull();
    expect(signalState(hrvDays(4), 'hrv_rmssd', NOW, TZ).baseline.centre).toBeUndefined();
    expect(usualBand(hrvDays(5), 'hrv_rmssd', NOW, TZ)).not.toBeNull();
  });

  it('does not let a recent low fortnight redefine usual', () => {
    const older = Array.from({ length: 40 }, (_, i) => sample('hrv_rmssd', 70 + (i % 3), -(i + 15)));
    const low = Array.from({ length: 13 }, (_, i) => sample('hrv_rmssd', 45 + (i % 3), -(i + 1)));
    const band = usualBand([...older, ...low], 'hrv_rmssd', NOW, TZ)!;
    // Forty of the 53 days are around 70, so the band's top sits there, not around the low fortnight.
    expect(band.hi).toBeGreaterThanOrEqual(70);
    expect(band.centre).toBeGreaterThan(60);
  });
});
