import { describe, expect, it } from 'vitest';
import { MINUTE, addDays, fromWall, startOfDay } from '@parabolic/shared';
import { adjustDraft, draftEnd, draftStart, draftWhen, needsDiscardConfirm, placeDraft, type QuickDraft } from '../src/state/quick-create';

const TZ = 'Europe/Berlin';
const day = fromWall(2026, 11, 4, 0, 0, TZ); // Wednesday
const now = fromWall(2026, 11, 3, 23, 28, TZ);
const DAY = 24 * 60;
const at = (h: number, m = 0) => h * 60 + m;

describe('placing a draft', () => {
  it('lands on the half hour above the tap and lasts an hour', () => {
    const d = placeDraft(null, day, at(12, 47), DAY);
    expect([d.startMin, d.endMin]).toEqual([at(12, 30), at(13, 30)]);
    expect(d.touched).toBe(false);
  });

  it('moves an open draft to the new tap and keeps its length and title', () => {
    const first: QuickDraft = { day, startMin: at(12, 30), endMin: at(14), title: 'Gym', touched: true };
    const d = placeDraft(first, day, at(9, 10), DAY);
    expect([d.startMin, d.endMin, d.title, d.touched]).toEqual([at(9), at(10, 30), 'Gym', true]);
  });

  it('stays inside the day when tapped near midnight', () => {
    const d = placeDraft(null, day, at(23, 50), DAY);
    expect([d.startMin, d.endMin]).toEqual([at(23), DAY]);
  });
});

describe('dragging a draft', () => {
  const d = placeDraft(null, day, at(12, 30), DAY);

  it('moves the whole draft in quarter hours', () => {
    expect(adjustDraft(d, 'move', 22, DAY)).toMatchObject({ startMin: at(12, 45), endMin: at(13, 45), touched: true });
    expect(adjustDraft(d, 'move', -170, DAY)).toMatchObject({ startMin: at(9, 45), endMin: at(10, 45) });
  });

  it('moves one end with a handle and never shrinks below a quarter hour', () => {
    expect(adjustDraft(d, 'end', 45, DAY)).toMatchObject({ startMin: at(12, 30), endMin: at(14, 15) });
    expect(adjustDraft(d, 'start', -105, DAY)).toMatchObject({ startMin: at(10, 45), endMin: at(13, 30) });
    expect(adjustDraft(d, 'end', -300, DAY)).toMatchObject({ endMin: at(12, 45) });
    expect(adjustDraft(d, 'start', 300, DAY)).toMatchObject({ startMin: at(13, 15) });
  });

  it('keeps the draft inside the day', () => {
    expect(adjustDraft(d, 'move', -2000, DAY)).toMatchObject({ startMin: 0, endMin: 60 });
    expect(adjustDraft(d, 'end', 2000, DAY)).toMatchObject({ endMin: DAY });
  });

  it('returns the same draft when a small wobble does not reach the next quarter hour', () => {
    expect(adjustDraft(d, 'move', 6, DAY)).toBe(d);
  });
});

describe('the sheet line', () => {
  it('names the day like a person would and gives wall-clock times', () => {
    const d = placeDraft(null, day, at(12, 30), DAY);
    expect(draftWhen(d, now, TZ)).toBe('Tomorrow · 12:30–13:30');
    expect(draftWhen({ ...d, day: addDays(day, -1, TZ) }, now, TZ)).toBe('Today · 12:30–13:30');
    expect(draftWhen({ ...d, day: addDays(day, 5, TZ) }, now, TZ)).toBe('Monday, 9 Nov · 12:30–13:30');
  });

  it('reads the wall clock on the day the clocks go back, where the grid has 25 hours', () => {
    const fallBack = startOfDay(fromWall(2026, 10, 25, 12, 0, TZ), TZ);
    const dayMin = (addDays(fallBack, 1, TZ) - fallBack) / MINUTE;
    expect(dayMin).toBe(25 * 60);
    // Four hours down the grid is 03:00 on the wall: 02:00–03:00 happened twice.
    const d = placeDraft(null, fallBack, 4 * 60, dayMin);
    expect(draftStart(d)).toBe(fromWall(2026, 10, 25, 3, 0, TZ));
    expect(draftWhen(d, fallBack, TZ)).toBe('Today · 03:00–04:00');
    expect(adjustDraft(d, 'move', 2000, dayMin).endMin).toBe(dayMin);
    expect(draftEnd(adjustDraft(d, 'move', 2000, dayMin))).toBe(addDays(fallBack, 1, TZ));
  });
});

describe('closing', () => {
  const d = placeDraft(null, day, at(12, 30), DAY);
  it('asks first only when a title was typed or the time was dragged', () => {
    expect(needsDiscardConfirm(d)).toBe(false);
    expect(needsDiscardConfirm({ ...d, title: '  ' })).toBe(false);
    expect(needsDiscardConfirm({ ...d, title: 'Lunch' })).toBe(true);
    expect(needsDiscardConfirm(adjustDraft(d, 'end', 30, DAY))).toBe(true);
  });
});
