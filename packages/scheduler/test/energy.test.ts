import { describe, expect, it } from 'vitest';
import { MINUTE, addDays, atMinuteOfDay, formatHM, fromWall, type HealthSample } from '@parabolic/shared';
import { createCapacityModel, energyCurve, INERTIA_END_MIN } from '../src';
import { world } from './helpers';

const curveFor = (w: ReturnType<typeof world>, samples = w.samples) => {
  const model = createCapacityModel({ samples, reports: w.reports, events: w.events, settings: w.settings, asOf: w.now });
  return { model, curve: energyCurve(model, w.now, w.settings.timeZone) };
};

describe('energy curve', () => {
  it('agrees with the readiness score at every point, minus meeting load', () => {
    const w = world();
    const { model, curve } = curveFor(w);
    for (const p of curve.points.filter((_, i) => i % 6 === 0)) {
      const e = model.at(p.t);
      expect(Math.abs(p.value - Math.min(100, e.value + e.loadPenalty))).toBeLessThanOrEqual(0.6);
    }
  });

  it('marks the end of sleep inertia 110 minutes after waking', () => {
    const w = world();
    const { curve } = curveFor(w);
    const tz = w.settings.timeZone;
    expect(formatHM(curve.wakeAt!, tz)).toBe('07:00');
    const m = curve.markers.find(x => x.kind === 'inertia_end')!;
    expect(m.t - curve.wakeAt!).toBe(INERTIA_END_MIN * MINUTE);
    expect(m.label).toBe('end of sleep inertia');
  });

  it('finds the post-lunch dip, the afternoon rise and the evening wind-down, in that order', () => {
    const w = world();
    const { curve } = curveFor(w);
    const tz = w.settings.timeZone;
    const kinds = curve.markers.map(m => m.kind);
    expect(kinds).toEqual(['inertia_end', 'dip', 'rise', 'wind_down']);
    const at = (k: string) => Number(formatHM(curve.markers.find(m => m.kind === k)!.t, tz).slice(0, 2));
    expect(at('dip')).toBeGreaterThanOrEqual(12);
    expect(at('dip')).toBeLessThanOrEqual(14);
    expect(at('rise')).toBeGreaterThanOrEqual(15);
    expect(at('rise')).toBeLessThanOrEqual(17);
    expect(at('wind_down')).toBeGreaterThanOrEqual(19);
  });

  it('shifts the whole rhythm with a later wake time', () => {
    const w = world({ clock: '13:00' });
    const tz = w.settings.timeZone;
    // Replace last night's sleep: woke at 10:45 instead of 07:00.
    const wake = atMinuteOfDay(w.day0, 10 * 60 + 45, tz);
    const samples: HealthSample[] = [
      ...w.samples.filter(s => !(s.metric === 'sleep_duration' && s.end >= w.day0)),
      { id: 'late', metric: 'sleep_duration', value: 480, unit: 'min', source: 'demo', start: wake - 480 * MINUTE, end: wake, quality: 'high' },
    ];
    const early = curveFor(world({ clock: '13:00' })).curve;
    const late = curveFor(w, samples).curve;
    expect(formatHM(late.wakeAt!, tz)).toBe('10:45');
    expect(formatHM(late.markers.find(m => m.kind === 'inertia_end')!.t, tz)).toBe('12:35');
    const dip = (c: typeof early) => c.markers.find(m => m.kind === 'dip')!.t;
    expect((dip(late) - dip(early)) / (60 * MINUTE)).toBeCloseTo(3.75, 0);
  });

  it('is lower across the board after short sleep', () => {
    const typical = curveFor(world()).curve;
    const short = curveFor(world({ scenario: 'short_sleep' })).curve;
    expect(short.peak!.value).toBeLessThan(typical.peak!.value - 15);
  });

  it('covers 25 hours on the fall-back day without gaps', () => {
    const ref = fromWall(2026, 10, 25, 12, 0, 'Europe/Rome');
    const w = world({ ref });
    const { curve } = curveFor(w);
    // 10-minute samples from local midnight to the next local midnight (exclusive).
    expect(curve.points[0]!.t).toBe(w.day0);
    expect(curve.points.length).toBe(25 * 6);
    expect(addDays(w.day0, 1, 'Europe/Rome') - curve.points[curve.points.length - 1]!.t).toBe(10 * MINUTE);
  });
});
