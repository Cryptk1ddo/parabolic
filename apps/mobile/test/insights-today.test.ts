import { describe, expect, it } from 'vitest';
import { HOUR, MINUTE, fromWall } from '@parabolic/shared';
import type { CapacityBreakdown, CapacityPart, CapacityPartKey } from '@parabolic/scheduler';
import type { ReasonPart } from '../src/state/insights';
import { bestStretch, bridgeRows, bridgeScale, confidenceRow, partExplanation, todayVerdict } from '../src/state/insights-today';

const TZ = 'Europe/Rome';
const text = (r: ReasonPart[]) => r.map(p => p.text).join('');
const part = (key: CapacityPartKey, shown: number, extra: Partial<CapacityPart> = {}): CapacityPart => ({ key, points: shown, shown, missing: false, facts: {}, ...extra });
const missing = (key: CapacityPartKey): CapacityPart => ({ key, points: 0, shown: 0, missing: true, facts: {} });

const checkIn = part('check_in', 14, { facts: { energy: 80, fatigue: 28, score: 78, weight: 0.5 } });
const example: CapacityBreakdown = {
  start: 50, value: 55, bodyShown: -2, confidence: 'high', usedSignals: 4, hasCheckIn: true,
  parts: [
    part('sleep', -4, { facts: { value: 380, baseline: 420, weight: 0.5 } }),
    part('hrv', 1, { facts: { value: 52, baseline: 49, weight: 0.5 } }),
    part('resting_hr', 0, { facts: { value: 58, baseline: 58, weight: 0.5 } }),
    part('sleep_consistency', 1, { facts: { value: 75, baseline: 70, weight: 0.5 } }),
    missing('movement'),
    checkIn,
    part('time_of_day', -4, { facts: { value: 0.94 } }),
    part('meetings', -3, { facts: { minutesLeft: 105 } }),
  ],
};
const none: CapacityBreakdown = {
  start: 65, value: 65, bodyShown: 0, confidence: 'low', usedSignals: 0, hasCheckIn: false,
  parts: [missing('sleep'), missing('hrv'), missing('resting_hr'), missing('sleep_consistency'), missing('movement'), missing('check_in'),
    part('time_of_day', 0, { facts: { value: 1 } }), part('meetings', 0, { facts: { minutesLeft: 0 } })],
};

const d0 = fromWall(2026, 10, 20, 0, 0, TZ);
const at = (h: number) => d0 + h * HOUR;
const curve = (f: (h: number) => number) => Array.from({ length: 4 * 17 + 1 }, (_, i) => 6 + i / 4).map(h => ({ t: at(h), value: f(h) }));

describe('partExplanation', () => {
  it('explains the check-in with its own numbers', () => {
    expect(partExplanation(checkIn)).toBe('You said energy 80 and tiredness 28, which scores 78. It counts for half, so it moved today by 14.');
  });
  it('compares sleep with the person\'s own usual, using only facts', () => {
    expect(partExplanation(example.parts[0]!)).toBe('You slept 6h 20m, 40 min short of your usual 7h, so it moved today by −4.');
  });
  it('compares HRV and resting heart rate only with their own usual', () => {
    expect(partExplanation(example.parts[1]!)).toBe('Your HRV was 52 ms, 3 ms over your usual 49 ms, so it moved today by 1.');
    expect(partExplanation(example.parts[2]!)).toBe('Your resting heart rate was 58 bpm, the same as your usual 58 bpm, so it moved today by 0.');
  });
  it('says a missing reading counts as neutral', () => {
    expect(partExplanation(missing('hrv'))).toContain('neutral');
    expect(partExplanation(missing('check_in'))).toContain('neutral');
  });
  it('explains time of day, meetings and limit', () => {
    expect(partExplanation(example.parts[6]!)).toContain('moved today by −4');
    expect(partExplanation(example.parts[7]!)).toBe('You have 1h 45m of meetings left today, so it moved today by −3.');
    expect(partExplanation(part('limit', -2))).toContain('−2');
  });
});

