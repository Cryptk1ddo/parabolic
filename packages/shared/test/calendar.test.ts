import { describe, expect, it } from 'vitest';
import { addMonths, fromWall, monthGrid, rowOf, startOfDay, toWall } from '../src';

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

describe('addMonths', () => {
  it('moves to the same day of the month and returns local midnight', () => {
    const t = addMonths(fromWall(2026, 10, 20, 15, 30, ROME), 1, ROME);
    expect(toWall(t, ROME)).toMatchObject({ year: 2026, month: 11, day: 20, hour: 0, minute: 0 });
  });

  it('clamps to the last day of a shorter month', () => {
    expect(toWall(addMonths(fromWall(2026, 1, 31, 9, 0, ROME), 1, ROME), ROME)).toMatchObject({ month: 2, day: 28 });
    expect(toWall(addMonths(fromWall(2028, 1, 31, 9, 0, ROME), 1, ROME), ROME)).toMatchObject({ month: 2, day: 29 });
  });

  it('crosses year boundaries in both directions', () => {
    expect(toWall(addMonths(fromWall(2026, 12, 15, 12, 0, ROME), 1, ROME), ROME)).toMatchObject({ year: 2027, month: 1, day: 15 });
    expect(toWall(addMonths(fromWall(2026, 1, 15, 12, 0, ROME), -1, ROME), ROME)).toMatchObject({ year: 2025, month: 12, day: 15 });
    expect(toWall(addMonths(fromWall(2026, 1, 15, 12, 0, ROME), -13, ROME), ROME)).toMatchObject({ year: 2024, month: 12, day: 15 });
  });

  it('lands on midnight across a DST change', () => {
    // 25 Oct 2026 is the fall-back day in Rome; the result is still that day's local midnight.
    const t = addMonths(fromWall(2026, 9, 25, 12, 0, ROME), 1, ROME);
    expect(t).toBe(startOfDay(fromWall(2026, 10, 25, 12, 0, ROME), ROME));
  });
});
