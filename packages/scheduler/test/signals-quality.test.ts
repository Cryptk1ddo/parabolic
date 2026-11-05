import { describe, expect, it } from 'vitest';
import { METRIC_UNIT, addDays, atMinuteOfDay, fromWall, type HealthMetric, type HealthSample } from '@parabolic/shared';
import { READINESS_SCENARIOS, buildWorld } from '@parabolic/fixtures';
import { computeBaseline, createCapacityModel, dailyValues, gatedDaily, modifiedZ, primarySource } from '../src';

const TZ = 'Europe/Rome';
const NOW = fromWall(2026, 10, 20, 10, 40, TZ);
let seq = 0;
const at = (day: number) => atMinuteOfDay(addDays(NOW, day, TZ), 7 * 60, TZ);
const sample = (metric: HealthMetric, value: number, day = 0, source = 'fitbit'): HealthSample =>
  ({ id: `s${seq++}`, metric, value, unit: METRIC_UNIT[metric], source, start: at(day), end: at(day) });
/** `n` wobbled HRV days ending yesterday, and whichever metric is asked for. */
const history = (n: number, metric: HealthMetric = 'hrv_rmssd', centre = 60, source = 'fitbit'): HealthSample[] =>
  Array.from({ length: n }, (_, i) => sample(metric, centre * (1 + 0.08 * Math.sin(i * 1.7)), -(i + 1), source));
const today = (metric: HealthMetric, samples: HealthSample[]) => gatedDaily(samples, metric, NOW, TZ).get(0);

describe('plausibility gate', () => {
  const cases: [HealthMetric, number, 'ok' | 'rejected'][] = [
    ['hrv_rmssd', 4, 'rejected'], ['hrv_rmssd', 5, 'ok'], ['hrv_rmssd', 250, 'ok'], ['hrv_rmssd', 251, 'rejected'],
    ['resting_hr', 29, 'rejected'], ['resting_hr', 30, 'ok'], ['resting_hr', 120, 'ok'], ['resting_hr', 121, 'rejected'],
    ['sleep_duration', 59, 'rejected'], ['sleep_duration', 60, 'ok'], ['sleep_duration', 960, 'ok'], ['sleep_duration', 961, 'rejected'],
    ['steps', 100000, 'ok'], ['steps', 100001, 'rejected'],
  ];
  for (const [metric, value, quality] of cases) {
    it(`calls ${metric} ${value} ${quality}`, () => { expect(today(metric, [sample(metric, value)])?.quality).toBe(quality); });
  }
  const nightly: [HealthMetric, number, 'ok' | 'rejected'][] = [
    ['respiratory_rate', 5.9, 'rejected'], ['respiratory_rate', 6, 'ok'], ['respiratory_rate', 30, 'ok'], ['respiratory_rate', 30.1, 'rejected'],
    ['skin_temp_delta', -3.1, 'rejected'], ['skin_temp_delta', -3, 'ok'], ['skin_temp_delta', 3, 'ok'], ['skin_temp_delta', 3.1, 'rejected'],
    ['sleep_hr_min', 29, 'rejected'], ['sleep_hr_min', 30, 'ok'], ['sleep_hr_min', 120, 'ok'], ['sleep_hr_min', 121, 'rejected'],
    ['sleep_hr_nadir_at', 0, 'ok'], ['sleep_hr_nadir_at', 1, 'ok'], ['sleep_hr_nadir_at', 1.01, 'rejected'],
  ];
  for (const [metric, value, quality] of nightly) {
    it(`calls ${metric} ${value} ${quality}`, () => { expect(today(metric, [sample(metric, value)])?.quality).toBe(quality); });
  }
  it('judges the new nightly readings against the person\'s history', () => {
    expect(today('respiratory_rate', [...history(20, 'respiratory_rate', 14), sample('respiratory_rate', 28)])?.quality).toBe('rejected');
    expect(today('sleep_hr_min', [...history(20, 'sleep_hr_min', 50), sample('sleep_hr_min', 100)])?.quality).toBe('rejected');
    expect(today('skin_temp_delta', [...Array.from({ length: 20 }, (_, i) => sample('skin_temp_delta', 0.1 * Math.sin(i * 1.7), -(i + 1))), sample('skin_temp_delta', 2.5)])?.quality).toBe('rejected');
    expect(today('sleep_hr_nadir_at', [...history(20, 'sleep_hr_nadir_at', 0.5), sample('sleep_hr_nadir_at', 0.99)])?.quality).toBe('ok');
  });
  it('rejects non-finite values as missing', () => {
    for (const v of [NaN, Infinity, -Infinity]) {
      const s = [sample('hrv_rmssd', v)];
      expect(today('hrv_rmssd', s)?.quality).toBe('rejected');
      expect(dailyValues(s, 'hrv_rmssd', TZ, NOW).has(0)).toBe(false);
    }
  });
  it('keeps the day when one of its samples is corrupt', () => {
    const steps = [sample('steps', 3000), sample('steps', NaN), sample('steps', 2000)];
    expect(today('steps', steps)).toMatchObject({ value: 5000, quality: 'ok' });
  });
  it('rejects a day whose steps add up past the range', () => {
    expect(today('steps', [sample('steps', 60000), sample('steps', 60000)])?.quality).toBe('rejected');
  });
});

