import { describe, expect, it } from 'vitest';
import { fromWall, monthGrid, rowOf, toWall } from '../src';

const ROME = 'Europe/Rome';

describe('month grid', () => {
  it('lays out October 2026 Monday-first in five rows', () => {
    const g = monthGrid(fromWall(2026, 10, 21, 12, 0, ROME), ROME);
    expect(g.weeks).toHaveLength(5);
    expect(g.weeks[0]!.map(c => c.date)).toEqual([28, 29, 30, 1, 2, 3, 4]);
    expect(g.weeks[0]!.map(c => c.inMonth)).toEqual([false, false, false, true, true, true, true]);
    expect(g.weeks[4]!.map(c => c.date)).toEqual([26, 27, 28, 29, 30, 31, 1]);
  });

  it('uses six rows when the month needs them (August 2026)', () => {
    expect(monthGrid(fromWall(2026, 8, 10, 12, 0, ROME), ROME).weeks).toHaveLength(6);
  });

  it('keeps every cell at local midnight across the October DST change', () => {
    const g = monthGrid(fromWall(2026, 10, 25, 12, 0, ROME), ROME);
    for (const c of g.weeks.flat()) expect(toWall(c.day, ROME)).toMatchObject({ hour: 0, minute: 0, day: c.date });
  });

  it('finds the row of a day', () => {
    const t = fromWall(2026, 10, 21, 9, 0, ROME);
    expect(rowOf(monthGrid(t, ROME), t, ROME)).toBe(3);
  });
});
