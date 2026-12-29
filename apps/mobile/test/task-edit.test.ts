import { beforeEach, describe, expect, it } from 'vitest';
import { MINUTE, fromWall, type FixedEvent, type Task } from '@parabolic/shared';
import { NEUTRAL_BIAS } from '@parabolic/scheduler';
import { applyEdit, dependencyOptions, editProblem, editableFrom, withoutTask, wouldCycle } from '../src/state/task-edit';
import { useStore } from '../src/state/store';

const TZ = 'Europe/Rome';
const NOW = fromWall(2026, 11, 2, 9, 0, TZ);
const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `Task ${id}`, projectId: 'p', importance: 50, urgency: 50, estimateMin: 30, baseEstimateMin: 30, demand: 'medium', kind: 'deep',
  dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: NOW - 60 * MINUTE, updatedAt: NOW - 60 * MINUTE, ...extra,
});
const ctx = (tasks: Task[], events: FixedEvent[] = []) => ({ bias: NEUTRAL_BIAS, events, tasks, now: NOW });

describe('waiting on other tasks', () => {
  const a = task('a', { dependsOn: ['b'] });
  const b = task('b', { dependsOn: ['c'] });
  const c = task('c');
  const tasks = [a, b, c, task('done', { status: 'done' })];

  it('never loops, at any depth', () => {
    expect(wouldCycle('c', 'a', tasks)).toBe(true);
    expect(wouldCycle('c', 'c', tasks)).toBe(true);
    expect(wouldCycle('a', 'c', tasks)).toBe(false);
  });

  it('offers only open tasks that keep the chain a line', () => {
    expect(dependencyOptions(c, tasks).map(t => t.id)).toEqual([]);
    expect(dependencyOptions(a, tasks).map(t => t.id)).toEqual(['b', 'c']);
  });
});

describe('editing a task', () => {
  it('rejects a short title, an estimate out of range and a loop', () => {
    const a = task('a'); const b = task('b', { dependsOn: ['a'] });
    const e = editableFrom(a);
    expect(editProblem(a, { ...e, title: ' x ' }, [a, b])).toMatch(/title/);
    expect(editProblem(a, { ...e, baseEstimateMin: 0 }, [a, b])).toMatch(/estimate/);
    expect(editProblem(a, { ...e, baseEstimateMin: 9 * 60 }, [a, b])).toMatch(/estimate/);
    expect(editProblem(a, { ...e, dependsOn: ['b'] }, [a, b])).toMatch(/loop/);
    expect(editProblem(a, e, [a, b])).toBeNull();
  });

  it('keeps the estimate derived from the base and the learned bias', () => {
    const a = task('a', { estimateMin: 40, baseEstimateMin: 30 });
    const bias = { ...NEUTRAL_BIAS, deep: 1.3 };
    expect(applyEdit(a, { ...editableFrom(a), baseEstimateMin: 60 }, { ...ctx([a]), bias }).task).toMatchObject({ baseEstimateMin: 60, estimateMin: 80 });
    // Untouched length: the learned estimate stays as it was.
    expect(applyEdit(a, { ...editableFrom(a), title: 'Renamed' }, { ...ctx([a]), bias }).task.estimateMin).toBe(40);
  });

  it('trims text, drops empty notes and records when it changed', () => {
    const a = task('a', { description: 'old' });
    const r = applyEdit(a, { ...editableFrom(a), title: '  Write it  ', description: '  ' }, ctx([a])).task;
    expect(r.title).toBe('Write it');
    expect(r).not.toHaveProperty('description');
    expect(r.updatedAt).toBe(NOW);
  });

  it('drops a planned time that would now overlap a fixed event, and keeps one that still fits', () => {
    const at = fromWall(2026, 11, 2, 10, 0, TZ);
    const meeting: FixedEvent = { id: 'm', title: 'Standup', start: at + 45 * MINUTE, end: at + 60 * MINUTE, source: 'device_calendar', kind: 'meeting' };
    const a = task('a', { scheduledAt: at });
    const longer = applyEdit(a, { ...editableFrom(a), baseEstimateMin: 60 }, ctx([a], [meeting]));
    expect(longer).toMatchObject({ unplanned: true, task: { scheduledAt: undefined } });
    const shorter = applyEdit(a, { ...editableFrom(a), baseEstimateMin: 40 }, ctx([a], [meeting]));
    expect(shorter).toMatchObject({ unplanned: false, task: { scheduledAt: at } });
  });
});

describe('how much a task matters', () => {
  it('keeps a number that is not one of the three words unless it is changed', () => {
    const a = task('a', { importance: 60 });
    expect(applyEdit(a, editableFrom(a), ctx([a])).task.importance).toBe(60);
    expect(applyEdit(a, { ...editableFrom(a), importance: 90 }, ctx([a])).task.importance).toBe(90);
  });

  it('refuses a number that is missing or outside 0 to 100', () => {
    const a = task('a');
    for (const importance of [NaN, -1, 101]) expect(editProblem(a, { ...editableFrom(a), importance }, [a])).toBe('Say how much it matters.');
  });
});

describe('deleting a task', () => {
  it('leaves no task waiting on it', () => {
    const left = withoutTask([task('a'), task('b', { dependsOn: ['a', 'c'] }), task('c')], 'a', NOW);
    expect(left.map(t => t.id)).toEqual(['b', 'c']);
    expect(left[0]!.dependsOn).toEqual(['c']);
  });
});

describe('task edits in the store', () => {
  beforeEach(() => useStore.getState().reset());

  it('save an edit, and undo restores the exact previous tasks', () => {
    const before = useStore.getState().tasks;
    const t = before.find(x => x.status === 'todo')!;
    useStore.getState().editTask(t.id, { ...editableFrom(t), title: 'Renamed in a test' });
    expect(useStore.getState().tasks.find(x => x.id === t.id)?.title).toBe('Renamed in a test');
    useStore.getState().toast?.undo?.();
    expect(useStore.getState().tasks).toBe(before);
  });

  it('refuse an edit with a problem and change nothing', () => {
    const before = useStore.getState().tasks;
    const t = before[0]!;
    expect(useStore.getState().editTask(t.id, { ...editableFrom(t), title: '' })).toMatch(/title/);
    expect(useStore.getState().tasks).toBe(before);
  });

  it('delete with undo', () => {
    const before = useStore.getState().tasks;
    const t = before[0]!;
    useStore.getState().deleteTask(t.id);
    expect(useStore.getState().tasks.some(x => x.id === t.id)).toBe(false);
    expect(useStore.getState().toast?.message).toMatch(/Deleted/);
    useStore.getState().toast?.undo?.();
    expect(useStore.getState().tasks).toBe(before);
  });
});