describe('HRV sleep gate', () => {
  const hrv = () => sample('hrv_rmssd', 60);
  it('rejects HRV on a night under 180 minutes asleep', () => {
    expect(today('hrv_rmssd', [hrv(), sample('sleep_duration', 179)])?.quality).toBe('rejected');
  });
  it('accepts HRV after exactly 180 minutes asleep', () => {
    expect(today('hrv_rmssd', [hrv(), sample('sleep_duration', 180)])?.quality).toBe('ok');
  });
  it('does not gate HRV when there is no sleep data', () => {
    expect(today('hrv_rmssd', [hrv()])?.quality).toBe('ok');
  });
});

describe('outlier gate', () => {
  it('rejects an outlier only once 14 earlier days exist', () => {
    expect(today('hrv_rmssd', [...history(13), sample('hrv_rmssd', 240)])?.quality).toBe('ok');
    expect(today('hrv_rmssd', [...history(14), sample('hrv_rmssd', 240)])?.quality).toBe('rejected');
  });
  it('judges HRV outliers on the log scale', () => {
    // ±0.2 and ±0.4 ln around 60 ms: 150 is an outlier in raw ms only, 18 in ln only.
    const spread = Array.from({ length: 20 }, (_, i) => sample('hrv_rmssd', 60 * Math.exp((i % 5 - 2) * 0.2), -(i + 1)));
    expect(today('hrv_rmssd', [...spread, sample('hrv_rmssd', 150)])?.quality).toBe('ok');
    expect(today('hrv_rmssd', [...spread, sample('hrv_rmssd', 18)])?.quality).toBe('rejected');
  });
  it('judges resting HR on the raw scale', () => {
    expect(today('resting_hr', [...history(20, 'resting_hr', 55), sample('resting_hr', 110)])?.quality).toBe('rejected');
  });
  it('skips the gate when all earlier values are identical', () => {
    const same = Array.from({ length: 20 }, (_, i) => sample('hrv_rmssd', 60, -(i + 1)));
    expect(today('hrv_rmssd', [...same, sample('hrv_rmssd', 70)])?.quality).toBe('ok');
    expect(modifiedZ(70, Array(20).fill(60))).toBeUndefined();
  });
  it('leaves a long sleep and a big step day alone', () => {
    expect(today('sleep_duration', [...history(20, 'sleep_duration', 450), sample('sleep_duration', 780)])?.quality).toBe('ok');
    expect(today('steps', [...history(20, 'steps', 7000), sample('steps', 45000)])?.quality).toBe('ok');
  });
  it('looks back 60 days at most', () => {
    // 30 older days are out of reach, leaving 13: too few for the gate.
    const old = Array.from({ length: 30 }, (_, i) => sample('hrv_rmssd', 60 * (1 + 0.08 * Math.sin(i * 1.7)), -(i + 61)));
    expect(today('hrv_rmssd', [...old, ...history(13), sample('hrv_rmssd', 240)])?.quality).toBe('ok');
  });
  it('judges a day only against the days before it', () => {
    // Thirty later days near the low reading would make it look normal if they were part of its history.
    const early = Array.from({ length: 14 }, (_, i) => sample('hrv_rmssd', 60 * (1 + 0.08 * Math.sin(i * 1.7)), -(i + 32)));
    const later = Array.from({ length: 30 }, (_, i) => sample('hrv_rmssd', 11 * (1 + 0.08 * Math.sin(i * 1.7)), -(i + 1)));
    expect(gatedDaily([...early, sample('hrv_rmssd', 10, -31), ...later], 'hrv_rmssd', NOW, TZ).get(-31)?.quality).toBe('rejected');
  });
});

