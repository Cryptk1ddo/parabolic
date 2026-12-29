import { beforeEach, describe, expect, it } from 'vitest';
import { MINUTE, fromWall, type Task } from '@parabolic/shared';
import { focusElapsedMs, focusTarget, liveFocus, pauseFocus, readActiveFocus, resumeFocus, type ActiveFocus } from '../src/state/active-focus';
import { buildActivity } from '../src/state/activity';
import { dayReview, missedTasks } from '../src/state/day-review';
import { buildExport } from '../src/state/export';
import { useStore } from '../src/state/store';
import { buildDayItems } from '../src/state/timeline';

const TZ = 'Europe/Rome';
const at = (h: number, m = 0, d = 20) => fromWall(2026, 10, d, h, m, TZ);
const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `Task ${id}`, projectId: 'p', importance: 50, urgency: 50, estimateMin: 30, baseEstimateMin: 30, demand: 'medium', kind: 'deep',
  dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: at(8), updatedAt: at(8), ...extra,
});
const session = (extra: Partial<ActiveFocus> = {}): ActiveFocus => ({
  taskId: 'a', startedAt: at(10), plannedMin: 50, activeMs: 0, runningSince: at(10), interruptions: 0, capacityAtStart: 60, ...extra,
});

describe('how long a session has run', () => {
  it('counts the time since it started running, up to the planned length', () => {
    expect(focusElapsedMs(session(), at(10, 30))).toBe(30 * MINUTE);
    expect(focusElapsedMs(session(), at(11))).toBe(50 * MINUTE);
  });

  it('stands still while paused', () => {
    const paused = pauseFocus(session(), at(10, 20));
    expect(paused.runningSince).toBeNull();
    expect(focusElapsedMs(paused, at(11))).toBe(20 * MINUTE);
  });

  it('carries on from where it was when resumed', () => {
    const resumed = resumeFocus(pauseFocus(session(), at(10, 20)), at(10, 40));
    expect(focusElapsedMs(resumed, at(10, 45))).toBe(25 * MINUTE);
    expect(resumeFocus(resumed, at(10, 50))).toEqual(resumed);
    expect(resumeFocus({ ...pauseFocus(session(), at(10, 20)), ended: true }, at(10, 40)).ended).toBeUndefined();
  });

  it('never goes below what was already counted when the clock moves back', () => {
    const a = session({ activeMs: 10 * MINUTE, runningSince: at(10, 15) });
    expect(focusElapsedMs(a, at(9, 15))).toBe(10 * MINUTE);
    expect(pauseFocus(a, at(9, 15)).activeMs).toBe(10 * MINUTE);
  });

  it('keeps its length across midnight on the night the clocks go back', () => {
    const a = session({ startedAt: at(23, 50, 24), runningSince: at(23, 50, 24) });
    expect(focusElapsedMs(a, at(0, 20, 25))).toBe(30 * MINUTE);
  });
});

describe('a saved session read back', () => {
  it('is accepted as it was written', () => {
    const a = session({ plannedStart: at(9), ended: true, runningSince: null });
    expect(readActiveFocus(JSON.parse(JSON.stringify(a)))).toEqual(a);
  });

  it('is ignored when it is not one', () => {
    for (const bad of [null, undefined, 5, 'x', [], {}, { taskId: 'a' }, { ...session(), activeMs: 'ten' }, { ...session(), runningSince: undefined }, { ...session(), plannedMin: 0 }]) {
      expect(readActiveFocus(bad)).toBeNull();
    }
  });
});

describe('which session is open', () => {
  it('is none once its task is done or gone', () => {
    expect(liveFocus(session(), [task('a')])?.taskId).toBe('a');
    expect(liveFocus(session(), [task('a', { status: 'done' })])).toBeNull();
    expect(liveFocus(session(), [])).toBeNull();
    expect(liveFocus(null, [task('a')])).toBeNull();
  });

  it('is opened instead of a new one for another task', () => {
    const tasks = [task('a'), task('b')];
    expect(focusTarget(session(), tasks, 'b')).toEqual({ id: 'a', blocked: true });
    expect(focusTarget(session(), tasks, 'a')).toEqual({ id: 'a', blocked: false });
    expect(focusTarget(null, tasks, 'b')).toEqual({ id: 'b', blocked: false });
    expect(focusTarget(session(), [task('a', { status: 'done' }), task('b')], 'b')).toEqual({ id: 'b', blocked: false });
  });
});

