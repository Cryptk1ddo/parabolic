import { describe, expect, it } from 'vitest';
import { MINUTE, atMinuteOfDay, type HealthSample } from '@parabolic/shared';
import { computeBaseline, createCapacityModel, dailySeries, recoveryScore, signalsForDay, NEUTRAL_READINESS } from '../src';
import { world } from './helpers';

const capOf = (scenario: Parameters<typeof world>[0]) => {
  const w = world(scenario);
  return createCapacityModel({ samples: w.samples, reports: w.reports, events: w.events, settings: w.settings, asOf: w.now }).at(w.now);
};

describe('capacity model', () => {
  it('orders the scenarios: rested > typical > short sleep', () => {
    const rested = capOf({ scenario: 'rested' });
    const typical = capOf({ scenario: 'typical' });
    const short = capOf({ scenario: 'short_sleep' });
    expect(rested.value).toBeGreaterThan(typical.value);
    expect(typical.value).toBeGreaterThan(short.value);
    expect(short.label === 'Low' || short.label === 'Recover').toBe(true);
    expect(typical.confidence).toBe('high');
  });

  it('builds a personal baseline from prior days only', () => {
    const w = world();
    const b = computeBaseline(w.samples, w.now, w.settings.timeZone);
    expect(b.days.hrv_rmssd).toBe(28);
    expect(b.hrvMs).toBeGreaterThan(58);
    expect(b.hrvMs).toBeLessThan(70);
    // Today's short-sleep reading must not drag the baseline.
    const short = world({ scenario: 'short_sleep' });
    expect(computeBaseline(short.samples, short.now, short.settings.timeZone).hrvMs).toBe(b.hrvMs);
  });

  it('treats unknown as missing, not as poor', () => {
    const w = world({ scenario: 'no_wearable' });
    const none = createCapacityModel({ samples: [], reports: [], events: [], settings: w.settings, asOf: w.now }).at(w.now);
    expect(none.recovery).toBeNull();
    expect(none.subjective).toBeNull();
    expect(none.readiness).toBe(NEUTRAL_READINESS);
    expect(none.confidence).toBe('low');
    expect(none.missing).toContain('energy check-in');
  });

  it('no-wearable mode uses self-report only', () => {
    const c = capOf({ scenario: 'no_wearable' });
    expect(c.recovery).toBeNull();
    expect(c.subjective).not.toBeNull();
    expect(c.confidence).toBe('medium');
  });

  it('ignores health data entirely when adaptation is switched off', () => {
    const w = world({ scenario: 'short_sleep' });
    const on = createCapacityModel({ samples: w.samples, reports: [], events: [], settings: w.settings, asOf: w.now }).at(w.now);
    const off = createCapacityModel({ samples: w.samples, reports: [], events: [], settings: { ...w.settings, adaptToHealth: false }, asOf: w.now }).at(w.now);
    expect(on.recovery).not.toBeNull();
    expect(off.recovery).toBeNull();
    expect(off.readiness).toBe(NEUTRAL_READINESS);
  });

  it('does not compare HRV without a personal baseline', () => {
    const r = recoveryScore({ hrvMs: 30, sleepMin: 420 }, { days: {} });
    expect(r.used).toEqual(['sleep']);
    expect(r.missing).toContain('HRV baseline');
  });

  it('does not double count the same night from two sources', () => {
    const w = world();
    const tz = w.settings.timeZone;
    const wake = atMinuteOfDay(w.day0, 7 * 60, tz);
    const dup: HealthSample = { id: 'x', metric: 'sleep_duration', value: 470, unit: 'min', source: 'healthkit:other', start: wake - 470 * MINUTE, end: wake, quality: 'medium' };
    const s1 = signalsForDay(w.samples, [], w.now, tz);
    const s2 = signalsForDay([...w.samples, dup], [], w.now, tz);
    expect(s2.sleepMin).toBe(s1.sleepMin); // high-quality demo source wins; no sum
  });

  it('ignores samples recorded after now', () => {
    const w = world({ clock: '06:00' });
    const s = signalsForDay(w.samples, w.reports, w.now, w.settings.timeZone);
    expect(s.sleepMin).toBeUndefined(); // last night ends at 07:00
    expect(s.energy).toBeUndefined(); // check-in at 08:40
  });

  it('varies with time of day and remaining meetings, not with signals', () => {
    const w = world();
    const m = createCapacityModel({ samples: w.samples, reports: w.reports, events: w.events, settings: w.settings, asOf: w.now });
    const tz = w.settings.timeZone;
    const late = m.at(atMinuteOfDay(w.day0, 10 * 60 + 40, tz)).value;
    const slump = m.at(atMinuteOfDay(w.day0, 14 * 60 + 30, tz)).value;
    expect(late).toBeGreaterThan(slump);
  });
});

describe('dailySeries', () => {
  it('returns one value per day, oldest first and today last, with gaps left undefined', () => {
    const w = world();
    const tz = w.settings.timeZone;
    const hrv = dailySeries(w.samples, 'hrv_rmssd', tz, w.now, 14);
    expect(hrv).toHaveLength(14);
    expect(hrv.every(v => typeof v === 'number')).toBe(true);
    expect(hrv[13]).toBe(signalsForDay(w.samples, w.reports, w.now, tz).hrvMs);
    expect(dailySeries([], 'hrv_rmssd', tz, w.now, 3)).toEqual([undefined, undefined, undefined]);
  });
});
