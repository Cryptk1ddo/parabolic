import { describe, expect, it } from 'vitest';
import { MINUTE, fromWall, type FocusSession, type Recommendation, type Task } from '@parabolic/shared';
import { ACTIVITY_LIMIT, buildActivity } from '../src/state/activity';

const TZ = 'Europe/Rome';
const NOW = fromWall(2026, 10, 20, 15, 0, TZ);
const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `Task ${id}`, projectId: 'p', importance: 50, urgency: 50, estimateMin: 30, baseEstimateMin: 30, demand: 'medium', kind: 'deep',
  dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: NOW - 3 * 24 * 60 * MINUTE, updatedAt: NOW, ...extra,
});
const session = (id: string, taskId: string, endedAt: number): FocusSession => ({
  id, taskId, startedAt: endedAt - 30 * MINUTE, endedAt, plannedMin: 30, activeMin: 28, interruptions: 0, outcome: 'done', focusRating: 4,
} as FocusSession);
const base = { now: NOW, tz: TZ, tasks: [] as Task[], sessions: [] as FocusSession[], recs: [] as Recommendation[], pending: [] as Recommendation[] };

describe('buildActivity', () => {
  it('is empty when nothing happened', () => {
    expect(buildActivity({ ...base, tasks: [task('a')] })).toEqual([]);
  });

  it('lists completed tasks and focus sessions from today, newest first', () => {
    const tasks = [task('a', { status: 'done', completedAt: NOW - 20 * MINUTE }), task('b')];
    const sessions = [session('s1', 'b', NOW - 5 * MINUTE)];
    const items = buildActivity({ ...base, tasks, sessions });
    expect(items.map(i => i.kind)).toEqual(['focus', 'done']);
    expect(items[0]!.detail).toBe('focused for 28 min');
  });

  it('ignores yesterday and the seed session', () => {
    const tasks = [task('a', { status: 'done', completedAt: NOW - 30 * 60 * MINUTE })];
    const sessions = [session('seed-session', 'a', NOW - MINUTE)];
    expect(buildActivity({ ...base, tasks, sessions })).toEqual([]);
  });

  it('shows pending suggestions as needing approval and caps the list', () => {
    const pending = [{ id: 'r1', taskId: 'a' } as Recommendation];
    const tasks = ['a', 'b', 'c', 'd'].map((id, i) => task(id, { status: 'done', completedAt: NOW - (i + 1) * MINUTE }));
    const items = buildActivity({ ...base, tasks, pending });
    expect(items).toHaveLength(ACTIVITY_LIMIT);
    expect(items[0]!.kind).toBe('suggest');
    expect(items[0]!.detail).toContain('approval');
  });

  it('lists tasks added by hand today', () => {
    const items = buildActivity({ ...base, tasks: [task('c123', { createdAt: NOW - 10 * MINUTE })] });
    expect(items).toEqual([expect.objectContaining({ kind: 'added', detail: 'added to your queue' })]);
  });

  it('puts the umbrella line first and still caps the list', () => {
    const tasks = ['a', 'b', 'c'].map((id, i) => task(id, { status: 'done', completedAt: NOW - (i + 1) * MINUTE }));
    const items = buildActivity({ ...base, tasks, rain: { title: 'Take an umbrella', detail: 'rain is forecast from 17:00 to 20:00' } });
    expect(items).toHaveLength(ACTIVITY_LIMIT);
    expect(items[0]).toMatchObject({ kind: 'rain', title: 'Take an umbrella' });
  });
});
