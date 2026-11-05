import { describe, expect, it } from 'vitest';
import { MINUTE, fromWall, type HealthSample } from '@parabolic/shared';
import { regularity, sleepNights } from '../src';

const ROME = 'Europe/Rome';
let seq = 0;
/** A night ending on `date` (d of October or November via fromWall roll-over), from the previous evening. */
const night = (tz: string, month: number, d: number, onsetMin = 23 * 60 + 30, asleep = 450, source = 'fitbit'): HealthSample => {
  const startAt = fromWall(2026, month, d - 1, Math.floor(onsetMin / 60), onsetMin % 60, tz);
  const wake = startAt + asleep * MINUTE;
  return { id: `n${seq++}`, metric: 'sleep_duration', value: asleep, unit: 'min', source, start: startAt, end: wake };
};
const run = (samples: HealthSample[], now: number, tz = ROME) => sleepNights(samples, now, tz);
const NOW = fromWall(2026, 10, 20, 10, 40, ROME);
const score = (samples: HealthSample[], now = NOW, tz = ROME) => regularity(run(samples, now, tz), tz);

describe('sleep nights', () => {
  it('lists nights oldest first with onset, wake and midpoint', () => {
    const a = night(ROME, 10, 19), b = night(ROME, 10, 20);
    const nights = run([b, a], NOW);
    expect(nights.map(n => n.day)).toEqual([-1, 0]);
    expect(nights[1]).toEqual({ day: 0, asleepMin: 450, onset: b.start, wake: b.end, midpoint: (b.start + b.end) / 2 });
  });
  it('uses only the primary source', () => {
    const fitbit = [16, 17, 18, 19, 20].map(d => night(ROME, 10, d));
    expect(run([...fitbit, night(ROME, 10, 20, 22 * 60, 500, 'phone')], NOW).map(n => n.asleepMin)).toEqual([450, 450, 450, 450, 450]);
  });
  it('leaves out implausible nights and sleep after now', () => {
    expect(run([night(ROME, 10, 19, 23 * 60, 30), night(ROME, 10, 21)], NOW)).toEqual([]);
  });
});

describe('sleep regularity', () => {
  it('scores identical nights 100', () => {
    expect(score([14, 15, 16, 17, 18, 19, 20].map(d => night(ROME, 10, d)))).toBe(100);
  });
  it('scores a 1-hour later bedtime each night at about 92', () => {
    expect(score([16, 17, 18, 19, 20].map((d, i) => night(ROME, 10, d, 21 * 60 + i * 60)))).toBeCloseTo(91.7, 0);
  });
  it('scores nights 12 hours apart far lower, since only the hours awake in both still match', () => {
    // Odd days sleep through the day (11:30–19:00), even days through the night.
    const s = score([14, 15, 16, 17, 18, 19, 20].map((d, i) => (i % 2 ? night(ROME, 10, d + 1, 11 * 60 + 30) : night(ROME, 10, d))));
    expect(s).toBeGreaterThan(30);
    expect(s).toBeLessThan(45);
  });
  it('needs 5 nights', () => {
    expect(score([17, 18, 19, 20].map(d => night(ROME, 10, d)))).toBeUndefined();
    expect(score([16, 17, 18, 19, 20].map(d => night(ROME, 10, d)))).toBeDefined();
  });
  it('needs two nights on consecutive days', () => {
    expect(score([2, 4, 6, 8, 10].map(d => night(ROME, 10, d)), fromWall(2026, 10, 10, 10, 40, ROME))).toBeUndefined();
  });
  it('compares only consecutive nights across a gap', () => {
    expect(score([10, 11, 12, 18, 19, 20].map(d => night(ROME, 10, d)))).toBe(100);
  });
  it('scores the same bedtime across the autumn clock change in Rome as regular', () => {
    const nights = [20, 21, 22, 23, 24, 25, 26, 27, 28].map(d => {
      const n = night(ROME, 10, d);
      return { ...n, end: fromWall(2026, 10, d, 7, 0, ROME) };
    });
    expect(score(nights, fromWall(2026, 10, 28, 10, 40, ROME))).toBeGreaterThanOrEqual(99);
  });
  it('scores the same bedtime across the autumn clock change in New York as regular', () => {
    const NY = 'America/New_York';
    const nights = [28, 29, 30, 31, 32, 33, 34, 35].map(d => {
      const n = night(NY, 10, d);
      return { ...n, end: fromWall(2026, 10, d, 7, 0, NY) };
    });
    expect(score(nights, fromWall(2026, 11, 4, 10, 40, NY), NY)).toBeGreaterThanOrEqual(99);
  });
});
