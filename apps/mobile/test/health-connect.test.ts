import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, fromWall, type HealthSample } from '@parabolic/shared';
import { computeBaseline, createCapacityModel } from '@parabolic/scheduler';
import { HEALTH_CONSENT_VERSION, HEALTH_PERMISSION } from '../src/state/store';
import { readFileSync } from 'node:fs';
import {
  READ_DAYS, READ_METRICS, RECORD_TYPE, arrival, arrivalLines, consentOutdated, consentedMetrics, hrvSamples, readInSteps, readNights, singleFlight, minutesAsleep, nightHeartRate, respiratorySamples, restingSamples, skinTempSamples, sleepSamples, stepsSamples,
  type HeartRateRecord, type SleepRecord,
} from '../src/health/health-connect-map';
import { MINUTE as MIN_MS } from '@parabolic/shared';
import { createFiveMinuteMeans, fiveMinuteMeans, nightSegments, readNight } from '../src/health/health-connect-map';

const TZ = 'Europe/Rome';
const iso = (d: number, h: number, m = 0) => new Date(fromWall(2026, 11, d, h, m, TZ)).toISOString();
const oura = { metadata: { dataOrigin: 'com.ouraring.oura', recordingMethod: 2 } };
const NOW = fromWall(2026, 11, 2, 9, 0, TZ);

describe('sleep from Health Connect', () => {
  it('counts asleep stages only', () => {
    const r: SleepRecord = { ...oura, startTime: iso(1, 23), endTime: iso(2, 7), stages: [
      { startTime: iso(1, 23), endTime: iso(1, 23, 20), stage: 1 }, // awake
      { startTime: iso(1, 23, 20), endTime: iso(2, 3), stage: 4 },
      { startTime: iso(2, 3), endTime: iso(2, 6, 30), stage: 6 },
      { startTime: iso(2, 6, 30), endTime: iso(2, 7), stage: 3 }, // out of bed
    ] };
    expect(minutesAsleep(r)).toBe(7 * 60 + 10);
    expect(minutesAsleep({ ...r, stages: undefined })).toBe(8 * 60);
  });

  it('keeps the longest session per source and wake day, so a nap never replaces the night', () => {
    const night = { ...oura, startTime: iso(1, 23), endTime: iso(2, 7) };
    const nap = { ...oura, startTime: iso(2, 14), endTime: iso(2, 14, 50) };
    const tiny = { ...oura, startTime: iso(2, 16), endTime: iso(2, 16, 20) };
    const s = sleepSamples([nap, night, tiny], TZ, NOW);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ metric: 'sleep_duration', value: 480, unit: 'min', source: 'health_connect:com.ouraring.oura', quality: 'medium' });
  });

  it('keeps one night from each source, for the model to choose by quality', () => {
    const other = { metadata: { dataOrigin: 'com.google.android.apps.fitness', recordingMethod: 3 } };
    const s = sleepSamples([{ ...oura, startTime: iso(1, 23), endTime: iso(2, 7) }, { ...other, startTime: iso(1, 22), endTime: iso(2, 6) }], TZ, NOW);
    expect(s.map(x => [x.source, x.quality])).toEqual([['health_connect:com.google.android.apps.fitness', 'low'], ['health_connect:com.ouraring.oura', 'medium']]);
  });
});

