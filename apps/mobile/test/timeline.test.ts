import { describe, expect, it } from 'vitest';
import { MINUTE, fromWall, startOfDay, toWall } from '@parabolic/shared';
import type { PlanBlock } from '@parabolic/scheduler';
import { buildDayItems, dayLoad, openMinutes, shiftSelected, viewDays, viewTitle, type DayItem } from '../src/state/timeline';

const ROME = 'Europe/Rome';
const at = (m: number, d: number, h = 12) => fromWall(2026, m, d, h, 0, ROME);
const wall = (t: number) => toWall(t, ROME);

describe('view days', () => {
  it('shows one day, three days or a Monday-first week', () => {
    const tue = at(10, 20); // Tuesday
    expect(viewDays('day', tue, ROME).map(d => wall(d).day)).toEqual([20]);
    expect(viewDays('three', tue, ROME).map(d => wall(d).day)).toEqual([20, 21, 22]);
    const week = viewDays('week', tue, ROME);
    expect(week.map(d => wall(d).day)).toEqual([19, 20, 21, 22, 23, 24, 25]);
    expect(wall(week[0]!).weekday).toBe(1);
  });

  it('returns local midnights, including across the 25-hour fall-back day', () => {
    const week = viewDays('week', at(10, 22), ROME); // week of 19-25 Oct 2026 contains the DST change on the 25th
    for (const d of week) expect(d).toBe(startOfDay(d, ROME));
    expect(week.map(d => wall(d).day)).toEqual([19, 20, 21, 22, 23, 24, 25]);
  });
});

describe('arrows', () => {
  it('step by the size of the view', () => {
    const tue = at(10, 20);
    expect(wall(shiftSelected('day', tue, 1, ROME)).day).toBe(21);
    expect(wall(shiftSelected('three', tue, 1, ROME)).day).toBe(23);
    expect(wall(shiftSelected('week', tue, -1, ROME)).day).toBe(13);
  });

  it('move a month and clamp to the end of a short month', () => {
    expect(wall(shiftSelected('month', at(10, 20), 1, ROME))).toMatchObject({ month: 11, day: 20 });
    expect(wall(shiftSelected('month', at(1, 31), 1, ROME))).toMatchObject({ month: 2, day: 28 });
  });

  it('cross the DST change by wall-clock days', () => {
    const next = shiftSelected('three', at(10, 24), 1, ROME);
    expect(wall(next)).toMatchObject({ month: 10, day: 27, hour: 0 });
  });
});

describe('titles', () => {
  it('describe the range', () => {
    const tue = at(10, 20);
    expect(viewTitle('day', tue, ROME)).toEqual({ big: '20', small: 'October' });
    expect(viewTitle('three', tue, ROME)).toEqual({ big: '20–22', small: 'October' });
    expect(viewTitle('week', tue, ROME)).toEqual({ big: '19–25', small: 'October' });
    expect(viewTitle('month', tue, ROME)).toEqual({ big: 'Oct', small: '2026' });
  });

  it('name both months when a range crosses a month end', () => {
    expect(viewTitle('three', at(10, 30), ROME)).toEqual({ big: '30–1', small: 'Oct–Nov' });
  });
});

describe('day items and load', () => {
  const d0 = at(10, 20, 0);
  const d1 = at(10, 21, 0);
  const block = (id: string, type: PlanBlock['type'], from: number, min: number, extra: Partial<PlanBlock> = {}): PlanBlock =>
    ({ id, type, start: d0 + from * MINUTE, end: d0 + (from + min) * MINUTE, title: id, ...extra });

  it('skips open and break blocks and sorts by start', () => {
    const plan = [block('b', 'task', 600, 30, { taskId: 'x' }), block('o', 'open', 540, 30), block('br', 'break', 570, 10), block('a', 'event', 480, 30, { eventId: 'e1' })];
    const items = buildDayItems({ plan, tasks: [], events: [], sessions: [], now: d0, d0, d1 });
    expect(items.map(i => i.id)).toEqual(['a', 'b']);
    expect(items[0]!.fixed).toBe(true);
    expect(items[1]!.fixed).toBe(false);
  });

  it('counts open minutes', () => {
    expect(openMinutes([block('o1', 'open', 540, 30), block('o2', 'open', 700, 35), block('t', 'task', 600, 30)])).toBe(65);
    expect(openMinutes(null)).toBe(0);
  });

  it('computes load from flexible work only, against the budget', () => {
    const mk = (fixed: boolean, min: number): DayItem => ({ id: String(Math.random()), start: d0, end: d0 + min * MINUTE, title: 't', tone: 'medium', icon: 'bolt', fixed, past: false });
    expect(dayLoad([mk(true, 60), mk(false, 120), mk(false, 60)], 240)).toEqual({ taskMin: 180, ratio: 0.75 });
    expect(dayLoad([mk(false, 300)], 240).ratio).toBeGreaterThan(1);
    expect(dayLoad([], 0)).toEqual({ taskMin: 0, ratio: 0 });
  });
});
