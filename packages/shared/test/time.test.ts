import { describe, expect, it } from 'vitest';
import {
  HOUR, MINUTE, addDays, atMinuteOfDay, dateKey, dayDiff, formatDeadline, fromWall, minuteOfDay, offsetMinutes, startOfDay, toWall,
} from '../src';

const ROME = 'Europe/Rome';

describe('time zones', () => {
  it('converts wall time to an instant and back', () => {
    const t = fromWall(2026, 10, 20, 10, 40, ROME);
    expect(new Date(t).toISOString()).toBe('2026-10-20T08:40:00.000Z');
    expect(toWall(t, ROME)).toMatchObject({ year: 2026, month: 10, day: 20, hour: 10, minute: 40, weekday: 2 });
  });

  it('gives the same wall time when asked again, in each zone, across the fall-back hour', () => {
    // 25 Oct 2026, 00:00 to 02:00 UTC: Rome shows 02:xx twice. Cached answers must match fresh ones, per zone.
    const start = Date.UTC(2026, 9, 25, 0, 0);
    const fresh = (t: number, tz: string) => {
      const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', day: '2-digit' }).formatToParts(new Date(t));
      const n = (k: string) => Number(p.find(x => x.type === k)?.value);
      return { day: n('day'), hour: n('hour') % 24, minute: n('minute') };
    };
    for (let t = start; t < start + 2 * HOUR; t += 15 * MINUTE) {
      for (const tz of [ROME, 'America/New_York']) {
        const first = toWall(t, tz);
        expect(toWall(t, tz)).toBe(first);
        expect(first).toMatchObject(fresh(t, tz));
        expect(Object.isFrozen(first)).toBe(true);
      }
    }
    expect(toWall(start + 30 * MINUTE, ROME).hour).toBe(2);
    expect(toWall(start + 90 * MINUTE, ROME).hour).toBe(2);
  });

  it('knows the offset in summer and winter', () => {
    expect(offsetMinutes(Date.UTC(2026, 6, 1), ROME)).toBe(120);
    expect(offsetMinutes(Date.UTC(2026, 11, 1), ROME)).toBe(60);
  });

  it('handles the fall-back day (25 Oct 2026 in Rome is 25 hours long)', () => {
    const noon = fromWall(2026, 10, 25, 12, 0, ROME);
    const d0 = startOfDay(noon, ROME);
    const d1 = addDays(noon, 1, ROME);
    expect(new Date(d0).toISOString()).toBe('2026-10-24T22:00:00.000Z');
    expect(new Date(d1).toISOString()).toBe('2026-10-25T23:00:00.000Z');
    expect((d1 - d0) / HOUR).toBe(25);
    // Wall-clock positions stay wall-clock positions.
    expect(minuteOfDay(atMinuteOfDay(noon, 9 * 60, ROME), ROME)).toBe(9 * 60);
    // The repeated 02:30 resolves to its first occurrence (still CEST).
    expect(new Date(fromWall(2026, 10, 25, 2, 30, ROME)).toISOString()).toBe('2026-10-25T00:30:00.000Z');
  });

  it('handles the spring-forward day (29 Mar 2026 is 23 hours long)', () => {
    const noon = fromWall(2026, 3, 29, 12, 0, ROME);
    expect((addDays(noon, 1, ROME) - startOfDay(noon, ROME)) / HOUR).toBe(23);
    // 02:30 does not exist; it resolves past the gap to 03:30 CEST.
    const gap = fromWall(2026, 3, 29, 2, 30, ROME);
    expect(toWall(gap, ROME)).toMatchObject({ hour: 3, minute: 30 });
  });

  it('counts calendar days in the zone, not 24-hour blocks', () => {
    const lateSat = fromWall(2026, 10, 24, 23, 30, ROME);
    const earlyMon = fromWall(2026, 10, 26, 0, 30, ROME);
    expect(dayDiff(lateSat, earlyMon, ROME)).toBe(2);
    expect(dayDiff(earlyMon, lateSat, ROME)).toBe(-2);
  });

  it('gives the same answers whatever zone the machine is in', () => {
    // Same instant, different user zones: different local days.
    const t = Date.UTC(2026, 9, 20, 23, 30);
    expect(toWall(t, 'Asia/Tokyo').day).toBe(21);
    expect(toWall(t, 'America/Los_Angeles').day).toBe(20);
    expect(minuteOfDay(t, 'Asia/Kolkata')).toBe(5 * 60);
  });

  it('formats deadlines relative to the local day', () => {
    const now = fromWall(2026, 10, 20, 10, 0, ROME);
    expect(formatDeadline(fromWall(2026, 10, 20, 14, 30, ROME), now, ROME)).toBe('Today 14:30');
    expect(formatDeadline(fromWall(2026, 10, 21, 9, 0, ROME), now, ROME)).toBe('Tomorrow');
    expect(formatDeadline(fromWall(2026, 10, 23, 18, 0, ROME), now, ROME)).toBe('Fri');
    expect(formatDeadline(now - MINUTE, now, ROME)).toBe('Overdue');
  });

  it('names the local date, including on the days the clocks change', () => {
    expect(dateKey(fromWall(2026, 10, 25, 0, 30, ROME), ROME)).toBe('2026-10-25');
    expect(dateKey(fromWall(2026, 10, 25, 23, 30, ROME), ROME)).toBe('2026-10-25');
    expect(dateKey(fromWall(2026, 3, 29, 1, 30, ROME), ROME)).toBe('2026-03-29');
    expect(dateKey(fromWall(2026, 3, 29, 23, 59, ROME), ROME)).toBe('2026-03-29');
    expect(dateKey(Date.UTC(2026, 9, 20, 23, 30), 'Asia/Tokyo')).toBe('2026-10-21');
    expect(dateKey(Date.UTC(2026, 9, 20, 23, 30), 'America/Los_Angeles')).toBe('2026-10-20');
  });
});