describe('other metrics from Health Connect', () => {
  it('read HRV, resting heart rate and steps with their units, and drop impossible values', () => {
    expect(hrvSamples([{ ...oura, time: iso(2, 6), heartRateVariabilityMillis: 48 }, { ...oura, time: iso(2, 6), heartRateVariabilityMillis: 0 }]))
      .toMatchObject([{ metric: 'hrv_rmssd', value: 48, unit: 'ms' }]);
    expect(restingSamples([{ ...oura, time: iso(2, 6), beatsPerMinute: 54 }, { ...oura, time: iso(2, 6), beatsPerMinute: 400 }]))
      .toMatchObject([{ metric: 'resting_hr', value: 54, unit: 'bpm' }]);
    expect(stepsSamples([{ ...oura, startTime: iso(2, 8), endTime: iso(2, 9), count: 1200 }])).toMatchObject([{ metric: 'steps', value: 1200, unit: 'count' }]);
  });

  it('feed the baseline and raise confidence once there are enough days', () => {
    // 11 nights up to last night (fromWall rolls 23 + 10 October over to 2 November).
    const at = (day: number, h: number) => new Date(fromWall(2026, 10, day, h, 0, TZ)).toISOString();
    const nights = Array.from({ length: 11 }, (_, i) => ({ ...oura, startTime: at(22 + i, 23), endTime: at(23 + i, 7) }));
    const hrv = Array.from({ length: 11 }, (_, i) => ({ ...oura, time: at(23 + i, 7), heartRateVariabilityMillis: 50 + (i % 3) }));
    const samples = [...sleepSamples(nights, TZ, NOW), ...hrvSamples(hrv)];
    const base = computeBaseline(samples, NOW, TZ);
    expect(base.days.sleep_duration).toBeGreaterThanOrEqual(5);
    const cap = createCapacityModel({ samples, reports: [], events: [], settings: { ...DEFAULT_SETTINGS, timeZone: TZ, adaptToHealth: true }, asOf: NOW }).at(NOW);
    expect(cap.recovery).not.toBeNull();
  });
});

describe('sleep stages from Health Connect', () => {
  it('keeps stage minutes on the night', () => {
    const start = fromWall(2026, 11, 1, 23, 0, TZ);
    const seg = (from: number, min: number, stage: number) => ({ startTime: new Date(start + from * 60_000).toISOString(), endTime: new Date(start + (from + min) * 60_000).toISOString(), stage });
    const stages = [seg(0, 10, 1), seg(10, 200, 4), seg(210, 90, 5), seg(300, 100, 6), seg(400, 5, 7), seg(405, 4, 3)];
    const [night] = sleepSamples([{ ...oura, startTime: stages[0]!.startTime, endTime: stages[5]!.endTime, stages }], TZ, NOW);
    expect(night?.value).toBe(390);
    expect(night?.stages).toEqual({ deep: 90, rem: 100, light: 200, awake: 15 });
  });
  it('leaves stages off a session that has none', () => {
    const [night] = sleepSamples([{ ...oura, startTime: iso(1, 23), endTime: iso(2, 7) }], TZ, NOW);
    expect(night && 'stages' in night).toBe(false);
  });
});

describe('nightly readings from Health Connect', () => {
  it('reads breathing rate and drops impossible values', () => {
    expect(respiratorySamples([{ ...oura, time: iso(2, 6), rate: 14.5 }, { ...oura, time: iso(2, 6), rate: 0 }, { ...oura, time: iso(2, 6), rate: NaN }]))
      .toMatchObject([{ metric: 'respiratory_rate', value: 14.5, unit: 'brpm' }]);
  });
  it('reads skin temperature as the mean overnight change in Celsius', () => {
    const delta = (inCelsius: number) => ({ time: iso(2, 3), delta: { inCelsius, inFahrenheit: inCelsius * 1.8 } });
    const out = skinTempSamples([
      { ...oura, startTime: iso(1, 23), endTime: iso(2, 7), deltas: [delta(0.2), delta(0.4)] },
      { ...oura, startTime: iso(2, 23), endTime: iso(3, 7), deltas: [] },
      { ...oura, startTime: iso(3, 23), endTime: iso(4, 7), deltas: [delta(NaN)] },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ metric: 'skin_temp_delta', unit: 'degC', start: new Date(iso(1, 23)).getTime(), end: new Date(iso(2, 7)).getTime() });
    expect(out[0]?.value).toBeCloseTo(0.3, 6);
  });
});

