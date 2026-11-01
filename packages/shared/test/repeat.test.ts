import { describe, expect, it } from 'vitest';
import { fromWall, nextOccurrence, repeatLabel } from '../src';

const ROME = 'Europe/Rome';
const day = (m: number, d: number) => fromWall(2026, m, d, 0, 0, ROME);

describe('repeating tasks', () => {
  it('come back the next day, weekday or chosen day of the week', () => {
    const tue = fromWall(2026, 10, 20, 17, 30, ROME);
    expect(nextOccurrence({ every: 'day' }, tue, ROME)).toBe(day(10, 21));
    expect(nextOccurrence({ every: 'week', weekday: 1 }, tue, ROME)).toBe(day(10, 26));
    expect(nextOccurrence({ every: 'week', weekday: 2 }, tue, ROME)).toBe(day(10, 27));
    const fri = fromWall(2026, 10, 23, 9, 0, ROME);
    expect(nextOccurrence({ every: 'weekday' }, fri, ROME)).toBe(day(10, 26));
  });

  it('land on the local midnight across the October clock change', () => {
    const sat = fromWall(2026, 10, 24, 23, 30, ROME);
    expect(nextOccurrence({ every: 'day' }, sat, ROME)).toBe(day(10, 25));
    const sun = fromWall(2026, 10, 25, 22, 0, ROME);
    expect(nextOccurrence({ every: 'day' }, sun, ROME)).toBe(day(10, 26));
    expect(day(10, 26) - day(10, 25)).toBe(25 * 3600_000);
  });

  it('are named in words', () => {
    expect(repeatLabel({ every: 'day' })).toBe('every day');
    expect(repeatLabel({ every: 'weekday' })).toBe('every weekday');
    expect(repeatLabel({ every: 'week', weekday: 1 })).toBe('every Monday');
  });
});
