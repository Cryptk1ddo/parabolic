import { beforeEach, describe, expect, it } from 'vitest';
import { MINUTE, fromWall, minuteOfDay, type FocusSession, type Task } from '@parabolic/shared';
import { findDeadlineConflict, planDays, type PlanBlock } from '@parabolic/scheduler';
import { dayReview, missedTasks, showReviewRow } from '../src/state/day-review';
import { currentEngineInput } from '../src/state/engine';
import { useStore } from '../src/state/store';

const TZ = 'Europe/Rome';
const at = (d: number, h: number, m = 0, mo = 10) => fromWall(2026, mo, d, h, m, TZ);
const NOW = at(20, 12);
const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `Task ${id}`, projectId: 'p', importance: 50, urgency: 50, estimateMin: 30, baseEstimateMin: 30, demand: 'medium', kind: 'deep',
  dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: NOW - 3 * 24 * 60 * MINUTE, updatedAt: NOW - 60 * MINUTE, ...extra,
});

describe('missedTasks', () => {
  const ids = (tasks: Task[], now: number) => missedTasks(tasks, now).map(t => t.id);

  it('counts a task planned yesterday, and one planned today only once its time is over', () => {
    expect(ids([task('y', { scheduledAt: at(19, 14) })], NOW)).toEqual(['y']);
    const t = [task('t', { scheduledAt: at(20, 9) })];
    expect(ids(t, at(20, 9, 29))).toEqual([]);
    expect(ids(t, at(20, 9, 30))).toEqual(['t']);
  });

  it('leaves out done, archived, unplanned and still-snoozed tasks, and lists the earliest first', () => {
    const past = at(19, 9);
    const tasks = [
      task('done', { status: 'done', scheduledAt: past }), task('gone', { status: 'archived', scheduledAt: past }), task('free'),
      task('snoozed', { scheduledAt: past, snoozedUntil: NOW + MINUTE }),
      task('late', { scheduledAt: at(20, 10), status: 'in_progress' }), task('early', { scheduledAt: past, snoozedUntil: NOW }),
    ];
    expect(ids(tasks, NOW)).toEqual(['early', 'late']);
  });

  it('waits for the end across midnight on the night the clocks go back', () => {
    const t = [task('n', { scheduledAt: at(24, 23, 45) })];
    expect(ids(t, at(25, 0, 14))).toEqual([]);
    expect(ids(t, at(25, 0, 15))).toEqual(['n']);
  });
});

describe('dayReview', () => {
  const block = (id: string, type: PlanBlock['type'], start: number, min = 30): PlanBlock => ({ id, type, start, end: start + min * MINUTE, title: id });
  const session = (id: string, endedAt: number, activeMin: number): FocusSession => ({
    id, taskId: 'x', startedAt: endedAt - activeMin * MINUTE, endedAt, plannedMin: activeMin, activeMin, interruptions: 0, outcome: 'done',
  } as FocusSession);

  it('sums today, lists what was missed, and gives the first three things tomorrow', () => {
    const tomorrow = [
      block('b', 'task', at(21, 11)), block('br', 'break', at(21, 10, 30), 10), block('a', 'event', at(21, 10)),
      block('allday', 'event', at(21, 0), 24 * 60), block('c', 'task', at(21, 13)), block('d', 'task', at(21, 15)),
    ];
    const out = dayReview({
      now: NOW, tz: TZ,
      tasks: [task('done', { status: 'done', completedAt: at(20, 10) }), task('old', { status: 'done', completedAt: at(19, 10) }), task('m', { scheduledAt: at(20, 9) })],
      sessions: [session('s', at(20, 11), 25), session('y', at(19, 11), 40)],
      plans: [[block('today', 'task', at(20, 14))], tomorrow],
    });
    expect(out.done.map(t => t.id)).toEqual(['done']);
    expect(out.focusMin).toBe(25);
    expect(out.missed.map(t => t.id)).toEqual(['m']);
    expect(out.tomorrow).toEqual([{ title: 'a', start: at(21, 10) }, { title: 'b', start: at(21, 11) }, { title: 'c', start: at(21, 13) }]);
  });

  it('offers the review row only after the workday, on a day that had something', () => {
    const base = { tz: TZ, workdayEnd: 18 * 60, tasks: [] as Task[], sessions: [] as FocusSession[] };
    const planned = [task('p', { scheduledAt: at(20, 9) })];
    expect(showReviewRow({ ...base, tasks: planned, now: at(20, 17, 59) })).toBe(false);
    expect(showReviewRow({ ...base, tasks: planned, now: at(20, 18) })).toBe(true);
    expect(showReviewRow({ ...base, tasks: [task('later')], now: at(20, 19) })).toBe(false);
    expect(showReviewRow({ ...base, sessions: [session('s', at(20, 11), 25)], now: at(20, 19) })).toBe(true);
    expect(showReviewRow({ ...base, tasks: [task('d', { status: 'done', completedAt: at(20, 9) })], now: at(20, 19) })).toBe(true);
  });
});

