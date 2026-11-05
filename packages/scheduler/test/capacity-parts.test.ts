import { describe, expect, it } from 'vitest';
import { demoWorld, type Scenario } from '@parabolic/fixtures';
import {
  DEFAULT_SETTINGS, MINUTE, addDays, atMinuteOfDay, startOfDay,
  type FixedEvent, type HealthMetric, type HealthSample, type Instant, type SubjectiveReport,
} from '@parabolic/shared';
import { NEUTRAL_READINESS, capacityParts, createCapacityModel, recoveryScore, recoverySteps, type CapacityBreakdown, type CapacityInputs } from '../src';
import { rng } from './helpers';

const TZ = 'Europe/Rome';
const DAY0 = Date.UTC(2026, 9, 20, 0, 0) - 2 * 60 * MINUTE; // 20 Oct 2026 00:00 CEST
const at = (hm: string, day0 = DAY0, tz = TZ): Instant => {
  const [h, m] = hm.split(':').map(Number);
  return atMinuteOfDay(day0, (h ?? 0) * 60 + (m ?? 0), tz);
};

const UNITS = { sleep_duration: 'min', hrv_rmssd: 'ms', resting_hr: 'bpm', steps: 'count', sleep_consistency: 'pct' } as const;
let n = 0;
const sample = (metric: keyof typeof UNITS, value: number, start: Instant, end: Instant): HealthSample => ({
  id: `s${n++}`, metric: metric as HealthMetric, value, unit: UNITS[metric], source: 'demo', start, end,
});

/** 41 earlier nights that centre on the given values (median exactly the centre), plus last night. */
function nights(opts: { sleep: number; hrv: number; rhr: number; steps?: number; day0?: number; asOf: Instant }): HealthSample[] {
  const day0 = opts.day0 ?? DAY0;
  const out: HealthSample[] = [];
  for (let i = 0; i < 41; i++) {
    // Small symmetric spread: a constant history has no spread and the outlier gate would reject every new reading.
    const k = i === 40 ? 0 : (i % 5) - 2;
    const day = addDays(day0, -(i + 1), TZ);
    const wake = at('06:40', day);
    out.push(sample('sleep_duration', 432 + k * 6, wake - (432 + k * 6) * MINUTE, wake));
    out.push(sample('hrv_rmssd', 48.7 + k * 0.4, wake - 60 * MINUTE, wake));
    out.push(sample('resting_hr', 58 + k * 0.5, wake - 60 * MINUTE, wake));
  }
  const wake = at('06:40', day0);
  out.push(sample('sleep_duration', opts.sleep, wake - opts.sleep * MINUTE, wake));
  out.push(sample('hrv_rmssd', opts.hrv, wake - 60 * MINUTE, wake));
  out.push(sample('resting_hr', opts.rhr, wake - 60 * MINUTE, wake));
  if (opts.steps != null) out.push(sample('steps', opts.steps, day0, at('12:00', day0)));
  return out;
}

const checkIn = (energy: number, fatigue: number, recordedAt: Instant): SubjectiveReport => ({ id: `r${n++}`, recordedAt, energy, fatigue });
const meeting = (start: Instant, end: Instant): FixedEvent => ({ id: `e${n++}`, title: 'Meeting', start, end, source: 'device_calendar', kind: 'meeting' });
const settings = { ...DEFAULT_SETTINGS, timeZone: TZ };

function worked(): CapacityInputs {
  return {
    samples: nights({ sleep: 392, hrv: 52, rhr: 59.6, steps: 6400, asOf: at('14:00') }),
    reports: [checkIn(80, 28, at('09:00'))],
    events: [meeting(at('14:30'), at('15:30')), meeting(at('16:00'), at('16:45'))],
    settings,
    asOf: at('14:00'),
  };
}
const noSignals = (): CapacityInputs => ({ samples: [], reports: [], events: [], settings, asOf: at('14:00') });

