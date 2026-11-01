import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, MINUTE, fromWall, type FixedEvent, type Task } from '@parabolic/shared';
import { nextInstance } from '../src/state/repeat';
import { useStore } from '../src/state/store';

const TZ = 'Europe/Rome';
const settings = { ...DEFAULT_SETTINGS, timeZone: TZ, workdayStart: 8 * 60 };
const at = (d: number, h: number, m = 0) => fromWall(2026, 10, d, h, m, TZ);
const task = (extra: Partial<Task> = {}): Task => ({
  id: 'gym', title: 'Gym', projectId: 'p', importance: 50, urgency: 50, estimateMin: 60, baseEstimateMin: 60, demand: 'medium', kind: 'physical',
  dependsOn: [], status: 'done', steps: [{ id: 's', text: 'Pack', done: true }], skipCount: 2, createdAt: at(1, 9), updatedAt: at(20, 9),
  completedAt: at(20, 19), repeat: { every: 'week', weekday: 1 }, ...extra,
});
const ctx = (events: FixedEvent[] = [], tasks: Task[] = []) => ({ at: at(20, 19), settings, events, tasks });

describe('the next occurrence', () => {
  it('is a fresh task, hidden until its day, at the same times of day', () => {
    const next = nextInstance(task({ scheduledAt: at(19, 7), deadline: at(19, 9) }), ctx())!;
    expect(next).toMatchObject({
      id: `gym~${at(26, 0)}`, status: 'todo', skipCount: 0, steps: [{ id: 's', text: 'Pack', done: false }],
      scheduledAt: at(26, 7), deadline: at(26, 9), snoozedUntil: at(26, 8), repeat: { every: 'week', weekday: 1 },
    });
    expect(next).not.toHaveProperty('completedAt');
  });

  it('drops a planned time that would overlap a fixed event', () => {
    const meeting: FixedEvent = { id: 'm', title: 'Offsite', start: at(26, 6, 30), end: at(26, 9), source: 'device_calendar', kind: 'meeting' };
    expect(nextInstance(task({ scheduledAt: at(19, 7) }), ctx([meeting]))!.scheduledAt).toBeUndefined();
  });

  it('is made once per day, and never for a task that does not repeat', () => {
    const first = nextInstance(task(), ctx())!;
    expect(nextInstance(task(), ctx([], [first]))).toBeNull();
    expect(nextInstance(task({ repeat: undefined }), ctx())).toBeNull();
  });

  it('counts from the day it was planned for when done early', () => {
    // A daily task planned for Thursday, ticked off on Tuesday, comes back on Friday, not Wednesday.
    const next = nextInstance(task({ repeat: { every: 'day' }, scheduledAt: at(22, 7) }), ctx())!;
    expect(next.snoozedUntil).toBe(at(23, 8));
  });
});

describe('completing a repeating task', () => {
  beforeEach(() => useStore.getState().reset());

  it('adds the next one, and undo takes both back', () => {
    const before = useStore.getState().tasks;
    const t = before.find(x => x.status === 'todo')!;
    useStore.setState({ tasks: before.map(x => (x.id === t.id ? { ...x, repeat: { every: 'day' as const } } : x)) });
    const withRepeat = useStore.getState().tasks;
    useStore.getState().complete(t.id);
    const after = useStore.getState().tasks;
    expect(after).toHaveLength(withRepeat.length + 1);
    expect(after.at(-1)).toMatchObject({ status: 'todo', title: t.title, repeat: { every: 'day' } });
    expect(useStore.getState().toast?.message).toMatch(/comes back every day/);
    useStore.getState().toast?.undo?.();
    expect(useStore.getState().tasks).toBe(withRepeat);
  });

  it('adds the next one after a finished focus session', () => {
    const s = useStore.getState();
    const t = s.tasks.find(x => x.status === 'todo')!;
    useStore.setState({ tasks: s.tasks.map(x => (x.id === t.id ? { ...x, repeat: { every: 'weekday' as const } } : x)) });
    const n = useStore.getState().tasks.length;
    useStore.getState().finishSession({ id: 'f', taskId: t.id, startedAt: s.now - 30 * MINUTE, endedAt: s.now, plannedMin: 30, activeMin: 30, interruptions: 0, outcome: 'done' });
    expect(useStore.getState().tasks).toHaveLength(n + 1);
  });
});
