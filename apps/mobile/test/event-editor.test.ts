import { describe, expect, it } from 'vitest';
import { MINUTE, fromWall, type EngineSettings, type FixedEvent, type Task } from '@parabolic/shared';
import { draftConflicts, draftOf, eventFromDraft, freeBefore, moveStart, newDraft, onDay, stripBlocks, withEnd } from '../src/state/event-editor';

const TZ = 'Europe/Rome';
const T = (h: number, m = 0, d = 20) => fromWall(2026, 10, d, h, m, TZ);
const settings = { timeZone: TZ, workdayStart: 8 * 60, workdayEnd: 18 * 60 } as EngineSettings;
const ev = (id: string, a: number, b: number, extra: Partial<FixedEvent> = {}): FixedEvent => ({ id, title: id, start: T(a), end: T(b), source: 'device_calendar', kind: 'meeting', ...extra });
const task = (id: string, h: number, min: number): Task => ({
  id, title: id, projectId: 'p', importance: 50, urgency: 50, estimateMin: min, baseEstimateMin: min, demand: 'medium', kind: 'deep',
  dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: 0, updatedAt: 0, scheduledAt: T(h),
});

describe('drafts', () => {
  it('starts where tapped, or at the next quarter hour, and lasts an hour', () => {
    expect(newDraft({ at: T(15), now: T(9) })).toMatchObject({ start: T(15), end: T(16), title: '' });
    expect(newDraft({ now: T(9, 4) }).start).toBe(T(9, 15));
  });

  it('keeps the length when the start moves and never lets the end reach the start', () => {
    const d = moveStart(newDraft({ at: T(15), now: T(9) }), T(17));
    expect(d).toMatchObject({ start: T(17), end: T(18) });
    expect(withEnd(d, T(16)).end).toBe(T(17) + 5 * MINUTE);
  });

  it('keeps the wall-clock time when the day changes', () => {
    expect(onDay(T(15, 30), T(8, 0, 22), TZ)).toBe(T(15, 30, 22));
  });

  it('saves an empty title as "New event" and the notes as detail, always as a fixed Parabolic event', () => {
    const e = eventFromDraft({ ...newDraft({ at: T(15), now: T(9) }), notes: ' bring slides ' }, 'x');
    expect(e).toMatchObject({ id: 'x', title: 'New event', detail: 'bring slides', source: 'parabolic', start: T(15), end: T(16) });
    expect(draftOf(e)).toMatchObject({ title: 'New event', notes: 'bring slides' });
  });
});

describe('conflicts', () => {
  const d = newDraft({ at: T(15), now: T(9) });

  it('allows overlapping other fixed events but names them, and ignores the event being edited', () => {
    const events = [ev('standup', 15, 16), ev('lunch', 12, 13), ev('self', 15, 16, { source: 'parabolic' })];
    expect(draftConflicts(d, events, [], 'self')).toEqual({ events: ['standup'], tasks: [] });
  });

  it('names tasks the person already placed in that window', () => {
    expect(draftConflicts(d, [], [task('report', 15, 30), task('later', 17, 30)])).toEqual({ events: [], tasks: ['report'] });
  });
});

describe('day strip', () => {
  it('lists the day\'s events, placed tasks and the draft in order, clipped to the day', () => {
    const d = newDraft({ at: T(15), now: T(9) });
    const blocks = stripBlocks({ day: T(15), tz: TZ, draft: d, events: [ev('standup', 9, 10), ev('tomorrow', 9, 10, { start: T(9, 0, 21), end: T(10, 0, 21) })], tasks: [task('report', 13, 90)] });
    expect(blocks.map(b => [b.kind, b.label])).toEqual([['event', 'standup'], ['task', 'report'], ['draft', 'New event']]);
  });

  it('counts the free time before the draft from the last item, the workday start or now', () => {
    const d = newDraft({ at: T(15), now: T(9) });
    const blocks = stripBlocks({ day: T(15), tz: TZ, draft: d, events: [ev('lunch', 12, 13, { end: T(13, 55) })], tasks: [] });
    expect(freeBefore({ draft: d, blocks, settings, now: T(9) })).toBe(65);
    expect(freeBefore({ draft: d, blocks: [], settings, now: T(14) })).toBe(60);
    expect(freeBefore({ draft: d, blocks: [], settings, now: T(6) })).toBe(7 * 60);
    expect(freeBefore({ draft: d, blocks: stripBlocks({ day: T(15), tz: TZ, draft: d, events: [ev('x', 14, 15)], tasks: [] }), settings, now: T(9) })).toBe(0);
  });
});