describe('heart rate during sleep', () => {
  const START = fromWall(2026, 11, 1, 23, 0, TZ);
  const END = fromWall(2026, 11, 2, 7, 0, TZ);
  const source = 'health_connect:com.ouraring.oura';
  const asNight = (start = START, end = END) => ({ id: 'hc:sleep:n1', metric: 'sleep_duration' as const, value: 400, unit: 'min' as const, source, start, end });
  const record = (samples: { t: number; bpm: number }[], meta = oura): HeartRateRecord => ({
    ...meta, startTime: new Date(START).toISOString(), endTime: new Date(END).toISOString(),
    samples: samples.map(s => ({ time: new Date(s.t).toISOString(), beatsPerMinute: s.bpm })),
  });
  const everyMinute = (from: number, to: number, bpm: (t: number) => number) => {
    const out: { t: number; bpm: number }[] = [];
    for (let t = from; t < to; t += 60_000) out.push({ t, bpm: bpm(t) });
    return out;
  };

  it('reduces the night to the lowest 5-minute mean and when it came', () => {
    const low = fromWall(2026, 11, 2, 3, 0, TZ);
    const out = nightHeartRate(asNight(), [record(everyMinute(START, END, t => (t >= low && t < low + 5 * 60_000 ? 48 : 60)))]);
    expect(out.map(s => s.metric)).toEqual(['sleep_hr_min', 'sleep_hr_nadir_at']);
    expect(out[0]).toMatchObject({ value: 48, unit: 'bpm', source, start: END, end: END, id: 'hc:sleep_hr_min:hc:sleep:n1' });
    expect(out[1]?.unit).toBe('frac');
    expect(out[1]?.value).toBeCloseTo((low + 2.5 * 60_000 - START) / (END - START), 3);
    expect(out[1]?.value).toBeCloseTo(0.505, 2);
  });
  it('ignores heart rate outside the night', () => {
    const before = everyMinute(START - 30 * 60_000, START, () => 40);
    const out = nightHeartRate(asNight(), [record([...before, ...everyMinute(START, END, () => 60)])]);
    expect(out[0]?.value).toBe(60);
  });
  it('ignores heart rate from another source', () => {
    const other = { metadata: { dataOrigin: 'com.other.app', recordingMethod: 2 } };
    expect(nightHeartRate(asNight(), [record(everyMinute(START, END, () => 60), other)])).toEqual([]);
  });
  it('returns nothing when no 5-minute window has 3 samples', () => {
    expect(nightHeartRate(asNight(), [record(everyMinute(START, END, () => 60).filter((_, i) => i % 3 === 0))])).toEqual([]);
    expect(nightHeartRate(asNight(), [])).toEqual([]);
  });
  it('joins samples split over several records', () => {
    const mid = START + 4 * 3600_000;
    const out = nightHeartRate(asNight(), [record(everyMinute(mid, END, () => 58)), record(everyMinute(START, mid, () => 62))]);
    expect(out[0]?.value).toBe(58);
  });
  it('skips corrupt samples', () => {
    const out = nightHeartRate(asNight(), [record(everyMinute(START, END, (t) => (t === START + 3600_000 ? NaN : t === START + 7200_000 ? 0 : 60)))]);
    expect(out[0]?.value).toBe(60);
  });
  it('measures when it came across the autumn clock change in epoch time', () => {
    const start = fromWall(2026, 10, 24, 23, 0, TZ);
    const end = fromWall(2026, 10, 25, 7, 0, TZ);
    expect(end - start).toBe(9 * 3600_000);
    const low = start + 4.45 * 3600_000;
    const samples = everyMinute(start, end, t => (t >= low && t < low + 5 * 60_000 ? 48 : 60));
    const rec: HeartRateRecord = { ...oura, startTime: new Date(start).toISOString(), endTime: new Date(end).toISOString(), samples: samples.map(s => ({ time: new Date(s.t).toISOString(), beatsPerMinute: s.bpm })) };
    expect(nightHeartRate(asNight(start, end), [rec])[1]?.value).toBeCloseTo(0.5, 1);
    expect(nightHeartRate(asNight(start, end), [rec])[1]?.value).toBeLessThan(0.52);
  });
});