/** A quiet 09:00 with only the given tasks; the person's own clock zone, so plan days line up. */
function setUp(tasks: (now: number) => Task[]) {
  useStore.getState().reset();
  const s = useStore.getState();
  const tz = s.settings.timeZone;
  const now = s.day0 + 9 * 60 * MINUTE;
  useStore.setState({ now, events: [], tasks: tasks(now), skipped: [], settings: { ...s.settings, timeZone: tz } });
  return now;
}
const st = () => useStore.getState();
const byId = (id: string) => st().tasks.find(t => t.id === id);
const planned = (id: string) => planDays(currentEngineInput(), 8).flat().find(b => b.taskId === id);

describe('requeueMissed', () => {
  beforeEach(() => useStore.getState().reset());

  it('puts a missed task back in the plan, before its deadline or in the question', () => {
    const now = setUp(n => [task('a', { scheduledAt: n - 24 * 60 * MINUTE, deadline: n + 8 * 60 * MINUTE })]);
    expect(planned('a')).toBeUndefined();
    st().requeueMissed(['a']);
    expect(byId('a')).toMatchObject({ scheduledAt: undefined, updatedAt: now });
    const block = planned('a');
    const asked = findDeadlineConflict(currentEngineInput(), 8);
    expect((block != null && block.end <= now + 8 * 60 * MINUTE) || asked != null).toBe(true);
  });

  it('only touches tasks that are missed', () => {
    const later = (n: number) => n + 60 * MINUTE;
    const now = setUp(n => [task('future', { scheduledAt: later(n) }), task('m', { scheduledAt: n - 24 * 60 * MINUTE })]);
    st().requeueMissed(['future', 'm', 'nope']);
    expect(byId('future')!.scheduledAt).toBe(later(now));
    expect(byId('m')!.scheduledAt).toBeUndefined();
    expect(st().toast?.message).toBe('Back in the queue');
  });

  it('undoes the planned time only, keeping what was added or done since', () => {
    const when = (n: number) => n - 24 * 60 * MINUTE;
    const now = setUp(n => ['a', 'b', 'c'].map(id => task(id, { scheduledAt: when(n) })));
    st().requeueMissed(['a', 'b', 'c']);
    expect(st().toast?.message).toBe('3 tasks back in the queue');
    const undo = st().toast!.undo!;
    st().addTask(task('new'));
    st().removeTask('b');
    useStore.setState({ tasks: st().tasks.map(t => (t.id === 'c' ? { ...t, status: 'done', completedAt: now } : t)) });
    undo();
    expect(byId('a')).toMatchObject({ scheduledAt: when(now), updatedAt: NOW - 60 * MINUTE });
    expect(byId('b')).toBeUndefined();
    expect(byId('c')!.scheduledAt).toBeUndefined();
    expect(byId('new')).toBeDefined();
  });

  it('keeps one occurrence of a repeating task, whether it is put back or done', () => {
    const repeat = { every: 'day' as const };
    const daily = (n: number) => task('r', { repeat, scheduledAt: n - 2 * 24 * 60 * MINUTE });
    setUp(n => [daily(n)]);
    st().requeueMissed(['r']);
    expect(st().tasks.map(t => t.id)).toEqual(['r']);
    expect(byId('r')!.repeat).toEqual(repeat);

    const now = setUp(n => [daily(n)]);
    st().complete('r');
    const open = st().tasks.filter(t => t.status === 'todo');
    expect(open).toHaveLength(1);
    expect(open[0]!.scheduledAt! > now).toBe(true);
    expect(missedTasks(st().tasks, now)).toEqual([]);
  });

  it('gives the repeats after a task put back its time of day, once, and Undo of finishing it keeps that', () => {
    const repeat = { every: 'day' as const };
    const now = setUp(n => [task('r', { repeat, scheduledAt: n - 24 * 60 * MINUTE })]);
    const hour = minuteOfDay(now, st().settings.timeZone);
    useStore.setState({ events: [] });
    st().requeueMissed(['r']);
    expect(st().repeatTimes).toEqual({ r: hour });

    st().complete('r');
    const next = () => st().tasks.find(t => t.status === 'todo')!;
    expect(next().id).not.toBe('r');
    expect(minuteOfDay(next().scheduledAt!, st().settings.timeZone)).toBe(hour);
    expect(st().repeatTimes).toEqual({}); // the new occurrence carries the time itself now
    st().toast!.undo!();
    expect(next().id).toBe('r');
    expect(st().repeatTimes).toEqual({ r: hour });
  });
});
