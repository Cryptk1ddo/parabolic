import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, fromWall } from '@parabolic/shared';
import { computeBaseline, createCapacityModel } from '@parabolic/scheduler';
import { hrvSamples, minutesAsleep, restingSamples, sleepSamples, stepsSamples, type SleepRecord } from '../src/health/health-connect-map';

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
