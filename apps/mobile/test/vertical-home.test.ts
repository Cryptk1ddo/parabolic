import { describe, expect, it } from 'vitest';
import { MINUTE, fromWall, type FocusSession, type Recommendation, type Task } from '@parabolic/shared';
import { itemNote, todayAgenda, yesterdayReview } from '../src/state/vertical-home';
import type { DayItem } from '../src/state/timeline';

const TZ = 'Europe/Rome';
const T = (h: number, m = 0, d = 20) => fromWall(2026, 10, d, h, m, TZ);
const NOW = T(8, 45);
const item = (id: string, a: [number, number], b: [number, number], extra: Partial<DayItem> = {}): DayItem => ({
  id, title: id, start: T(a[0], a[1]), end: T(b[0], b[1]), tone: 'medium', icon: 'ring', fixed: false, past: false, ...extra,
});

describe('todayAgenda', () => {
  const items = [
    item('Reply', [8, 50], [9, 0], { tone: 'low' }),
    item('Standup', [9, 50], [10, 10], { fixed: true, tone: 'high' }),
    item('Report', [13, 0], [14, 30], { tone: 'high' }),
    item('Run', [18, 0], [18, 45], { tone: 'physical' }),
    item('Old', [7, 0], [8, 0], { past: true }),
    item('Focus session', [8, 0], [8, 30], { tone: 'done', past: true }),
  ];

  it('lists what is still to come in order, with free time between items when it is long enough', () => {
    const rows = todayAgenda({ now: NOW, items, rain: null });
    expect(rows.map(r => (r.kind === 'item' ? r.item.id : r.kind === 'gap' ? `gap ${r.minutes}` : r.kind))).toEqual(['now', 'Reply', 'gap 50', 'Standup', 'gap 170', 'Report', 'gap 210', 'Run']);
  });

  it('does not show short gaps, finished items or the past', () => {
    const rows = todayAgenda({ now: T(9, 55), items, rain: null });
    expect(rows.some(r => r.kind === 'item' && ['Old', 'Focus session', 'Reply'].includes(r.item.id))).toBe(false);
    expect(rows[1]).toMatchObject({ kind: 'item' });
  });

  it('puts the rain where it starts and still shows it when it comes after everything', () => {
    const rows = todayAgenda({ now: NOW, items, rain: { start: T(17, 30), end: T(20), raining: false } });
    const order = rows.map(r => (r.kind === 'item' ? r.item.id : r.kind));
    expect(order.indexOf('rain')).toBeLessThan(order.indexOf('Run'));
    expect(order.indexOf('rain')).toBeGreaterThan(order.indexOf('Report'));
    const late = todayAgenda({ now: NOW, items: [], rain: { start: T(17), end: T(19), raining: false } });
    expect(late.map(r => r.kind)).toEqual(['now', 'rain']);
  });

  it('says how long an item is and what kind of time it is', () => {
    expect(itemNote(items[1]!)).toBe('20 min · fixed');
    expect(itemNote(items[2]!)).toBe('1h 30m · deep work');
  });
});

describe('yesterdayReview', () => {
  const Y = (h: number) => T(h, 0, 19);
  const task = (id: string, extra: Partial<Task> = {}): Task => ({
    id, title: id, projectId: 'p', importance: 50, urgency: 50, estimateMin: 90, baseEstimateMin: 90, demand: 'medium', kind: 'deep',
    dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: 0, updatedAt: 0, ...extra,
  });
  const session = (id: string, taskId: string, active: number, outcome: FocusSession['outcome'] = 'done'): FocusSession =>
    ({ id, taskId, startedAt: Y(10), endedAt: Y(10) + active * MINUTE, plannedMin: active, activeMin: active, interruptions: 0, outcome } as FocusSession);

  it('lists what was done, what the person moved, and what is still open, with no score', () => {
    const tasks = [task('Review PR', { status: 'done', completedAt: Y(11) }), task('Report', { scheduledAt: Y(14) }), task('Today only', { status: 'done', completedAt: NOW - MINUTE })];
    const recs = [{ id: 'r', taskId: 'Review PR', decision: 'approved', decidedAt: Y(12), proposedStart: Y(13) + 30 * MINUTE } as Recommendation];
    const sessions = [session('s1', 'Report', 30, 'partial'), session('seed-session', 'Report', 999)];
    const r = yesterdayReview({ now: NOW, tz: TZ, tasks, sessions, recs, sleepMin: 432 });
    expect(r).toEqual({
      sleepMin: 432, focusMin: 30,
      done: [{ id: 'Review PR', title: 'Review PR' }],
      moved: [{ id: 'r', title: 'Review PR', to: '13:30' }],
      notFinished: [{ id: 'Report', title: 'Report', left: '1h left' }],
    });
  });

  it('says "not started" for a planned task with no session and ignores anything not from yesterday', () => {
    const r = yesterdayReview({ now: NOW, tz: TZ, tasks: [task('Planned', { scheduledAt: Y(9) }), task('Later', { scheduledAt: T(15) })], sessions: [], recs: [] });
    expect(r.notFinished).toEqual([{ id: 'Planned', title: 'Planned', left: 'not started' }]);
    expect(r.sleepMin).toBeNull();
  });
});
