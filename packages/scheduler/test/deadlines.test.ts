import { describe, expect, it } from 'vitest';
import { HOUR, MINUTE, fromWall, type Task } from '@parabolic/shared';
import { decideDeadlineConflict, findDeadlineConflict, planDays, slackMin, type EngineInput } from '../src';
import { inputFor, world } from './helpers';

/**
 * PAR-153's deadline rule (decided 2026-11-17): when the tasks cannot all be done by their deadlines, ask and show
 * the conflict, with an importance-weighted suggestion. Never drop a task silently; nothing slips without an answer.
 */
const TZ = 'Europe/Rome';
// Tuesday 20 Oct 2026, 09:00 in Rome. The demo world's workday and events apply.
const NOW = fromWall(2026, 10, 20, 9, 0, TZ);
const DAYS = 3;
const task = (id: string, over: Partial<Task> = {}): Task => ({
  id, title: `Task ${id}`, projectId: 'polymath', importance: 50, urgency: 50, estimateMin: 90, baseEstimateMin: 90, demand: 'medium', kind: 'deep',
  dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: NOW - HOUR, updatedAt: NOW - HOUR, ...over,
});
/** An empty calendar, so the only limit is the day's budget. */
const input = (tasks: Task[], now = NOW): EngineInput => ({ ...inputFor(world({ ref: now, timeZone: TZ }), { tasks, now }), events: [] });
const deepFreeze = <T,>(o: T): T => { if (typeof o === 'object' && o) { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };
const ids = (ts: { id: string }[]) => ts.map(t => t.id);

// Due today at 13:00. Two hours of budget a day: only one 90-minute task can be done before it.
const due = fromWall(2026, 10, 20, 13, 0, TZ);
const OPTS = { budgetMin: 120 };
const three = () => [
  task('low', { importance: 20, deadline: due }),
  task('mid', { importance: 55, deadline: due }),
  task('top', { importance: 90, deadline: due }),
];

describe('when everything fits', () => {
  it('finds no conflict', () => {
    expect(findDeadlineConflict(input([task('a', { deadline: due })]), DAYS, OPTS)).toBeNull();
    expect(findDeadlineConflict(input([task('a'), task('b')]), DAYS, OPTS)).toBeNull();
  });

  it('ignores deadlines beyond the planned days, finished tasks and times the person fixed themselves', () => {
    const far = fromWall(2026, 11, 20, 13, 0, TZ);
    expect(findDeadlineConflict(input([task('a', { deadline: far, estimateMin: 600 })]), DAYS, OPTS)).toBeNull();
    expect(findDeadlineConflict(input([task('a', { deadline: due, status: 'done' })]), DAYS, OPTS)).toBeNull();
    expect(findDeadlineConflict(input([task('a', { deadline: due, scheduledAt: due + HOUR })]), DAYS, OPTS)).toBeNull();
  });
});

describe('when the tasks cannot all be done in time', () => {
  it('names every task that would be late: none is left out of the question', () => {
    const c = findDeadlineConflict(input(three()), DAYS, OPTS);
    expect(c).not.toBeNull();
    const plan = planDays(input(three()), DAYS, OPTS);
    const lateInPlan = three().filter(t => (slackMin(plan, t) ?? -1) < 0).map(t => t.id).sort();
    expect([...(c?.late ?? [])].sort()).toEqual(lateInPlan);
    expect(lateInPlan.length).toBeGreaterThan(0);
    // Every late task is either saved by the suggestion or named in it.
    for (const id of c?.late ?? []) expect([...(c?.fit ?? []), ...(c?.slip ?? []).map(s => s.taskId)]).toContain(id);
  });

  it('suggests letting the least important slip and keeps the most important on time', () => {
    const c = findDeadlineConflict(input(three()), DAYS, OPTS);
    const slipped = (c?.slip ?? []).map(s => s.taskId);
    expect(slipped).not.toContain('top');
    expect(slipped).toContain('low');
    expect(c?.reason).toBeTruthy();
    // After accepting, the most important task ends before its deadline.
    const after = decideDeadlineConflict(c!, 'accepted', three(), NOW);
    const top = after.tasks.find(t => t.id === 'top')!;
    expect(slackMin(planDays(input(after.tasks), DAYS, OPTS), top)).toBeGreaterThanOrEqual(0);
  });

  it('follows importance, not the order of the list or the length of the task', () => {
    for (const order of [[0, 1, 2], [2, 1, 0], [1, 2, 0]]) {
      const base = three();
      const tasks = order.map(i => base[i]!);
      const slipped = (findDeadlineConflict(input(tasks), DAYS, OPTS)?.slip ?? []).map(s => s.taskId);
      expect(slipped, String(order)).not.toContain('top');
    }
    // A short unimportant task gives way before a long important one.
    const c = findDeadlineConflict(input([task('long', { importance: 90, estimateMin: 100, deadline: due }), task('short', { importance: 10, estimateMin: 30, deadline: due })]), DAYS, OPTS);
    if (c) expect(c.slip.map(s => s.taskId)).not.toContain('long');
  });

  it('never suggests giving up something more important to save something less important', () => {
    const c = findDeadlineConflict(input(three()), DAYS, OPTS)!;
    const imp = new Map(three().map(t => [t.id, t.importance]));
    const saved = c.fit.reduce((n, id) => n + (imp.get(id) ?? 0), 0);
    const given = c.slip.filter(s => s.until != null).reduce((n, s) => n + (imp.get(s.taskId) ?? 0), 0);
    if (given > 0) expect(saved).toBeGreaterThan(0);
    for (const s of c.slip) for (const id of c.fit) expect(imp.get(s.taskId) ?? 0).toBeLessThanOrEqual(imp.get(id) ?? 0);
  });

  it('says so plainly when a task is late whatever is done, and moves nothing for it', () => {
    // Six hours of work due in four, alone on the list.
    const only = [task('big', { importance: 80, estimateMin: 360, deadline: due })];
    const c = findDeadlineConflict(input(only), DAYS, OPTS);
    expect(c?.late).toEqual(['big']);
    expect(c?.slip).toEqual([{ taskId: 'big' }]);
    expect(c?.fit).toEqual([]);
    expect(decideDeadlineConflict(c!, 'accepted', only, NOW)).toEqual({ tasks: only, accepted: ['big'] });
  });

  it('gives the same answer every time, and the same id for the same conflict', () => {
    const a = findDeadlineConflict(input(three()), DAYS, OPTS);
    expect(findDeadlineConflict(input(three()), DAYS, OPTS)).toEqual(a);
    expect(findDeadlineConflict(input([...three()].reverse()), DAYS, OPTS)?.slip).toEqual(a?.slip);
  });
});

describe('when holding one task back lets a more important one finish in time', () => {
  // The important task waits on a short first step, so the planner starts the day with the minor task. That uses
  // most of the day's two hours, and after the first step the important task no longer fits before 13:00.
  const pair = () => [
    task('pressing', { importance: 30, urgency: 100, deadline: due }),
    task('important', { importance: 85, urgency: 0, deadline: due, dependsOn: ['first'] }),
    task('first', { importance: 10, urgency: 0, estimateMin: 15, baseEstimateMin: 15 }),
  ];

  it('starts from a plan in which the important task is late', () => {
    const plan = planDays(input(pair()), DAYS, OPTS);
    expect(slackMin(plan, pair()[1]!)).toBeLessThan(0);
    expect(slackMin(plan, pair()[0]!)).toBeGreaterThanOrEqual(0);
  });

  it('suggests holding back the less important one until the deadline, and says which task then fits', () => {
    const c = findDeadlineConflict(input(pair()), DAYS, OPTS);
    expect(c).toMatchObject({ late: ['important'], slip: [{ taskId: 'pressing', until: due }], fit: ['important'] });
    expect(c?.reason).toMatch(/least important/);
  });

  it('changes the plan only after the person accepts, and then the important task is on time', () => {
    const tasks = deepFreeze(pair());
    const c = findDeadlineConflict(input(tasks), DAYS, OPTS)!;
    // Asked, not answered: the plan is as it was.
    expect(slackMin(planDays(input(tasks), DAYS, OPTS), tasks[1]!)).toBeLessThan(0);
    const out = decideDeadlineConflict(c, 'accepted', tasks, NOW);
    const plan = planDays(input(out.tasks), DAYS, OPTS);
    expect(slackMin(plan, out.tasks[1]!)).toBeGreaterThanOrEqual(0);
    // The one held back is still planned, after the deadline it made room for.
    const held = plan.flat().find(b => b.taskId === 'pressing');
    expect(held?.start).toBeGreaterThanOrEqual(due);
    expect(findDeadlineConflict(input(out.tasks), DAYS, OPTS, out.accepted)).toBeNull();
  });

  it('does not hold back a task that matters more than the one it would save', () => {
    const c = findDeadlineConflict(input([task('pressing', { importance: 90, urgency: 100, deadline: due }), task('minor', { importance: 20, urgency: 0, deadline: due })]), DAYS, OPTS);
    expect(c).toMatchObject({ late: ['minor'], slip: [{ taskId: 'minor' }], fit: [] });
    expect(c?.slip[0]?.until).toBeUndefined();
  });
});

describe('nothing slips without the person’s answer', () => {
  it('finding a conflict changes no task and not the plan', () => {
    const tasks = deepFreeze(three());
    const before = planDays(input(tasks), DAYS, OPTS);
    findDeadlineConflict(input(tasks), DAYS, OPTS);
    expect(tasks).toEqual(three());
    expect(planDays(input(tasks), DAYS, OPTS)).toEqual(before);
  });

  it('the planner still plans every task it planned before: none is dropped because of a deadline', () => {
    const plan = planDays(input(three()), DAYS, OPTS).flat().filter(b => b.type === 'task').map(b => b.taskId);
    expect([...plan].sort()).toEqual(['low', 'mid', 'top']);
  });

  it('declining changes nothing', () => {
    const tasks = three();
    const c = findDeadlineConflict(input(tasks), DAYS, OPTS)!;
    const out = decideDeadlineConflict(c, 'declined', tasks, NOW);
    expect(out.tasks).toBe(tasks);
    expect(out.accepted).toEqual([]);
  });

  it('accepting holds back only the tasks in the suggestion, and only until the deadline they make room for', () => {
    const tasks = deepFreeze(three());
    const c = findDeadlineConflict(input(tasks), DAYS, OPTS)!;
    const out = decideDeadlineConflict(c, 'accepted', tasks, NOW + MINUTE);
    const moved = c.slip.filter(s => s.until != null);
    for (const t of out.tasks) {
      const s = moved.find(x => x.taskId === t.id);
      if (s) expect(t).toEqual({ ...tasks.find(x => x.id === t.id), snoozedUntil: s.until, updatedAt: NOW + MINUTE });
      else expect(t).toBe(tasks.find(x => x.id === t.id));
    }
    expect(ids(out.tasks)).toEqual(ids(tasks));
    expect(out.accepted).toEqual(c.slip.map(s => s.taskId));
    // The held-back tasks are still planned, later: held back, not dropped.
    const planned = planDays(input(out.tasks), DAYS, OPTS).flat().filter(b => b.type === 'task').map(b => b.taskId);
    for (const s of moved) expect(planned).toContain(s.taskId);
  });

  it('does not ask again about tasks the person accepted as late', () => {
    const tasks = three();
    const c = findDeadlineConflict(input(tasks), DAYS, OPTS)!;
    const out = decideDeadlineConflict(c, 'accepted', tasks, NOW);
    expect(findDeadlineConflict(input(out.tasks), DAYS, OPTS, out.accepted)).toBeNull();
  });
});

describe('across a clock change', () => {
  it('counts the planned days in local days when the clocks go back', () => {
    // Saturday 24 Oct 2026; the clocks go back on Sunday 25 Oct. A deadline on Monday is inside three local days.
    const now = fromWall(2026, 10, 24, 9, 0, TZ);
    const monday = fromWall(2026, 10, 26, 23, 30, TZ);
    const tuesday = fromWall(2026, 10, 27, 0, 30, TZ);
    const big = (deadline: number) => [task('big', { estimateMin: 120, importance: 80, deadline, createdAt: now - HOUR, updatedAt: now - HOUR }),
      ...['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(k => task(k, { estimateMin: 120, importance: 90, deadline, createdAt: now - HOUR, updatedAt: now - HOUR }))];
    expect(findDeadlineConflict(input(big(monday), now), DAYS, OPTS)).not.toBeNull();
    // Half an hour into the fourth local day: outside what three planned days can speak for.
    expect(findDeadlineConflict(input(big(tuesday), now), DAYS, OPTS)).toBeNull();
  });
});
