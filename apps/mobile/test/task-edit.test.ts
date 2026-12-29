import { beforeEach, describe, expect, it } from 'vitest';
import { MINUTE, fromWall, type FixedEvent, type Milestone, type Task } from '@parabolic/shared';
import { NEUTRAL_BIAS } from '@parabolic/scheduler';
import { applyEdit, contributionLine, dependencyOptions, editProblem, editableFrom, withoutTask, wouldCycle } from '../src/state/task-edit';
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

describe('counting toward a goal', () => {
  const goal = (id: string, extra: Partial<Milestone> = {}): Milestone => ({
    id, projectId: 'p', title: `Goal ${id}`, doneWhen: 'Done', importance: 65, status: 'open', createdAt: NOW, ...extra,
  });
  const milestones = [goal('g1'), goal('g2'), goal('other', { projectId: 'q' }), goal('gone', { status: 'dropped' })];
  const edit = (t: Task, patch: Partial<ReturnType<typeof editableFrom>>) => applyEdit(t, { ...editableFrom(t), ...patch }, { ...ctx([t]), milestones }).task;

  it('sets the goal, says so as the reason, and removes the key when it is taken off', () => {
    const attached = edit(task('a'), { milestoneId: 'g1' });
    expect(attached).toMatchObject({ milestoneId: 'g1', contribution: 'Counts toward Goal g1.' });
    expect(edit(attached, { milestoneId: 'g2' }).contribution).toBe('Counts toward Goal g2.');
    const off = edit(attached, { milestoneId: null });
    expect(off).not.toHaveProperty('milestoneId');
    expect(off.contribution).toBe('Not linked to a goal.');
  });

  it('keeps the goal and a planner’s reason while the goal is unchanged, even a dropped one', () => {
    for (const milestoneId of ['g1', 'gone']) {
      const planned = task('a', { milestoneId, proposalId: 'plan-r1', contribution: 'The reason the plan gave.' });
      expect(edit(planned, { title: 'Renamed' })).toMatchObject({ milestoneId, proposalId: 'plan-r1', contribution: 'The reason the plan gave.' });
    }
    const loose = task('b', { contribution: 'Captured by you.' });
    expect(edit(loose, {}).contribution).toBe('Captured by you.');
    expect(edit(loose, {})).not.toHaveProperty('milestoneId');
  });

  it('never leaves a task on a goal of another objective', () => {
    const attached = task('a', { milestoneId: 'g1' });
    expect(edit(attached, { projectId: 'q' })).not.toHaveProperty('milestoneId');
    expect(edit(attached, { projectId: 'q', milestoneId: 'other' }).milestoneId).toBe('other');
  });

  it('refuses a goal on a repeating task', () => {
    const a = task('a');
    expect(editProblem(a, { ...editableFrom(a), repeat: { every: 'day' }, milestoneId: 'g1' }, [a]))
      .toBe('A repeating task can’t count toward a goal, because it never finishes.');
    const both = task('b', { repeat: { every: 'day' }, milestoneId: 'g1' }); // saved before the rule existed
    expect(editProblem(both, { ...editableFrom(both), title: 'Renamed' }, [both])).toBeNull();
  });

  it('is undone exactly', () => {
    useStore.getState().reset();
    const t = useStore.getState().tasks.find(x => x.status === 'todo')!; // the demo world has open tasks
    const id = useStore.getState().addMilestone({ title: 'Ship it', doneWhen: 'Shipped', projectId: t.projectId, importance: 65 });
    const before = useStore.getState().tasks;
    useStore.getState().editTask(t.id, { ...editableFrom(t), milestoneId: id });
    expect(useStore.getState().tasks.find(x => x.id === t.id)).toMatchObject({ milestoneId: id, contribution: 'Counts toward Ship it.' });
    useStore.getState().toast?.undo?.();
    expect(useStore.getState().tasks).toBe(before);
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

describe('the goal line under a task', () => {
  const goal = (over: Partial<Milestone> = {}): Milestone => ({
    id: 'g1', projectId: 'p', title: 'Ship the beta', doneWhen: 'Testers have it', importance: 65, status: 'open', createdAt: NOW - 60 * MINUTE, ...over,
  });

  it('follows a renamed goal on a hand-made task, without rewriting the stored text', () => {
    const t = task('a', { milestoneId: 'g1', contribution: 'Counts toward Old name.' });
    expect(contributionLine(t, [goal({ title: 'New name' })])).toBe('Counts toward New name.');
    expect(t.contribution).toBe('Counts toward Old name.');
  });

  it('shows the goal line for a hand-made task with no stored line', () => {
    expect(contributionLine(task('a', { milestoneId: 'g1' }), [goal()])).toBe('Counts toward Ship the beta.');
  });

  it('keeps a plan task’s own reason, even when its goal is renamed', () => {
    const t = task('a', { milestoneId: 'g1', proposalId: 'plan-r1', contribution: 'Gets the draft to testers first.' });
    expect(contributionLine(t, [goal({ title: 'New name' })])).toBe('Gets the draft to testers first.');
  });

  it('keeps text that is not the goal line', () => {
    expect(contributionLine(task('a', { milestoneId: 'g1', contribution: 'Captured by you.' }), [goal()])).toBe('Captured by you.');
  });

  it('shows the stored text when the goal is gone or the task has none', () => {
    expect(contributionLine(task('a', { milestoneId: 'gone', contribution: 'Counts toward Old name.' }), [goal()])).toBe('Counts toward Old name.');
    expect(contributionLine(task('a', { contribution: 'Not linked to a goal.' }), [goal()])).toBe('Not linked to a goal.');
    expect(contributionLine(task('a'), [goal()])).toBeUndefined();
  });
});