describe('what Parabolic asks Health Connect for', () => {
  it('asks for the new record types and reads 60 days', () => {
    expect(RECORD_TYPE).toMatchObject({ respiratory_rate: 'RespiratoryRate', skin_temp_delta: 'SkinTemperature', sleep_hr_min: 'HeartRate' });
    expect(READ_DAYS).toBe(60);
  });
  it('declares a read permission for every record type and no write permission', () => {
    const app = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8')) as { expo: { android: { permissions: string[] } } };
    const perms = app.expo.android.permissions;
    for (const p of ['READ_RESPIRATORY_RATE', 'READ_SKIN_TEMPERATURE', 'READ_HEART_RATE']) expect(perms).toContain(`android.permission.health.${p}`);
    expect(perms.filter(p => p.includes('.WRITE_'))).toEqual([]);
  });
  it('names the new readings in the consent record', () => {
    expect(HEALTH_PERMISSION).toBe('health_connect:read:sleep,hrv,resting_hr,steps,respiratory_rate,skin_temp,sleep_hr');
  });
});

describe('reading nights of heart rate', () => {
  const NIGHT_END = fromWall(2026, 11, 1, 7, 0, TZ);
  const night = (id: string, end = NIGHT_END): HealthSample => ({ id, metric: 'sleep_duration' as const, value: 400, unit: 'min' as const, source: 'health_connect:com.ouraring.oura', start: end - 8 * 3600_000, end });
  const rec = (n: HealthSample): HeartRateRecord => ({
    ...oura, startTime: new Date(n.start).toISOString(), endTime: new Date(n.end).toISOString(),
    samples: Array.from({ length: 60 }, (_, i) => ({ time: new Date(n.start + i * 60_000).toISOString(), beatsPerMinute: 55 })),
  });

  it('reads a night once', async () => {
    const cache = new Map<string, HealthSample[]>();
    let reads = 0;
    const read = async (n: HealthSample) => { reads++; return [rec(n)]; };
    const a = await readNights([night('a')], read, cache, NOW);
    const b = await readNights([night('a')], read, cache, NOW);
    expect(reads).toBe(1);
    expect(a).toHaveLength(2);
    expect(b).toEqual(a);
  });
  it('tries again next time after a failed read, and still returns the other nights', async () => {
    const cache = new Map<string, HealthSample[]>();
    let fail = true;
    const read = async (n: HealthSample) => { if (n.id === 'bad' && fail) throw new Error('rate limited'); return [rec(n)]; };
    const nights = [night('bad'), night('ok', NIGHT_END - 86_400_000)];
    expect(await readNights(nights, read, cache, NOW)).toHaveLength(2);
    fail = false;
    expect(await readNights(nights, read, cache, NOW)).toHaveLength(4);
  });
  it('keeps checking a recent night with no data, and remembers an old one', async () => {
    const cache = new Map<string, HealthSample[]>();
    let reads = 0;
    const read = async () => { reads++; return []; };
    await readNights([night('recent', NOW - 3600_000), night('old', NOW - 3 * 86_400_000)], read, cache, NOW);
    await readNights([night('recent', NOW - 3600_000), night('old', NOW - 3 * 86_400_000)], read, cache, NOW);
    expect(reads).toBe(3);
  });
});

describe('refreshing health readings', () => {
  it('publishes the quick readings before the heart-rate scan finishes', async () => {
    let finish: (v: never[]) => void = () => undefined;
    const published: number[] = [];
    const sample = { metric: 'steps' } as never;
    const run = readInSteps(['steps', 'sleep_hr_min'], m => (m === 'sleep_hr_min' ? new Promise<never[]>(r => { finish = r; }) : Promise.resolve([sample])), s => published.push(s.length));
    await new Promise(r => setTimeout(r, 0));
    expect(published).toEqual([1]);
    finish([]);
    await run;
    expect(published).toEqual([1, 1]);
  });
  it('runs one refresh at a time, and once more if asked meanwhile', async () => {
    let runs = 0;
    let release: () => void = () => undefined;
    const go = singleFlight(() => { runs++; return new Promise<void>(r => { release = r; }); });
    const first = go();
    void go();
    void go();
    expect(runs).toBe(1);
    release();
    await new Promise(r => setTimeout(r, 0));
    expect(runs).toBe(2);
    release();
    await first;
    expect(runs).toBe(2);
  });
});

