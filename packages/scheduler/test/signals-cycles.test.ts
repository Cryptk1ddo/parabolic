import { describe, expect, it } from 'vitest';
import { MINUTE, fromWall, type SleepSegment, type SleepStage } from '@parabolic/shared';
import { MIN_REM_FOR_CYCLE_MIN, sleepCycles } from '../src/signals';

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
