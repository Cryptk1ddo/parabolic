import { beforeEach, describe, expect, it } from 'vitest';
import { HOUR, MINUTE, startOfDay, type Task } from '@parabolic/shared';
import { planDays, slackMin } from '@parabolic/scheduler';
import { buildActivity } from '../src/state/activity';
import { conflictRow, conflictWords } from '../src/state/deadline-conflict';
import { currentEngineInput, deadlineConflictFor } from '../src/state/engine';
import { META_KEYS } from '../src/state/persistence';
import { useStore } from '../src/state/store';
import { editableFrom } from '../src/state/task-edit';

/**
 * PAR-153's deadline rule through the store: the app asks, shows the conflict, and changes the plan only on the
 * person's answer. A task is never dropped or held back silently.
 */
const st = () => useStore.getState();
const conflict = () => deadlineConflictFor(currentEngineInput(), st().lateAccepted);

/** A day with nothing on it but two tasks due in three hours, and room for only one of them. */
function setUp() {
  st().reset();
  const s = st();
  const tz = s.settings.timeZone;
  const now = startOfDay(s.now, tz) + 9 * HOUR;
  const due = now + 3 * HOUR;
  const t = (id: string, importance: number, over: Partial<Task> = {}): Task => ({
    id, title: id === 'report' ? 'Send the report' : id === 'slides' ? 'Finish the slides' : 'Outline the slides', projectId: s.projects[0]?.id ?? 'p', importance, urgency: 50,
    estimateMin: 150, baseEstimateMin: 150, demand: 'medium', kind: 'deep', dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: now - HOUR, updatedAt: now - HOUR, deadline: due, ...over,
  });
  // "Finish the slides" matters most but waits on a short outline, so the planner starts with the report.
  useStore.setState({
    clockMode: 'demo', now, day0: startOfDay(now, tz), events: [], samples: [], reports: [], sessions: [], recommendations: [], toast: null,
    tasks: [t('report', 30, { urgency: 100 }), t('slides', 90, { urgency: 0, dependsOn: ['outline'] }), t('outline', 10, { urgency: 0, estimateMin: 15, baseEstimateMin: 15, deadline: undefined })],
    lateAccepted: [], dismissedConflicts: [],
  });
  return { now, due, tz };
}