describe('consent for the new readings', () => {
  it('reads only what an older consent named', () => {
    expect(consentedMetrics({ version: '1' })).toEqual(['sleep_duration', 'hrv_rmssd', 'resting_hr', 'steps']);
    expect(consentedMetrics({ version: HEALTH_CONSENT_VERSION })).toEqual(READ_METRICS);
  });
  it('knows when to ask again', () => {
    expect(consentOutdated({ version: '1' })).toBe(true);
    expect(consentOutdated({ version: HEALTH_CONSENT_VERSION })).toBe(false);
    expect(consentOutdated(null)).toBe(false);
    expect(consentOutdated({ version: '1', revokedAt: 5 })).toBe(false);
  });
});

describe('what arrived from Health Connect', () => {
  const air = { metadata: { dataOrigin: 'com.google.android.apps.fitness', recordingMethod: 2 } };

  it('counts readings, names each source app and finds the latest', () => {
    const a = arrival('hrv_rmssd', [
      { ...air, time: iso(1, 6), heartRateVariabilityMillis: 40 },
      { ...oura, time: iso(2, 6), heartRateVariabilityMillis: 44 },
      { ...air, time: iso(2, 7), heartRateVariabilityMillis: 42 },
    ]);
    expect(a.count).toBe(3);
    expect(a.sources).toEqual(['com.google.android.apps.fitness', 'com.ouraring.oura']);
    expect(a.latest).toBe(new Date(iso(2, 7)).getTime());
  });

  it('says how many nights have stages and which stages came', () => {
    const staged: SleepRecord = { ...air, startTime: iso(1, 23), endTime: iso(2, 7), stages: [
      { startTime: iso(1, 23), endTime: iso(2, 1), stage: 4 }, { startTime: iso(2, 1), endTime: iso(2, 2), stage: 5 },
      { startTime: iso(2, 2), endTime: iso(2, 3), stage: 6 }, { startTime: iso(2, 3), endTime: iso(2, 3, 10), stage: 1 },
    ] };
    const plain: SleepRecord = { ...air, startTime: iso(2, 23), endTime: iso(3, 7) };
    expect(arrival('sleep_duration', [staged, plain]).nights).toEqual({ total: 2, staged: 1, stages: ['light', 'deep', 'rem', 'awake'] });
  });

  it('gives the usual gap between heart rate readings', () => {
    const hr: HeartRateRecord = { ...air, startTime: iso(2, 1), endTime: iso(2, 1, 5), samples: [0, 1, 2, 3, 5].map(m => ({ time: iso(2, 1, m), beatsPerMinute: 55 })) };
    expect(arrival('sleep_hr_min', [hr]).everySec).toBe(60);
    expect(arrival('sleep_hr_min', [hr]).count).toBe(5);
  });

  it('reports nothing for no records, without guessing', () => {
    expect(arrival('steps', [])).toEqual({ count: 0, sources: [], latest: null });
  });

  it('keeps no reading values', () => {
    const a = arrival('resting_hr', [{ ...air, time: iso(2, 6), beatsPerMinute: 58 }]);
    expect(JSON.stringify(a)).not.toContain('58');
  });

  it('words what arrived plainly', () => {
    const a = { count: 9, sources: ['com.google.android.apps.fitness'], latest: fromWall(2026, 11, 3, 7, 5, TZ), nights: { total: 9, staged: 8, stages: ['light', 'deep', 'rem', 'awake'] as ('light' | 'deep' | 'rem' | 'awake')[] } };
    expect(arrivalLines(a, 14, TZ)).toEqual(['9 readings in 14 days · latest Tue 07:05', 'From com.google.android.apps.fitness', '8 of 9 nights with stages: light, deep, REM, awake']);
    expect(arrivalLines({ count: 0, sources: [], latest: null }, 2, TZ)).toEqual(['Nothing in the last 2 days']);
    expect(arrivalLines({ count: 2880, sources: ['x'], latest: null, everySec: 300 }, 2, TZ)[2]).toBe('About every 5 minutes');
  });
});

