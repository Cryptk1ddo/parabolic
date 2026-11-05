import { describe, expect, it, vi } from 'vitest';
import { METRIC_UNIT, addDays, atMinuteOfDay, dayDiff, fromWall, type HealthMetric, type HealthSample } from '@parabolic/shared';
import { READINESS_SCENARIOS, buildWorld, nights } from '@parabolic/fixtures';
import { computeBaseline, createCapacityModel, dailyValues, dayIndexer, gatedDaily, modifiedZ, primarySource } from '../src';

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
    expect(today('respiratory_rate', [...history(20, 'respiratory_rate', 14), sample('respiratory_rate', 28)])?.inBaseline).toBe(false);
    expect(today('sleep_hr_min', [...history(20, 'sleep_hr_min', 50), sample('sleep_hr_min', 100)])?.inBaseline).toBe(false);
    expect(today('skin_temp_delta', [...Array.from({ length: 20 }, (_, i) => sample('skin_temp_delta', 0.1 * Math.sin(i * 1.7), -(i + 1))), sample('skin_temp_delta', 2.5)])?.inBaseline).toBe(false);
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
    expect(today('hrv_rmssd', [...spread, sample('hrv_rmssd', 180)])?.quality).toBe('rejected');
    expect(today('hrv_rmssd', [...spread, sample('hrv_rmssd', 18)])?.inBaseline).toBe(false);
  });
  it('judges resting HR on the raw scale', () => {
    expect(today('resting_hr', [...history(20, 'resting_hr', 55), sample('resting_hr', 31)])?.quality).toBe('rejected');
  });
  it('counts a reading that looks worse than usual, but keeps it out of the baseline', () => {
    for (const [metric, centre, bad] of [['hrv_rmssd', 60, 25], ['resting_hr', 55, 80], ['respiratory_rate', 14, 22], ['sleep_hr_min', 50, 70]] as const) {
      expect(today(metric, [...history(20, metric, centre), sample(metric, bad)]), metric).toMatchObject({ quality: 'ok', inBaseline: false });
    }
  });
  it('drops a reading that looks better than usual', () => {
    for (const [metric, centre, good] of [['hrv_rmssd', 60, 240], ['resting_hr', 55, 31], ['respiratory_rate', 14, 7], ['sleep_hr_min', 50, 31]] as const) {
      expect(today(metric, [...history(20, metric, centre), sample(metric, good)]), metric).toMatchObject({ quality: 'rejected', inBaseline: false });
    }
  });
  it('never scores a worse reading higher', () => {
    const scoreWith = (metric: HealthMetric, value: number) => {
      const w = buildWorld({ date: '2026-10-20', clock: '10:40', nights: nights(30, { asleep: '7h30', hrv: 60, rhr: 56 }) });
      const samples = w.samples.filter(x => !(x.metric === metric && x.end >= atMinuteOfDay(w.now, 0, TZ))).concat(sample(metric, value, 0, w.samples[0]?.source));
      return createCapacityModel({ samples, reports: w.reports, events: w.events, settings: w.settings, asOf: w.now }).at(w.now).readiness;
    };
    const falling = [60, 50, 44, 42, 35, 25, 15].map(v => scoreWith('hrv_rmssd', v));
    const rising = [56, 60, 63, 64, 70, 80, 100].map(v => scoreWith('resting_hr', v));
    for (const list of [falling, rising]) list.slice(1).forEach((v, i) => expect(v, list.join()).toBeLessThanOrEqual(list[i]!));
    expect(falling.at(-1)!).toBeLessThan(falling[0]!);
  });
  it('accepts a lasting shift on its third day, and lets it into the baseline', () => {
    const base = history(30, 'resting_hr', 56).map(s => ({ ...s, start: s.start - 5 * 86_400_000, end: s.end - 5 * 86_400_000 }));
    const high = [-4, -3, -2, -1, 0].map(d => sample('resting_hr', 85, d));
    const gated = gatedDaily([...base, ...high], 'resting_hr', NOW, TZ);
    expect(gated.get(-4)).toMatchObject({ quality: 'ok', inBaseline: true });
    expect(gated.get(-2)).toMatchObject({ quality: 'ok', inBaseline: true });
    expect(gated.get(0)).toMatchObject({ quality: 'ok', inBaseline: true });
    const low = [-4, -3, -2].map(d => sample('resting_hr', 40, d));
    const dropped = gatedDaily([...base, ...low], 'resting_hr', NOW, TZ);
    expect(dropped.get(-4)?.quality).toBe('rejected');
    expect(dropped.get(-3)?.quality).toBe('rejected');
    expect(dropped.get(-2)).toMatchObject({ quality: 'ok', inBaseline: true });
  });
  it('does not call a spike a shift when usual days come between', () => {
    const base = history(30, 'resting_hr', 56).map(s => ({ ...s, start: s.start - 3 * 86_400_000, end: s.end - 3 * 86_400_000 }));
    const gated = gatedDaily([...base, sample('resting_hr', 85, -2), sample('resting_hr', 56, -1), sample('resting_hr', 85)], 'resting_hr', NOW, TZ);
    expect(gated.get(-2)?.inBaseline).toBe(false);
    expect(gated.get(-1)?.inBaseline).toBe(true);
    expect(gated.get(0)?.inBaseline).toBe(false);
  });
  it('does not let a tight history reject ordinary movement', () => {
    // Whole-number resting HR with a MAD of 0 or 1 has a floor of 1.5 bpm: 5 below is not an outlier.
    const tight = Array.from({ length: 20 }, (_, i) => sample('resting_hr', 58, -(i + 1)));
    expect(today('resting_hr', [...tight, sample('resting_hr', 53)])?.quality).toBe('ok');
    expect(today('resting_hr', [...tight, sample('resting_hr', 45)])?.quality).toBe('rejected');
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
    // Thirty later days near the high reading would make it look normal if they were part of its history.
    const early = Array.from({ length: 14 }, (_, i) => sample('hrv_rmssd', 60 * (1 + 0.08 * Math.sin(i * 1.7)), -(i + 32)));
    const later = Array.from({ length: 30 }, (_, i) => sample('hrv_rmssd', 190 * (1 + 0.08 * Math.sin(i * 1.7)), -(i + 1)));
    expect(gatedDaily([...early, sample('hrv_rmssd', 200, -31), ...later], 'hrv_rmssd', NOW, TZ).get(-31)?.quality).toBe('rejected');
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
  it('moves to a new device once the old one has been silent for 2 days', () => {
    const old = Array.from({ length: 12 }, (_, i) => sample('hrv_rmssd', 60, -(i + 2), 'old'));
    expect(primarySource([...old, sample('hrv_rmssd', 50, -1, 'new'), sample('hrv_rmssd', 50, 0, 'new')], 'hrv_rmssd', NOW, TZ)).toBe('new');
  });
  it('stays with a device that synced yesterday, before today\'s reading arrives', () => {
    const old = Array.from({ length: 12 }, (_, i) => sample('hrv_rmssd', 60, -(i + 1), 'old'));
    expect(primarySource([...old, sample('hrv_rmssd', 50, 0, 'new')], 'hrv_rmssd', NOW, TZ)).toBe('old');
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

describe('day offsets', () => {
  it('matches dayDiff every hour across the clock change', () => {
    const now = fromWall(2026, 11, 2, 10, 40, TZ);
    const of = dayIndexer(now, TZ);
    for (let t = now; t > now - 70 * 86_400_000; t -= 3_600_000) expect(of(t), String(t)).toBe(dayDiff(now, t, TZ));
  });
  it('costs few time-zone conversions however many samples there are', () => {
    const steps = Array.from({ length: 6000 }, (_, i) => ({ ...sample('steps', 10, -(i % 60)), start: at(-(i % 60)) + i, end: at(-(i % 60)) + i }));
    const spy = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts');
    gatedDaily(steps, 'steps', NOW + 1, TZ);
    const calls = spy.mock.calls.length;
    spy.mockRestore();
    expect(calls).toBeLessThan(1500);
  });
});

describe('baseline window', () => {
  it('leaves a worse-than-usual day out of the centre', () => {
    const usual = history(30).filter(x => x.end !== at(-5));
    const b = computeBaseline([...usual, sample('hrv_rmssd', 25, -5)], NOW, TZ);
    expect(b.days.hrv_rmssd).toBe(29);
    expect(b.hrvMs).toBe(computeBaseline(usual, NOW, TZ).hrvMs);
  });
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
