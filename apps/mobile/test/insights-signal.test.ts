import { describe, expect, it } from 'vitest';
import { addDays, fromWall, type HealthMetric, type HealthSample } from '@parabolic/shared';
import type { CapacityBreakdown, CapacityPart } from '@parabolic/scheduler';
import type { ReasonPart } from '../src/state/insights';
import { dayWord, signalPage } from '../src/state/insights-signal';

const TZ = 'Europe/Rome';
const text = (r: ReasonPart[]) => r.map(p => p.text).join('');
const now = fromWall(2026, 10, 28, 12, 0, TZ);

let seq = 0;
/** One reading per day, `values` oldest first with the last on today. `undefined` is a day with no reading. */
function days(metric: HealthMetric, values: (number | undefined)[]): HealthSample[] {
  const out: HealthSample[] = [];
  values.forEach((v, i) => {
    if (v == null) return;
    const at = addDays(now, i - (values.length - 1), TZ) + 8 * 3600_000; // addDays gives local midnight; 08:00 is the morning reading
    out.push({ id: `s${seq++}`, metric, value: v, unit: metric === 'hrv_rmssd' ? 'ms' : 'bpm', source: 'health_connect:com.ouraring.oura', start: at - 60_000, end: at });
  });
  return out;
}

const breakdown = (key: 'hrv' | 'resting_hr', shown: number, missing = false): CapacityBreakdown => {
  const p: CapacityPart = { key, points: shown, shown, missing, facts: {} };
  return { start: 50, value: 55, bodyShown: shown, confidence: 'high', usedSignals: 1, hasCheckIn: false, parts: [p] };
};

const usualHrv = [50, 48, 52, 49, 51, 47, 53, 50, 49, 52, 48, 51, 50];
const usualRhr = [58, 57, 59, 58, 59, 58, 57, 59, 58, 58, 59, 57, 58];

describe('signalPage', () => {
  it('says inside your usual range and the points it added', () => {
    const samples = days('hrv_rmssd', [...usualHrv, 52]);
    const page = signalPage({ metric: 'hrv_rmssd', samples, now, tz: TZ, breakdown: breakdown('hrv', 3) });
    expect(page.state).toBe('ok');
    expect(page.range).not.toBeNull();
    expect(page.points).toBe(3);
    const v = text(page.verdict);
    expect(v).toContain(`${Math.round(page.range!.lo)} to ${Math.round(page.range!.hi)} ms`);
    expect(v).toContain('Inside your usual range');
    expect(v).toContain('added 3 points');
    expect(page.series).toHaveLength(14);
  });

  it('counts days in a row over your usual', () => {
    const one = signalPage({ metric: 'resting_hr', samples: days('resting_hr', [...usualRhr, 66]), now, tz: TZ, breakdown: breakdown('resting_hr', -2) });
    expect(one.run).toBe(1);
    expect(text(one.verdict)).toContain('Above your usual range');
    const two = signalPage({ metric: 'resting_hr', samples: days('resting_hr', [...usualRhr.slice(0, 12), 66, 67]), now, tz: TZ, breakdown: breakdown('resting_hr', -3) });
    expect(two.run).toBe(2);
    expect(two.daysOver).toBe(2);
    expect(text(two.verdict)).toContain('the second day in a row');
    expect(text(two.verdict)).toContain('took 3 points off');
  });

  it('words the run from the count without inventing ordinals', () => {
    expect(dayWord(2)).toBe('the second day in a row');
    expect(dayWord(3)).toBe('the third day in a row');
    expect(dayWord(7)).toBe('7 days in a row');
  });

  it('tells a day at exactly your usual from a day with no reading', () => {
    const series = [...usualRhr.slice(0, 11), undefined, 58, 58];
    const page = signalPage({ metric: 'resting_hr', samples: days('resting_hr', series), now, tz: TZ, breakdown: breakdown('resting_hr', 0) });
    expect(page.usual).toBe(58);
    expect(page.diffs[13]).toBe(0);
    expect(page.diffs[11]).toBeUndefined();
    expect(page.series[11]).toBeUndefined();
  });

  it('says no reading today is neutral, not poor', () => {
    const page = signalPage({ metric: 'hrv_rmssd', samples: days('hrv_rmssd', [...usualHrv, undefined]), now, tz: TZ, breakdown: breakdown('hrv', 0, true) });
    expect(page.state).toBe('ok');
    expect(page.points).toBe(0);
    expect(text(page.verdict)).toContain('Not poor, just unknown');
  });

  it('stays neutral while learning', () => {
    const page = signalPage({ metric: 'hrv_rmssd', samples: days('hrv_rmssd', [undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, 50, 52, 49, 51]), now, tz: TZ, breakdown: breakdown('hrv', 4) });
    expect(page.state).toBe('learning');
    expect(page.points).toBe(0);
    expect(page.range).toBeNull();
    expect(page.nightsSoFar).toBe(3);
    expect(text(page.verdict)).toContain('3 of 5 nights');
  });

  it('is none with no readings at all', () => {
    const page = signalPage({ metric: 'resting_hr', samples: [], now, tz: TZ, breakdown: breakdown('resting_hr', 0, true) });
    expect(page.state).toBe('none');
    expect(page.points).toBe(0);
    expect(page.range).toBeNull();
  });
});