describe('one night, read live', () => {
  const fitbit = { metadata: { dataOrigin: 'com.fitbit.FitbitMobile', recordingMethod: 2 } };
  const start = fromWall(2026, 11, 2, 0, 0, TZ);
  const end = fromWall(2026, 11, 2, 8, 0, TZ);
  const night = { start, end };
  const t = (min: number) => new Date(start + min * MIN_MS).toISOString();
  const stage = (from: number, to: number, code: number) => ({ startTime: t(from), endTime: t(to), stage: code });
  const session: SleepRecord = { ...fitbit, startTime: t(0), endTime: t(480), stages: [stage(0, 200, 4), stage(200, 260, 6), stage(260, 460, 5), stage(460, 480, 1)] };

  it('turns stages into ordered segments, leaving out stages with no phase', () => {
    const segments = nightSegments([stage(30, 60, 6), stage(0, 30, 4), stage(60, 90, 3), stage(90, 120, 2), stage(120, 150, 7), stage(150, 180, 5)], night);
    expect(segments.map(s => s.stage)).toEqual(['light', 'rem', 'awake', 'deep']);
  });

  it('merges touching segments of one phase and never lets segments overlap or leave the night', () => {
    const segments = nightSegments([stage(-10, 30, 4), stage(30, 60, 4), stage(50, 90, 5), stage(470, 500, 6)], night);
    expect(segments).toEqual([
      { start, end: start + 60 * MIN_MS, stage: 'light' },
      { start: start + 60 * MIN_MS, end: start + 90 * MIN_MS, stage: 'deep' },
      { start: start + 470 * MIN_MS, end, stage: 'rem' },
    ]);
  });

  it('reduces heart rate to five-minute means', () => {
    const record: HeartRateRecord = { ...fitbit, startTime: t(0), endTime: t(11), samples: [
      { time: t(1), beatsPerMinute: 50 }, { time: t(2), beatsPerMinute: 52 }, { time: t(3), beatsPerMinute: 54 },
      { time: t(6), beatsPerMinute: 60 }, // one sample is not enough for a mean: a gap, not a value
      { time: t(11), beatsPerMinute: 70 }, { time: t(12), beatsPerMinute: 70 }, { time: t(13), beatsPerMinute: 70 },
    ] };
    expect(fiveMinuteMeans([record], night, 'com.fitbit.FitbitMobile')).toEqual([
      { at: start + 2.5 * MIN_MS, bpm: 52 },
      { at: start + 12.5 * MIN_MS, bpm: 70 },
    ]);
  });

  it('uses only the night, the source and readings that are possible', () => {
    const record: HeartRateRecord = { metadata: { dataOrigin: 'other' }, startTime: t(0), endTime: t(4), samples: [1, 2, 3].map(m => ({ time: t(m), beatsPerMinute: 40 })) };
    const mine: HeartRateRecord = { ...fitbit, startTime: t(-5), endTime: t(4), samples: [
      { time: t(-1), beatsPerMinute: 200 }, { time: t(1), beatsPerMinute: 60 }, { time: t(2), beatsPerMinute: 60 }, { time: t(3), beatsPerMinute: 60 }, { time: t(3.5), beatsPerMinute: 0 }, { time: 'bad', beatsPerMinute: 80 },
    ] };
    expect(fiveMinuteMeans([record, mine], night, 'com.fitbit.FitbitMobile')).toEqual([{ at: start + 2.5 * MIN_MS, bpm: 60 }]);
  });

  describe('at the density the Fitbit Air writes', () => {
    /** One sample every 2 seconds for 8 hours, in one-minute records, counting each time a sample is read. */
    const dense = () => {
      let reads = 0;
      const records: HeartRateRecord[] = [];
      for (let m = 0; m < 480; m++) {
        const samples = Array.from({ length: 30 }, (_, i) => {
          const time = t(m + i / 30);
          return { get time() { reads++; return time; }, beatsPerMinute: 60 };
        });
        records.push({ ...fitbit, startTime: t(m), endTime: t(m + 1), samples });
      }
      return { records, reads: () => reads };
    };

    it('reads 14,400 samples once each and keeps 96 means', () => {
      const { records, reads } = dense();
      const reducer = createFiveMinuteMeans(night, 'com.fitbit.FitbitMobile');
      for (let i = 0; i < records.length; i += 10) reducer.add(records.slice(i, i + 10)); // one page at a time
      const means = reducer.finish();
      expect(reads()).toBe(14_400);
      expect(means).toHaveLength(96);
      expect(means.every(m => m.bpm === 60)).toBe(true);
    });

    it('holds no reading once the page is added', () => {
      const reducer = createFiveMinuteMeans(night, 'com.fitbit.FitbitMobile');
      const { records } = dense();
      reducer.add(records);
      expect(JSON.stringify(reducer.finish())).not.toContain('beatsPerMinute');
      expect(Object.keys(reducer)).toEqual(['add', 'finish']);
    });

    it('drops each page before reading the next', async () => {
      const { records } = dense();
      const sizes: number[] = [];
      const r = await readNight(night, {
        sessions: async () => [session],
        heartRatePages: async onPage => { for (let i = 0; i < records.length; i += 60) { const page = records.slice(i, i + 60); onPage(page); sizes.push(page.length); } },
      });
      expect(sizes).toHaveLength(8);
      expect(r.status === 'ok' && r.detail.heartRate).toHaveLength(96);
    });
  });

  it('reads the night with its stages and five-minute means', async () => {
    const r = await readNight(night, { sessions: async () => [session], heartRatePages: async () => undefined });
    expect(r).toEqual({ status: 'ok', detail: { start, end, segments: nightSegments(session.stages, night), heartRate: [] } });
  });

  it('still reads a night without stages', async () => {
    const plain = { ...fitbit, startTime: t(0), endTime: t(480) };
    expect(await readNight(night, { sessions: async () => [plain], heartRatePages: async () => undefined })).toEqual({ status: 'ok', detail: { start, end, segments: [], heartRate: [] } });
  });

  it('picks the night over a daytime session that the read also returned', async () => {
    const day = { ...fitbit, startTime: t(470), endTime: t(600), stages: [stage(470, 600, 4)] };
    const r = await readNight(night, { sessions: async () => [day, session], heartRatePages: async () => undefined });
    expect(r.status === 'ok' && r.detail.end).toBe(end);
  });

  it('keeps the longest session of a wake day when a daytime session comes after the night', () => {
    const day = { ...fitbit, startTime: t(14 * 60), endTime: t(14 * 60 + 29 * 3), stages: [stage(14 * 60, 14 * 60 + 87, 4)] };
    const s = sleepSamples([session, day], TZ, NOW);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ start, end, cycles: 1 });
  });

  it('reports unavailable when the read fails', async () => {
    const fail = async () => { throw new Error('no'); };
    expect(await readNight(night, { sessions: fail, heartRatePages: async () => undefined })).toEqual({ status: 'unavailable' });
    expect(await readNight(night, { sessions: async () => [session], heartRatePages: fail })).toEqual({ status: 'unavailable' });
    expect(await readNight(night, { sessions: async () => [], heartRatePages: async () => undefined })).toEqual({ status: 'unavailable' });
  });

  it('holds on a 25-hour night', async () => {
    const a = fromWall(2026, 10, 24, 22, 0, TZ);
    const b = fromWall(2026, 10, 25, 8, 0, TZ);
    const iso2 = (min: number) => new Date(a + min * MIN_MS).toISOString();
    const rec: SleepRecord = { ...fitbit, startTime: iso2(0), endTime: iso2(660), stages: [{ startTime: iso2(0), endTime: iso2(330), stage: 4 }, { startTime: iso2(330), endTime: iso2(360), stage: 6 }, { startTime: iso2(360), endTime: iso2(660), stage: 5 }] };
    const segments = nightSegments(rec.stages, { start: a, end: b });
    expect(segments.reduce((n, s) => n + s.end - s.start, 0)).toBe(11 * 60 * MIN_MS);
    expect(sleepSamples([rec], TZ, b)[0]).toMatchObject({ cycles: 1 });
  });

  it('counts cycles on the sleep sample, and only there', () => {
    expect(sleepSamples([session], TZ, NOW)[0]?.cycles).toBe(1);
    expect(sleepSamples([{ ...fitbit, startTime: t(0), endTime: t(480) }], TZ, NOW)[0]).not.toHaveProperty('cycles');
  });

  it('never puts segments or the heart rate curve on a sample', () => {
    const text = JSON.stringify(sleepSamples([session], TZ, NOW));
    expect(text).not.toContain('segments');
    expect(text).not.toContain('heartRate');
  });
});
