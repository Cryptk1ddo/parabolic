import { describe, expect, it } from 'vitest';
import { HOUR, fromWall, startOfDay, minuteOfDay } from '@parabolic/shared';
import type { CapacityBreakdown, CapacityPart, CapacityPartKey } from '@parabolic/scheduler';
import type { ReasonPart } from '../src/state/insights';
import { bestStretch, curveSummary, visibleLabels, bridgeRows, bridgeScale, confidenceRow, daySamples, partExplanation, toggleOpen, todayVerdict, wallHour } from '../src/state/insights-today';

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

describe('readings without a baseline, and sleep against 7 hours', () => {
  const learning = part('hrv', 0, { missing: true, facts: { learning: true, value: 52, daysSoFar: 3 } });
  it('says learning with how many days it has, not "No reading"', () => {
    const rows = bridgeRows({ ...none, parts: none.parts.map(p => (p.key === 'hrv' ? learning : p)) }, 'body');
    const hrv = rows.find(r => r.key === 'body')!.children!.find(k => k.key === 'hrv')!;
    expect(hrv).toMatchObject({ detail: 'Learning, 3 of 5', value: 0, missing: true });
    expect(partExplanation(learning)).toBe("Your HRV was 52 ms. It is still learning what's usual for you, 3 of 5 days so far, so it counts as neutral and does not change your capacity.");
    expect(partExplanation(part('resting_hr', 0, { missing: true, facts: { learning: true, value: 60, daysSoFar: 1 } })))
      .toBe("Your resting heart rate was 60 bpm. It is still learning what's usual for you, 1 of 5 days so far, so it counts as neutral and does not change your capacity.");
  });
  it('still says no reading when there is no reading', () => {
    expect(bridgeRows(none, 'body').find(r => r.key === 'body')!.children!.find(k => k.key === 'hrv')!.detail).toBe('No reading');
  });
  const byDefault = part('sleep', -4, { facts: { value: 392, baseline: 420, weight: 0.5, baselineIsDefault: true } });
  it('writes "against 7 hours" and never "usual" while sleep has no baseline of its own', () => {
    expect(partExplanation(byDefault)).toBe('You slept 6h 32m. Sleep counts against 7 hours until it learns yours, so it moved today by −4.');
    const rows = bridgeRows({ ...example, parts: example.parts.map(p => (p.key === 'sleep' ? byDefault : p)) }, 'body');
    const sleep = rows.find(r => r.key === 'body')!.children!.find(k => k.key === 'sleep')!;
    expect(sleep.detail).toBe('Against 7 hours until it learns yours');
    expect(`${partExplanation(byDefault)} ${sleep.detail}`).not.toMatch(/usual/i);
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

describe('with health signals off', () => {
  const SAID = 'Health signals are off in Settings, so this comes from your check-in, the time of day and your meetings.';
  const justCheckIn: CapacityBreakdown = { ...none, start: 78, value: 70, hasCheckIn: true, confidence: 'medium', parts: none.parts.map(p => (p.key === 'check_in' ? checkIn : p)) };

  it('says so in the verdict, with or without a check-in, and not "no readings have arrived"', () => {
    expect(text(todayVerdict(none, null, TZ, true))).toBe(SAID);
    expect(text(todayVerdict(justCheckIn, null, TZ, true))).toBe(SAID);
    expect(text(todayVerdict(none, { start: at(16), end: at(18), value: 60 }, TZ, true))).toBe(`${SAID} Your best stretch left is 16:00 to 18:00.`);
    expect(text(todayVerdict(none, null, TZ, false))).toContain('Not poor, just unknown');
  });
  it('names what the confidence rests on', () => {
    expect(confidenceRow(none, true)).toEqual({ value: 'Low', detail: 'The time of day and your meetings, no check-in yet' });
    expect(confidenceRow(justCheckIn, true)).toEqual({ value: 'Medium', detail: 'Your check-in, the time of day and your meetings' });
  });
  it('hides the signal rows', () => {
    expect(bridgeRows(none, null, true).map(r => r.label)).toEqual(['Start', 'Your check-in', 'Time of day', 'Meetings', 'Capacity now']);
    expect(bridgeRows(none, null, false).map(r => r.label)).toContain('Your body');
  });
});

describe('todayVerdict zone', () => {
  it('formats the stretch in the given zone, not UTC', () => {
    const s = { start: fromWall(2026, 10, 20, 16, 0, TZ), end: fromWall(2026, 10, 20, 18, 0, TZ), value: 60 };
    expect(text(todayVerdict(example, s, TZ))).toContain('16:00 to 18:00');
    expect(text(todayVerdict(example, s, 'America/New_York'))).not.toContain('16:00 to 18:00');
  });
});

describe('daySamples on the days the clocks change', () => {
  for (const [label, y, m, d] of [['spring forward', 2026, 3, 29], ['fall back', 2026, 10, 25]] as const) {
    it(`falls on wall-clock hours on ${label} (${y}-${m}-${d})`, () => {
      const noon = fromWall(y, m, d, 12, 0, TZ);
      const pts = daySamples(noon, TZ, () => 50, 15);
      expect(pts[0]!.h).toBe(6);
      expect(pts[pts.length - 1]!.h).toBe(23);
      for (const p of pts) expect(minuteOfDay(p.t, TZ) / 60).toBe(p.h);
      for (const h of [6, 9, 12, 21, 23]) expect(pts.find(p => p.h === h)!.t).toBe(fromWall(y, m, d, h, 0, TZ));
    });
    it(`puts Now and the best stretch on the same axis (${label})`, () => {
      const noon = fromWall(y, m, d, 12, 0, TZ);
      const pts = daySamples(noon, TZ, t => (wallHour(t, TZ) >= 16 && wallHour(t, TZ) <= 18 ? 60 : 45));
      const now = fromWall(y, m, d, 14, 0, TZ);
      expect(wallHour(now, TZ)).toBe(14);
      const s = bestStretch(pts, now)!;
      expect([wallHour(s.start, TZ), wallHour(s.end, TZ)]).toEqual([16, 18]);
      expect(pts.some(p => p.t === s.start && p.h === 16)).toBe(true);
    });
  }
  it('has a different number of elapsed hours than wall hours on a change day', () => {
    const pts = daySamples(fromWall(2026, 3, 29, 12, 0, TZ), TZ, () => 0);
    expect((pts[0]!.t - startOfDay(pts[0]!.t, TZ)) / HOUR).toBe(5);
  });
});

describe('explanations without invented numbers', () => {
  it('gives sleep consistency with no baseline a sentence with no baseline', () => {
    const t = partExplanation(part('sleep_consistency', 1, { facts: { value: 75, weight: 0.5 } }));
    expect(t).toBe('Your sleep times scored 75 out of 100 for consistency, so it moved today by 1.');
  });
  it('says half only at a weight of 0.5', () => {
    const f = { energy: 80, fatigue: 28, score: 78 };
    expect(partExplanation(part('check_in', 5, { facts: { ...f, weight: 0.5 } }))).toContain('counts for half');
    const third = partExplanation(part('check_in', 5, { facts: { ...f, weight: 0.3 } }));
    expect(third).toContain('counts for 30%');
    expect(third).not.toContain('half');
  });
});

describe('opening a child of the body', () => {
  const withMove = { ...example, parts: example.parts.map(p => (p.key === 'movement' ? part('movement', 0, { facts: { value: 4200 } }) : p)) };
  it('keeps the body open and explains just that child', () => {
    const rows = bridgeRows(withMove, 'movement');
    const body = rows.find(r => r.key === 'body')!;
    expect(body.open).toBe(true);
    expect(body.children!.filter(c => c.open).map(c => c.key)).toEqual(['movement']);
    expect(body.children!.find(c => c.key === 'movement')!.explanation).toContain('4200 steps');
  });
  it('closes the body when it is tapped while a child is open', () => {
    expect(toggleOpen('movement', 'body')).toBeNull();
    expect(toggleOpen('body', 'body')).toBeNull();
    expect(toggleOpen(null, 'body')).toBe('body');
    expect(toggleOpen('body', 'check_in')).toBe('check_in');
  });
});

describe('the rest of today', () => {
  it('says the exact value now, not the nearest 15-minute point', () => {
    expect(curveSummary({ nowValue: 57, stretch: null, tz: TZ })).toBe('Estimated capacity from 06:00 to 23:00. 57 now. Use the list for every hour.');
    expect(curveSummary({ nowValue: 57, stretch: { start: at(16), end: at(18), value: 60 }, tz: TZ }))
      .toBe('Estimated capacity from 06:00 to 23:00. 57 now. Best stretch left 16:00 to 18:00, around 60. Use the list for every hour.');
  });

  it('drops an axis label that would sit on one already kept, in order of priority', () => {
    const labels = [
      { key: 'now', x: 100, width: 30 }, { key: 'stretch', x: 190, width: 44 }, { key: '09:00', x: 110, width: 44 }, { key: '21:00', x: 300, width: 44 },
    ];
    expect(visibleLabels(labels).map(l => l.key)).toEqual(['now', 'stretch', '21:00']);
    expect(visibleLabels([{ key: 'a', x: 50, width: 40 }, { key: 'b', x: 95, width: 40 }]).map(l => l.key)).toEqual(['a', 'b']);
    expect(visibleLabels([{ key: 'a', x: 50, width: 40 }, { key: 'b', x: 85, width: 40 }]).map(l => l.key)).toEqual(['a']);
  });
});