const shown = (b: CapacityBreakdown) => Object.fromEntries(b.parts.filter(p => !p.missing && (p.shown !== 0 || p.key === 'meetings')).map(p => [p.key, p.shown]));
const sumsUp = (b: CapacityBreakdown) => b.start + b.parts.reduce((s, p) => s + p.shown, 0);

describe('capacityParts', () => {
  it('builds today from the worked example', () => {
    // 41 nights at 7h12, HRV 48.7, resting 58. Last night 6h32, HRV 52, resting 59.6, 6,400 steps.
    // Energy 80, fatigue 28. Woke 06:40. Meetings 14:30-15:30 and 16:00-16:45. t = 14:00.
    const b = capacityParts(worked(), at('14:00'));
    expect(b.start).toBe(50);
    expect(shown(b)).toEqual({ sleep: -4, hrv: 3, resting_hr: -2, movement: 1, check_in: 14, time_of_day: -4, meetings: -3 });
    expect(b.bodyShown).toBe(-2);
    expect(b.value).toBe(55);
    expect(b.hasCheckIn).toBe(true);
    expect(b.usedSignals).toBe(4);
    expect(b.parts.find(p => p.key === 'sleep')?.facts).toMatchObject({ value: 392, baseline: 432, weight: 0.5 });
  });

  it('starts at the neutral score with no signals and no check-in', () => {
    const b = capacityParts(noSignals(), at('14:00'));
    expect(b.start).toBe(NEUTRAL_READINESS);
    expect(b.parts.filter(p => p.missing).map(p => p.key)).toEqual(expect.arrayContaining(['sleep', 'hrv', 'resting_hr', 'check_in']));
    expect(b.parts.filter(p => p.missing).every(p => p.shown === 0 && p.points === 0)).toBe(true);
    expect(sumsUp(b)).toBe(b.value);
  });

  it('counts signals in full when there is no check-in', () => {
    const input = { ...worked(), reports: [] };
    const b = capacityParts(input, at('14:00'));
    expect(b.start).toBe(50);
    expect(b.hasCheckIn).toBe(false);
    expect(b.parts.find(p => p.key === 'sleep')?.shown).toBe(-8);
    expect(b.parts.find(p => p.key === 'sleep')?.facts.weight).toBe(1);
    expect(b.parts.find(p => p.key === 'check_in')?.missing).toBe(true);
    expect(sumsUp(b)).toBe(b.value);
  });

  it('starts at the check-in score when there are no signals', () => {
    const input = { ...noSignals(), reports: [checkIn(80, 28, at('09:00'))] };
    const b = capacityParts(input, at('14:00'));
    expect(b.start).toBe(78);
    expect(b.bodyShown).toBe(0);
    expect(b.parts.filter(p => ['sleep', 'hrv', 'resting_hr', 'movement'].includes(p.key)).every(p => p.points === 0)).toBe(true);
    expect(sumsUp(b)).toBe(b.value);
  });

  it('adds a positive limit row when the recovery score is held at its floor of 8', () => {
    // Raw recovery is far below 8; the model lifts it to 8. (HRV after a night under 3 hours counts as missing.)
    const input: CapacityInputs = {
      samples: nights({ sleep: 120, hrv: 20, rhr: 75, steps: 500, asOf: at('12:00') }),
      reports: [], events: [], settings, asOf: at('12:00'),
    };
    const b = capacityParts(input, at('12:00'));
    const raw = 50 + recoverySteps({ sleepMin: 120, restingHr: 75, steps: 500 }, { sleepMin: 432, hrvMs: 48.7, restingHr: 58, days: {} }).delta;
    expect(raw).toBeLessThan(8);
    const limit = b.parts.find(p => p.key === 'limit')!;
    expect(limit.points).toBeCloseTo(8 - raw, 0);
    expect(limit.points).toBeGreaterThan(40);
    expect(limit.shown).toBeGreaterThan(40);
    expect(b.value).toBe(createCapacityModel(input).at(at('12:00')).value);
    expect(sumsUp(b)).toBe(b.value);
  });

  it('adds a limit row when the result is held at the floor of 5', () => {
    // Check-in of 0 and four hours of meetings: 0 - 5 is lifted to 5, so the limit is +10.
    const input: CapacityInputs = {
      samples: [], reports: [checkIn(0, 100, at('09:00'))],
      events: [meeting(at('14:00'), at('18:00'))], settings, asOf: at('14:00'),
    };
    const b = capacityParts(input, at('14:00'));
    const limit = b.parts.find(p => p.key === 'limit')!;
    expect(b.value).toBe(5);
    expect(limit.points).toBeCloseTo(10, 6);
    expect(limit.shown).toBe(10);
    expect(b.parts.find(p => p.key === 'meetings')!.shown).toBe(-5);
    expect(sumsUp(b)).toBe(b.value);
  });

  it('never gives a part with no points a share of the rounding leftover', () => {
    const input = { ...noSignals(), reports: [checkIn(80, 28, at('09:00'))] };
    const b = capacityParts(input, at('14:00'));
    const checkInPart = b.parts.find(p => p.key === 'check_in')!;
    expect(checkInPart.points).toBe(0);
    expect(checkInPart.shown).toBe(0);
    expect(b.parts.filter(p => Math.abs(p.points) < 1e-9).every(p => p.shown === 0)).toBe(true);
  });

  it('leaves out the limit row when nothing was clamped', () => {
    expect(capacityParts(worked(), at('14:00')).parts.some(p => p.key === 'limit')).toBe(false);
  });

  it('keeps the recovery results unchanged', () => {
    expect(recoveryScore({ sleepMin: 392, hrvMs: 52, restingHr: 59.6, steps: 6400 }, { sleepMin: 432, hrvMs: 48.7, restingHr: 58, days: {} }).score).toBe(46);
  });

  it('always adds up to the model across generated worlds', () => {
    const zones = ['Europe/Rome', 'America/New_York', 'Asia/Tokyo', 'Australia/Sydney'];
    const scenarios: Scenario[] = ['typical', 'rested', 'short_sleep', 'no_wearable'];
    const refs = [Date.UTC(2026, 9, 20, 10), Date.UTC(2026, 9, 25, 10), Date.UTC(2026, 2, 29, 10), Date.UTC(2026, 10, 1, 15)];
    for (let i = 0; i < 200; i++) {
      const r = rng(i + 1);
      const tz = zones[i % zones.length]!;
      const w = demoWorld(refs[i % refs.length]!, { timeZone: tz, scenario: scenarios[i % scenarios.length]!, clock: `${String(7 + Math.floor(r() * 12)).padStart(2, '0')}:05` });
      const day0 = startOfDay(w.now, tz);
      const events: FixedEvent[] = [];
      for (let k = 0, m = Math.floor(r() * 8); k < m; k++) {
        const start = atMinuteOfDay(day0, 7 * 60 + Math.floor(r() * 180) * 5, tz);
        events.push(meeting(start, start + (15 + Math.floor(r() * 12) * 10) * MINUTE));
      }
      const reports = r() < 0.3 ? [] : w.reports.length ? w.reports : [checkIn(Math.floor(r() * 100), Math.floor(r() * 100), w.now - 30 * MINUTE)];
      const input: CapacityInputs = { samples: r() < 0.15 ? [] : w.samples, reports, events, settings: w.settings, asOf: w.now };
      const t = w.now + Math.floor(r() * 40 * 12) * 5 * MINUTE;
      const b = capacityParts(input, t);
      expect(b.value).toBe(createCapacityModel(input).at(t).value);
      expect(b.start + b.parts.reduce((s, p) => s + p.shown, 0)).toBe(b.value);
      // The shown steps are forced to add up, so check the exact points too. The model rounds the recovery
      // score and the readiness (and, off today, the regressed base), each by at most half a point, so the
      // exact parts may differ from the model's exact value by up to about 1.5.
      const exact = createCapacityModel(input).at(t).exact;
      expect(Math.abs(b.start + b.parts.reduce((s, p) => s + p.points, 0) - exact)).toBeLessThan(1.5);
      for (const p of b.parts) expect(Math.abs(p.shown - p.points)).toBeLessThan(2);
      expect(b.bodyShown).toBe(b.parts.filter(p => ['sleep', 'hrv', 'resting_hr', 'sleep_consistency', 'movement'].includes(p.key)).reduce((s, p) => s + p.shown, 0));
    }
  });

  it('adds up on the day the clocks go back', () => {
    // 25 Oct 2026 in Rome has 25 hours.
    const day0 = startOfDay(Date.UTC(2026, 9, 25, 10), TZ);
    for (const hm of ['02:30', '06:00', '10:00', '14:00', '22:00']) {
      const t = atMinuteOfDay(day0, Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3)), TZ);
      const input: CapacityInputs = {
        samples: nights({ sleep: 400, hrv: 50, rhr: 59, steps: 4000, day0, asOf: t }),
        reports: [checkIn(60, 40, atMinuteOfDay(day0, 60, TZ))],
        events: [meeting(atMinuteOfDay(day0, 15 * 60, TZ), atMinuteOfDay(day0, 17 * 60, TZ))],
        settings,
        asOf: t,
      };
      const b = capacityParts(input, t);
      expect(b.value).toBe(createCapacityModel(input).at(t).value);
      expect(sumsUp(b)).toBe(b.value);
    }
  });

  describe('readings that have no baseline yet', () => {
    /** Today's HRV, resting heart rate and sleep, and only `earlier` earlier nights. */
    const fewNights = (earlier: number): CapacityInputs => {
      const all = nights({ sleep: 392, hrv: 52, rhr: 59.6, asOf: at('14:00') });
      const keep = new Set<string>();
      const days = all.filter(x => x.end < at('00:00')).map(x => startOfDay(x.end, TZ));
      for (const d of [...new Set(days)].sort((a, b) => b - a).slice(0, earlier)) keep.add(String(d));
      return { ...noSignals(), samples: all.filter(x => x.end >= at('00:00') || keep.has(String(startOfDay(x.end, TZ)))) };
    };

    it('says it is learning, with the reading and how many days it has, while keeping 0 points and missing', () => {
      const b = capacityParts(fewNights(3), at('14:00'));
      for (const key of ['hrv', 'resting_hr'] as const) {
        const p = b.parts.find(x => x.key === key)!;
        expect(p.missing).toBe(true);
        expect(p.points).toBe(0);
        expect(p.shown).toBe(0);
        expect(p.facts).toMatchObject({ learning: true, daysSoFar: 3 });
      }
      expect(b.parts.find(x => x.key === 'hrv')?.facts.value).toBe(52);
      expect(b.parts.find(x => x.key === 'resting_hr')?.facts.value).toBe(59.6);
    });

    it('is not learning once the baseline exists, and not learning with no reading at all', () => {
      const b = capacityParts(worked(), at('14:00'));
      expect(b.parts.find(x => x.key === 'hrv')?.facts.learning).toBe(false);
      const none = capacityParts(noSignals(), at('14:00'));
      expect(none.parts.find(x => x.key === 'hrv')?.facts.learning).toBe(false);
      expect(none.parts.find(x => x.key === 'hrv')?.facts.value).toBeUndefined();
    });

    it('marks sleep counted against 7 hours until a baseline exists', () => {
      const early = capacityParts(fewNights(2), at('14:00')).parts.find(x => x.key === 'sleep')!;
      expect(early.facts).toMatchObject({ value: 392, baseline: 420, baselineIsDefault: true });
      expect(capacityParts(worked(), at('14:00')).parts.find(x => x.key === 'sleep')?.facts).toMatchObject({ baseline: 432, baselineIsDefault: false });
    });

    it('does not change what the model computes', () => {
      const input = fewNights(3);
      const b = capacityParts(input, at('14:00'));
      expect(b.value).toBe(createCapacityModel(input).at(at('14:00')).value);
    });
  });
});