describe('a deadline conflict in the app', () => {
  beforeEach(() => { setUp(); });

  it('is found, with the more important task kept and the less important one suggested to wait', () => {
    const c = conflict();
    expect(c).not.toBeNull();
    expect(c?.slip.map(x => x.taskId)).not.toContain('slides');
    expect(c?.slip.map(x => x.taskId)).toContain('report');
  });

  it('changes nothing by being found or shown', () => {
    const tasks = st().tasks;
    const c = conflict()!;
    conflictRow(c, tasks);
    conflictWords(c, tasks, st().now, st().settings.timeZone);
    expect(st().tasks).toBe(tasks);
    expect(st().tasks.every(t => t.snoozedUntil == null)).toBe(true);
    expect(st().lateAccepted).toEqual([]);
  });

  it('"Not now" leaves every task as it was and only sets the question aside', () => {
    const tasks = st().tasks;
    const c = conflict()!;
    st().answerDeadlineConflict(c, 'declined');
    expect(st().tasks).toBe(tasks);
    expect(st().lateAccepted).toEqual([]);
    expect(st().dismissedConflicts).toEqual([c.id]);
    expect(st().toast).toBeNull();
    // The conflict is still there to be found; it is the asking that stops.
    expect(conflict()?.id).toBe(c.id);
  });

  it('accepting holds back what the suggestion named, keeps every task on the list, and stops asking', () => {
    const before = st().tasks;
    const c = conflict()!;
    st().answerDeadlineConflict(c, 'accepted');
    expect(st().tasks.map(t => t.id)).toEqual(before.map(t => t.id));
    const moved = c.slip.filter(x => x.until != null).map(x => x.taskId);
    for (const t of st().tasks) expect(t.snoozedUntil != null, t.id).toBe(moved.includes(t.id));
    expect(st().lateAccepted).toEqual(c.slip.map(x => x.taskId));
    expect(conflict()).toBeNull();
    expect(st().toast?.message).toMatch(/will be late/);
  });

  it('after accepting, the important task finishes before its deadline', () => {
    const c = conflict()!;
    const slidesBefore = st().tasks.find(t => t.id === 'slides')!;
    expect(slackMin(planDays(currentEngineInput(), 3, { budgetMin: 180 }), slidesBefore) ?? -1).toBeLessThan(0);
    st().answerDeadlineConflict(c, 'accepted');
    if (c.fit.includes('slides')) expect(slackMin(planDays(currentEngineInput(), 3, { budgetMin: 180 }), st().tasks.find(t => t.id === 'slides')!)).toBeGreaterThanOrEqual(0);
    expect(c.fit).toContain('slides');
  });

  it('Undo restores the task list and the accepted list exactly, and the question comes back', () => {
    const before = st().tasks;
    const c = conflict()!;
    st().answerDeadlineConflict(c, 'accepted');
    st().toast?.undo?.();
    expect(st().tasks).toBe(before);
    expect(st().lateAccepted).toEqual([]);
    expect(conflict()?.id).toBe(c.id);
  });

  it('answers differently once the task matters more, and Undo brings the first question back', () => {
    const first = conflict()!;
    const report = st().tasks.find(t => t.id === 'report')!;
    expect(st().editTask('report', { ...editableFrom(report), importance: 95 })).toBeNull();
    const second = conflict();
    expect(second).not.toBeNull();
    expect(second?.slip.find(x => x.taskId === 'report')?.until).toBeUndefined();
    st().toast?.undo?.();
    expect(conflict()?.id).toBe(first.id);
  });

  it('keeps the accepted tasks across a restart, and not the "Not now"', () => {
    expect(META_KEYS).toContain('lateAccepted');
    expect(META_KEYS as readonly string[]).not.toContain('dismissedConflicts');
  });
});

describe('the words', () => {
  it('say what fits and what would slip, and ask', () => {
    const { now, tz } = setUp();
    const c = conflict()!;
    const w = conflictWords(c, st().tasks, now, tz);
    expect(w.title).toBe('1 task fits, 1 task would slip. OK?');
    expect(w.fit).toEqual([{ id: 'slides', title: 'Finish the slides', detail: 'Done in time. Due today 12:00.' }]);
    expect(w.slip).toEqual([{ id: 'report', title: 'Send the report', detail: 'Waits until today 12:00, so it will be late. Due today 12:00.' }]);
    expect(w.accept).toBe('Let it slip');
    expect(w.reason).toBeTruthy();
    expect(w.note).toBe('Nothing changes until you answer. You can undo it.');
  });

  it('put one row on Home that needs an answer, and none when there is no conflict', () => {
    const { now, tz } = setUp();
    const c = conflict()!;
    const row = conflictRow(c, st().tasks);
    expect(row).toEqual({ title: 'Finish the slides', detail: 'won’t be done by its deadline. Needs your answer' });
    const items = buildActivity({ now, tz, tasks: st().tasks, sessions: [], recs: [], pending: [], deadline: row });
    expect(items.filter(i => i.kind === 'deadline')).toHaveLength(1);
    expect(buildActivity({ now, tz, tasks: st().tasks, sessions: [], recs: [], pending: [], deadline: null }).some(i => i.kind === 'deadline')).toBe(false);
  });

  it('say plainly when a task is late whatever is done', () => {
    const { now, due, tz } = setUp();
    useStore.setState({ tasks: st().tasks.filter(t => t.id === 'report').map(t => ({ ...t, estimateMin: 600, baseEstimateMin: 600, deadline: due + MINUTE })) });
    const c = conflict()!;
    const w = conflictWords(c, st().tasks, now, tz);
    expect(w.title).toBe('1 task can’t be done in time. OK?');
    expect(w.fit).toEqual([]);
    expect(w.slip[0]?.detail).toMatch(/^Doesn’t fit before it is due, whatever else moves\./);
  });
});
