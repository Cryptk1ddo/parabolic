import { describe, expect, it } from 'vitest';
import { MINUTE, fromWall, type SleepSegment, type SleepStage } from '@parabolic/shared';
import { MIN_REM_FOR_CYCLE_MIN, averageCycleMin, sleepCycles } from '../src/signals';

const TZ = 'Europe/Rome';
/** Wall times on the morning of 2 Nov 2026. */
const at = (h: number, m = 0) => fromWall(2026, 11, 2, h, m, TZ);
const seg = (start: number, end: number, stage: SleepStage): SleepSegment => ({ start, end, stage });

const example: SleepSegment[] = [
  seg(at(0, 8), at(0, 30), 'light'), seg(at(0, 30), at(1, 6), 'deep'), seg(at(1, 6), at(1, 30), 'light'), seg(at(1, 30), at(1, 42), 'rem'),
  seg(at(1, 42), at(2, 16), 'light'), seg(at(2, 16), at(2, 36), 'deep'), seg(at(2, 36), at(3, 14), 'light'), seg(at(3, 14), at(3, 18), 'awake'), seg(at(3, 18), at(3, 36), 'light'), seg(at(3, 36), at(3, 56), 'rem'),
  seg(at(3, 56), at(5, 10), 'light'), seg(at(5, 10), at(5, 40), 'rem'),
  seg(at(5, 40), at(5, 48), 'awake'), seg(at(5, 48), at(6, 10), 'light'), seg(at(6, 10), at(6, 20), 'rem'), seg(at(6, 20), at(6, 52), 'light'),
];

describe('sleep cycles', () => {
  it('ends a cycle at the end of a REM block', () => {
    const cycles = sleepCycles(example);
    expect(cycles).toHaveLength(4);
    expect(cycles.slice(0, 3).map(c => c.end)).toEqual([at(1, 42), at(3, 56), at(5, 40)]);
    expect(cycles[0]?.start).toBe(at(0, 8));
    expect(cycles[3]).toEqual({ start: at(5, 40), end: at(6, 52) });
  });

  it('counts one cycle for a night with no REM', () => {
    expect(sleepCycles([seg(at(1), at(3), 'light'), seg(at(3), at(5), 'deep')])).toEqual([{ start: at(1), end: at(5) }]);
  });

  it('returns no cycles for no segments, or a night with no sleep in it', () => {
    expect(sleepCycles([])).toEqual([]);
    expect(sleepCycles([seg(at(1), at(2), 'awake')])).toEqual([]);
  });

  it('does not end a cycle on a REM block under the minimum', () => {
    const short = at(2) + (MIN_REM_FOR_CYCLE_MIN * MINUTE - 1);
    expect(sleepCycles([seg(at(1), at(2), 'light'), seg(at(2), short, 'rem'), seg(short, at(4), 'light')])).toHaveLength(1);
  });

  it('joins REM segments that touch into one block', () => {
    const a = at(2, 3);
    expect(sleepCycles([seg(at(1), at(2), 'light'), seg(at(2), a, 'rem'), seg(a, at(2, 6), 'rem'), seg(at(2, 6), at(4), 'light')])).toHaveLength(1);
  });

  it('reads segments in any order', () => {
    expect(sleepCycles([...example].reverse())).toEqual(sleepCycles(example));
  });

  it('holds on a 25-hour night', () => {
    // 25 Oct 2026, Europe/Rome: 03:00 falls back to 02:00, so 22:00 to 08:00 is 11 hours of real time.
    const start = fromWall(2026, 10, 24, 22, 0, TZ);
    const end = fromWall(2026, 10, 25, 8, 0, TZ);
    expect(end - start).toBe(11 * 60 * MINUTE);
    const mid = start + 5 * 60 * MINUTE;
    const remEnd = mid + 30 * MINUTE;
    const cycles = sleepCycles([seg(start, mid, 'light'), seg(mid, remEnd, 'rem'), seg(remEnd, end, 'light')]);
    expect(cycles).toHaveLength(1);
    expect(cycles.reduce((n, c) => n + (c.end - c.start), 0)).toBe(end - start);
    const two = sleepCycles([seg(start, mid, 'rem'), seg(mid, remEnd, 'light'), seg(remEnd, end, 'rem')]);
    expect(two).toHaveLength(2);
    expect(two.reduce((n, c) => n + (c.end - c.start), 0)).toBe(end - start);
  });
});

describe('average cycle length', () => {
  const regular = [
    seg(at(0), at(1, 20), 'light'), seg(at(1, 20), at(1, 30), 'rem'),
    seg(at(1, 30), at(3, 0), 'light'), seg(at(3, 0), at(3, 10), 'rem'),
  ];

  it('averages a regular night of known cycle lengths', () => {
    expect(averageCycleMin(regular)).toBe(95);
  });

  it('does not count light sleep after the final REM', () => {
    expect(averageCycleMin([...regular, seg(at(3, 10), at(7), 'light')])).toBe(95);
  });

  it('does not count awake time inside a cycle', () => {
    const woken = [seg(at(0), at(0, 30), 'light'), seg(at(0, 30), at(0, 40), 'awake'), seg(at(0, 40), at(1, 30), 'light'), seg(at(1, 30), at(1, 40), 'rem')];
    expect(averageCycleMin(woken)).toBe(90);
  });

  it('ignores a REM block too short to end a cycle', () => {
    expect(averageCycleMin([seg(at(0), at(2), 'light'), seg(at(2), at(2, MIN_REM_FOR_CYCLE_MIN - 1), 'rem')])).toBeNull();
  });

  it('is null with no REM, and with no segments', () => {
    expect(averageCycleMin([seg(at(1), at(5), 'light')])).toBeNull();
    expect(averageCycleMin([])).toBeNull();
  });

  it('counts the same absolute minutes across a clock change', () => {
    const t = (h: number, m: number) => fromWall(2026, 10, 25, h, m, TZ);
    const start = fromWall(2026, 10, 24, 23, 30, TZ);
    const night = [seg(start, start + 90 * MINUTE, 'light'), seg(start + 90 * MINUTE, start + 100 * MINUTE, 'rem'), seg(start + 100 * MINUTE, t(4, 0), 'light')];
    expect(t(4, 0) - start).toBe(330 * MINUTE);
    expect(averageCycleMin(night)).toBe(100);
  });
});
