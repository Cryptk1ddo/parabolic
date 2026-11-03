import { describe, expect, it } from 'vitest';
import { MINUTE, fromWall, startOfDay, toWall } from '@parabolic/shared';
import type { PlanBlock } from '@parabolic/scheduler';
import { allDayOn, buildDayItems, dayLoad, freeSpot, layoutLanes, openMinutes, quarterMonths, shiftSelected, viewDays, viewTitle, type DayItem } from '../src/state/timeline';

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

  it('move a quarter and keep the day of the month', () => {
    expect(wall(shiftSelected('quarter', at(10, 20), 1, ROME))).toMatchObject({ year: 2027, month: 1, day: 20, hour: 0 });
    expect(wall(shiftSelected('quarter', at(5, 31), -1, ROME))).toMatchObject({ month: 2, day: 28 });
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
    expect(viewTitle('quarter', tue, ROME)).toEqual({ big: 'Q4', small: '2026' });
    expect(viewTitle('quarter', at(1, 1), ROME)).toEqual({ big: 'Q1', small: '2026' });
  });

  it('give a quarter as the local first days of its three months, across DST', () => {
    const q = quarterMonths(at(3, 30), ROME); // the spring-forward change is on 29 March
    expect(q.map(d => [wall(d).month, wall(d).day, wall(d).hour])).toEqual([[1, 1, 0], [2, 1, 0], [3, 1, 0]]);
    expect(quarterMonths(at(12, 31), ROME).map(d => wall(d).month)).toEqual([10, 11, 12]);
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

describe('lanes', () => {
  const item = (id: string, sh: number, sm: number, eh: number, em: number): DayItem => ({
    id, start: at(10, 28, sh) + sm * MINUTE, end: at(10, 28, eh) + em * MINUTE, title: id, tone: 'medium', icon: 'ring', fixed: false, past: false,
  });

  it('gives a lone item the full width', () => {
    expect(layoutLanes([item('a', 9, 0, 10, 0)]).get('a')).toEqual({ lane: 0, lanes: 1 });
  });

  it('puts overlapping items side by side and splits the width by the busiest moment', () => {
    const m = layoutLanes([item('a', 15, 50, 16, 20), item('b', 16, 0, 17, 0), item('c', 15, 0, 15, 50)]);
    expect(m.get('c')).toEqual({ lane: 0, lanes: 1 }); // ends as a starts: no overlap
    expect(m.get('a')).toEqual({ lane: 0, lanes: 2 });
    expect(m.get('b')).toEqual({ lane: 1, lanes: 2 });
  });

  it('resets between clusters, so a busy hour does not narrow the next one', () => {
    const m = layoutLanes([item('a', 9, 0, 10, 0), item('b', 9, 30, 10, 30), item('c', 11, 0, 12, 0)]);
    expect(m.get('a')!.lanes).toBe(2);
    expect(m.get('c')).toEqual({ lane: 0, lanes: 1 });
  });

  it('never gives two items in the same cluster the same lane while they overlap', () => {
    const items = [item('a', 9, 0, 12, 0), item('b', 9, 30, 10, 0), item('c', 10, 0, 11, 0), item('d', 10, 30, 11, 30)];
    const m = layoutLanes(items);
    for (const x of items) for (const y of items) {
      if (x.id < y.id && x.start < y.end && y.start < x.end) expect(m.get(x.id)!.lane).not.toBe(m.get(y.id)!.lane);
    }
  });

  it('counts a very short item as taking a minimum height', () => {
    const tiny = item('t', 9, 0, 9, 5);
    const next = item('n', 9, 10, 10, 0);
    expect(layoutLanes([tiny, next]).get('n')!.lanes).toBe(1);
    expect(layoutLanes([tiny, next], 20).get('n')).toEqual({ lane: 1, lanes: 2 });
  });
});

describe('freeSpot', () => {
  const T = (h: number, m = 0) => fromWall(2026, 10, 20, h, m, ROME);
  const item = (a: number, b: number) => ({ start: T(a), end: T(b) });

  it('starts at the beginning of the band when nothing is there', () => {
    expect(freeSpot([], T(17), T(20), 30)).toBe(T(17));
  });

  it('moves past blocks to the first gap that fits', () => {
    expect(freeSpot([item(17, 18), item(18, 19)], T(17), T(20), 30)).toBe(T(19));
    expect(freeSpot([item(17, 18)], T(17), T(20), 30)).toBe(T(18));
  });

  it('returns null when every gap is too small or the band is covered', () => {
    expect(freeSpot([item(17, 20)], T(17), T(20), 30)).toBeNull();
    expect(freeSpot([item(17, 19)], T(17), T(19, 20), 30)).toBeNull();
  });
});

describe('all-day events on the Day view', () => {
  it('sit above the grid instead of filling it', () => {
    const tz = ROME;
    const d0 = fromWall(2026, 11, 2, 0, 0, tz);
    const d1 = fromWall(2026, 11, 3, 0, 0, tz);
    const ooo = { id: 'ooo', title: 'Out of office', start: d0, end: fromWall(2026, 11, 4, 0, 0, tz), source: 'device_calendar' as const, kind: 'other' as const, allDay: true };
    const standup = { id: 's', title: 'Standup', start: d0 + 9 * 3600_000, end: d0 + 9.25 * 3600_000, source: 'device_calendar' as const, kind: 'meeting' as const };
    expect(allDayOn([ooo, standup], d0, d1).map(e => e.id)).toEqual(['ooo']);
    expect(allDayOn([ooo], d1, fromWall(2026, 11, 4, 0, 0, tz))).toHaveLength(1);
    const items = buildDayItems({ plan: null, tasks: [], events: [ooo, standup], sessions: [], now: d0, d0, d1 });
    expect(items.map(i => i.title)).toEqual(['Standup']);
  });
});