describe('bridgeRows', () => {
  it('opens with the body folded, and the rows add up', () => {
    const rows = bridgeRows(example, null);
    expect(rows.map(r => r.label)).toEqual(['Start', 'Your body', 'Your check-in', 'Time of day', 'Meetings', 'Capacity now']);
    const steps = rows.filter(r => r.kind === 'step');
    expect(rows[0]!.value + steps.reduce((a, r) => a + r.value, 0)).toBe(rows[rows.length - 1]!.value);
    expect(rows[1]).toMatchObject({ detail: '4 signals', value: -2, open: false });
    expect(rows.flatMap(r => r.children ?? [])).toEqual([]);
  });
  it('chains each bar from where the last one ended', () => {
    const rows = bridgeRows(example, null);
    expect(rows.map(r => [r.from, r.to])).toEqual([[50, 50], [50, 48], [48, 62], [62, 58], [58, 55], [55, 55]]);
  });
  it('opens one row at a time and shows its explanation', () => {
    const rows = bridgeRows(example, 'check_in');
    expect(rows.filter(r => r.open).map(r => r.key)).toEqual(['check_in']);
    expect(rows.find(r => r.key === 'check_in')!.explanation).toContain('You said energy 80');
  });
  it('opens the body into its signals, hiding consistency and movement when missing, and linking where pages exist', () => {
    const rows = bridgeRows({ ...example, parts: example.parts.map(p => p.key === 'sleep_consistency' ? missing('sleep_consistency') : p) }, 'body');
    const kids = rows.find(r => r.key === 'body')!.children!;
    expect(kids.map(k => k.key)).toEqual(['sleep', 'hrv', 'resting_hr']);
    expect(kids.map(k => k.route)).toEqual(['/insight/sleep', '/insight/hrv', '/insight/rhr']);
  });
  it('shows missing rows at zero, never as a loss', () => {
    const rows = bridgeRows(none, 'body');
    const kids = rows.find(r => r.key === 'body')!.children!;
    expect(kids.map(k => [k.key, k.detail, k.value, k.missing])).toEqual([
      ['sleep', 'No reading', 0, true], ['hrv', 'No reading', 0, true], ['resting_hr', 'No reading', 0, true],
    ]);
    const ci = rows.find(r => r.key === 'check_in')!;
    expect(ci).toMatchObject({ detail: 'Not done yet', value: 0, missing: true });
    expect(rows.every(r => r.from === r.to || r.kind !== 'step')).toBe(true);
  });
  it('adds a limit row only when a clamp changed the result', () => {
    const withLimit = { ...example, value: 53, parts: [...example.parts, part('limit', -2)] };
    expect(bridgeRows(withLimit, null).map(r => r.label)).toContain('Limit');
    expect(bridgeRows(example, null).map(r => r.label)).not.toContain('Limit');
  });
  it('counts the signals actually used', () => {
    expect(bridgeRows({ ...example, usedSignals: 1 }, null)[1]!.detail).toBe('1 signal');
  });
});

describe('bridgeScale', () => {
  it('uses 8 points per point when it fits and shrinks to fit when it does not', () => {
    const rows = bridgeRows(example, null);
    expect(bridgeScale(rows, 180).perPoint).toBe(8);
    expect(bridgeScale(rows, 100).perPoint).toBeLessThan(8);
    const s = bridgeScale(rows, 100);
    expect(s.x(62)).toBeLessThanOrEqual(100);
    expect(s.x(48)).toBeGreaterThanOrEqual(0);
  });
});

describe('bestStretch', () => {
  it('finds the best stretch left', () => {
    const c = curve(h => (h >= 16 && h <= 18 ? 60 : 45));
    expect(bestStretch(c, at(14))).toEqual({ start: at(16), end: at(18), value: 60 });
  });
  it('looks only at what is left of the day', () => {
    const c = curve(h => (h < 12 ? 80 : h >= 16 && h <= 18 ? 60 : 45));
    expect(bestStretch(c, at(14))?.value).toBe(60);
  });
  it('says nothing when the rest of the day is flat within 2 points', () => {
    expect(bestStretch(curve(h => 50 + (h > 15 ? 2 : 0)), at(14))).toBeNull();
  });
  it('says nothing with no curve left', () => {
    expect(bestStretch([], at(14))).toBeNull();
    expect(bestStretch(curve(() => 50), at(23.9))).toBeNull();
  });
});

describe('todayVerdict', () => {
  it('names what moved today the most and the best stretch', () => {
    const t = text(todayVerdict(example, { start: at(16), end: at(18), value: 60 }, TZ));
    expect(t).toContain('Your check-in');
    expect(t).toContain('16:00 to 18:00');
  });
  it('leaves the stretch out when there is none', () => {
    expect(text(todayVerdict(example, null, TZ))).not.toContain('stretch');
  });
  it('says not poor, just unknown, with no signals', () => {
    expect(text(todayVerdict(none, null, TZ))).toContain('Not poor, just unknown');
  });
});

describe('confidenceRow', () => {
  it('names the signals used and the check-in', () => {
    expect(confidenceRow(example)).toEqual({ value: 'High', detail: '4 signals and your check-in' });
    expect(confidenceRow(none)).toEqual({ value: 'Low', detail: 'No signals and no check-in yet' });
    expect(confidenceRow({ ...none, confidence: 'medium', hasCheckIn: true })).toEqual({ value: 'Medium', detail: 'No signals, with your check-in' });
  });
});

void MINUTE;