describe('primary source', () => {
  it('picks the source with the most days in the last 14', () => {
    const steps = (source: string, n: number) => Array.from({ length: n }, (_, i) => sample('steps', 5000, -i, source));
    expect(primarySource([...steps('fitbit', 10), ...steps('phone', 14)], 'steps', NOW, TZ)).toBe('phone');
  });
  it('breaks a tie by the newest sample', () => {
    const a = Array.from({ length: 7 }, (_, i) => sample('steps', 5000, -i - 1, 'a'));
    const b = Array.from({ length: 7 }, (_, i) => sample('steps', 5000, -i, 'b'));
    expect(primarySource([...a, ...b], 'steps', NOW, TZ)).toBe('b');
  });
  it('falls back to the source with most days in 60 when none is recent', () => {
    const a = Array.from({ length: 20 }, (_, i) => sample('hrv_rmssd', 60, -(i + 21), 'a'));
    const b = Array.from({ length: 5 }, (_, i) => sample('hrv_rmssd', 60, -(i + 15), 'b'));
    expect(primarySource([...a, ...b], 'hrv_rmssd', NOW, TZ)).toBe('a');
  });
  it('has none without data', () => {
    expect(primarySource([], 'hrv_rmssd', NOW, TZ)).toBeUndefined();
  });
  it('does not let a source with only corrupt readings become primary', () => {
    const bad = Array.from({ length: 10 }, (_, i) => sample('hrv_rmssd', NaN, -i, 'bad'));
    expect(primarySource([...bad, sample('hrv_rmssd', 60, -2, 'good')], 'hrv_rmssd', NOW, TZ)).toBe('good');
  });
  it('uses only the primary source for the baseline', () => {
    const fitbit = history(25);
    const oura = Array.from({ length: 3 }, (_, i) => sample('hrv_rmssd', 30, -(i + 1), 'oura'));
    expect(computeBaseline([...fitbit, ...oura], NOW, TZ).hrvMs).toBe(computeBaseline(fitbit, NOW, TZ).hrvMs);
  });
  it('ignores a second source on the same day', () => {
    const s = [...history(20, 'steps', 7000), sample('steps', 7000), sample('steps', 300, 0, 'phone')];
    expect(dailyValues(s, 'steps', TZ, NOW).get(0)).toBe(7000);
  });
});

describe('baseline window', () => {
  it('builds the centre from 5 days', () => {
    expect(computeBaseline(history(4), NOW, TZ).hrvMs).toBeUndefined();
    expect(computeBaseline(history(5), NOW, TZ).hrvMs).toBeDefined();
  });
  it('uses at most 60 earlier days', () => {
    expect(computeBaseline(history(70), NOW, TZ).days.hrv_rmssd).toBe(60);
  });
});

describe('corrupted readings', () => {
  it('treats a corrupted health sample exactly like a missing one', () => {
    let checked = 0;
    for (const s of READINESS_SCENARIOS) {
      const w = buildWorld(s.world);
      const estimate = (samples: HealthSample[]) =>
        createCapacityModel({ samples, reports: w.reports, events: w.events, settings: w.settings, asOf: w.now }).at(w.now);
      const recent = w.samples.filter(x => x.end >= addDays(w.now, -3, w.settings.timeZone));
      checked += recent.length;
      for (const target of recent) {
        const removed = estimate(w.samples.filter(x => x !== target));
        for (const value of [NaN, -5, 1e6]) {
          expect(estimate(w.samples.map(x => (x === target ? { ...x, value } : x))), `${s.name}: ${target.metric} ${value}`).toEqual(removed);
        }
      }
    }
    expect(checked).toBeGreaterThan(50);
  });
});