describe('the task being focused on', () => {
  const late = task('a', { scheduledAt: at(9) });
  const other = task('b', { scheduledAt: at(8) });

  it('is not missed, in the list or in the day review', () => {
    expect(missedTasks([late, other], at(10, 30), 'a').map(t => t.id)).toEqual(['b']);
    expect(dayReview({ now: at(10, 30), tz: TZ, tasks: [late, other], sessions: [], plans: [], focusing: 'a' }).missed.map(t => t.id)).toEqual(['b']);
    expect(missedTasks([late], at(10, 30)).map(t => t.id)).toEqual(['a']);
  });

  it('stays on the Timeline without "Not done", and cannot be moved', () => {
    const d0 = at(0);
    const items = buildDayItems({ plan: null, tasks: [late], events: [], sessions: [], now: at(10, 30), d0, d1: at(0, 0, 21), focusing: 'a' });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ taskId: 'a', fixed: true, past: false });
    expect(items[0]!.missed).toBeUndefined();
    expect(items[0]!.note).toBeUndefined();
  });

  it('cannot be put back in the queue', () => {
    useStore.getState().reset();
    useStore.setState({ tasks: [late], now: at(10, 30), activeFocus: session() });
    useStore.getState().requeueMissed(['a']);
    expect(useStore.getState().tasks[0]!.scheduledAt).toBe(at(9));
  });
});

describe('the Home row for an open session', () => {
  const base = { now: at(10, 30), tz: TZ, tasks: [task('a')], sessions: [], recs: [], pending: [] };

  it('comes first and names the task and the minutes', () => {
    const [first] = buildActivity({ ...base, missed: 2, reports: [], focusing: { taskId: 'a', title: 'Task a', min: 12 } });
    expect(first).toMatchObject({ kind: 'focusing', title: 'Task a · 12 min in', taskId: 'a' });
  });

  it('is absent without one', () => {
    expect(buildActivity(base)).toEqual([]);
  });
});

describe('the store', () => {
  beforeEach(() => {
    useStore.getState().reset();
    useStore.setState({ tasks: [task('a'), task('b')], sessions: [], activeFocus: null, demo: false });
  });
  const st = () => useStore.getState();
  const done = { id: 'se-a-1', taskId: 'a', startedAt: at(10), endedAt: at(10, 20), plannedMin: 50, activeMin: 20, interruptions: 0, outcome: 'partial' as const };

  it('clears the open session when it is finished, and records it once', () => {
    st().setActiveFocus(session());
    st().finishSession(done);
    st().finishSession(done);
    expect(st().activeFocus).toBeNull();
    expect(st().sessions).toEqual([done]);
  });

  it('leaves another task’s open session alone when one is finished', () => {
    st().setActiveFocus(session({ taskId: 'b' }));
    st().finishSession(done);
    expect(st().activeFocus?.taskId).toBe('b');
  });

  it('clears it when its task is deleted, and Undo brings both back', () => {
    st().setActiveFocus(session());
    st().deleteTask('a');
    expect(st().activeFocus).toBeNull();
    st().toast!.undo!();
    expect(st().activeFocus).toEqual(session());
  });

  it('counts the minutes when its task is marked done elsewhere, and Undo puts everything back', () => {
    const open = pauseFocus(session(), at(10, 12));
    st().setActiveFocus(open);
    const before = { tasks: st().tasks, sessions: st().sessions };
    st().complete('a');
    expect(st().activeFocus).toBeNull();
    expect(st().sessions).toHaveLength(1);
    expect(st().sessions[0]).toMatchObject({ taskId: 'a', activeMin: 12, plannedMin: 50, outcome: 'done' });
    expect(st().toast?.message).toContain('of focus logged');
    st().toast!.undo!();
    expect(st().tasks).toEqual(before.tasks);
    expect(st().sessions).toEqual(before.sessions);
    expect(st().activeFocus).toEqual(open);
  });

  it('counts them for a task with a "done when" too', () => {
    useStore.setState({ tasks: [task('a', { doneWhen: 'Sent' })] });
    st().setActiveFocus(pauseFocus(session(), at(10, 12)));
    st().completeWithCriterion('a');
    expect(st().sessions.map(s => s.activeMin)).toEqual([12]);
    expect(st().activeFocus).toBeNull();
  });

  it('records nothing for under a minute, and leaves another task’s session open', () => {
    st().setActiveFocus({ ...session(), runningSince: null, activeMs: 10_000 });
    st().complete('a');
    expect(st().sessions).toEqual([]);
    expect(st().activeFocus).toBeNull();
    const other = pauseFocus(session(), at(10, 12));
    useStore.setState({ tasks: [task('a'), task('b')], activeFocus: other });
    st().complete('b');
    expect(st().sessions).toEqual([]);
    expect(st().activeFocus).toEqual(other);
  });

  it('keeps both of two tasks added with the same id', () => {
    st().addTask(task('c1', { title: 'Buy milk' }));
    st().addTask(task('c1', { title: 'Pay rent' }));
    const added = st().tasks.filter(t => ['Buy milk', 'Pay rent'].includes(t.title));
    expect(added).toHaveLength(2);
    expect(new Set(st().tasks.map(t => t.id)).size).toBe(st().tasks.length);
    expect(added.find(t => t.title === 'Buy milk')!.id).toBe('c1');
  });

  it('clears it with everything else', () => {
    st().setActiveFocus(session());
    st().wipe();
    expect(st().activeFocus).toBeNull();
  });

  it('is not part of the export', () => {
    st().setActiveFocus(session());
    expect(JSON.stringify(buildExport(st(), st().now, TZ))).not.toContain('runningSince');
  });
});
