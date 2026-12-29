import { beforeEach, describe, expect, it } from 'vitest';
import { briefFields, outbound, validateDraft, type GoalBrief, type PlanPreview } from '@parabolic/agent';
import { HOUR, MINUTE, formatHM, fromWall, type AgentEvent, type Milestone, type PlanProposal, type Task } from '@parabolic/shared';
import { buildActivity } from '../src/state/activity';
import {
  DEFAULT_IMPORTANCE, afterWords, briefRows, dayLabel, droppedGoals, failureLine, goalDeadlines, goalProblem, goalRun, goalOptions, goalSummary, goalsFor, goalsNeedingYou,
  importanceKey, pickImportance, planFit, planRows,
} from '../src/state/goals';
import { milestonesToConfirm, planBrief } from '../src/state/agent';
import { DEMO_DRAFT, cancelPlan, demoProvider, planConnection, startPlan } from '../src/state/plan-connection';
import { useStore } from '../src/state/store';

const TZ = 'Europe/Rome';
const NOW = fromWall(2026, 11, 10, 9, 0, TZ);
const DAY = 24 * HOUR;

const goal = (over: Partial<Milestone> = {}): Milestone => ({
  id: 'g1', projectId: 'p', title: 'Publish the launch post', doneWhen: 'The post is live', importance: 65, status: 'open', createdAt: NOW - DAY, ...over,
});
const task = (id: string, over: Partial<Task> = {}): Task => ({
  id, title: `Task ${id}`, projectId: 'p', importance: 50, urgency: 50, estimateMin: 30, baseEstimateMin: 30, demand: 'medium', kind: 'deep',
  dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: NOW, updatedAt: NOW, milestoneId: 'g1', ...over,
});
const proposal = (over: Partial<PlanProposal> = {}): PlanProposal => ({
  id: 'plan-r1', milestoneId: 'g1', createdAt: NOW, source: { provider: 'scripted', model: 'demo' }, draft: DEMO_DRAFT, taskIds: [], ...over,
});

describe('how much something matters', () => {
  it('reads any number as the nearest of the three words', () => {
    expect([52, 53, 77, 78].map(importanceKey)).toEqual(['some', 'a_lot', 'a_lot', 'most']);
  });
  it('keeps the stored number when the option already shown is tapped', () => {
    expect(pickImportance(60, 'a_lot')).toBe(60);
    expect(pickImportance(65, 'a_lot')).toBe(65);
  });

  it('writes the preset when a different option is tapped', () => {
    expect(pickImportance(60, 'most')).toBe(90);
    expect(pickImportance(65, 'some')).toBe(40);
  });

  it('defaults a new task to “A lot”', () => {
    expect(DEFAULT_IMPORTANCE).toBe(65);
    expect(importanceKey(DEFAULT_IMPORTANCE)).toBe('a_lot');
  });
});

describe('a goal’s state', () => {
  it('has no plan until tasks or a proposal exist', () => {
    expect(goalSummary(goal(), [], [], NOW, TZ)).toMatchObject({ state: 'no_plan', line: 'No plan yet', needsYou: false, total: 0 });
  });

  it('waits on the person while a plan is undecided, and stops waiting once it is declined', () => {
    expect(goalSummary(goal(), [], [proposal()], NOW, TZ)).toMatchObject({ state: 'plan_waiting', needsYou: true, line: 'Plan waiting for your approval' });
    expect(goalSummary(goal(), [], [proposal({ decision: 'declined', decidedAt: NOW })], NOW, TZ).state).toBe('no_plan');
  });

  it('counts finished tasks while work is open', () => {
    const s = goalSummary(goal(), [task('a', { status: 'done' }), task('b'), task('x', { milestoneId: 'other' })], [], NOW, TZ);
    expect(s).toMatchObject({ state: 'in_progress', done: 1, total: 2, line: '1 of 2 tasks done', needsYou: false });
  });

  it('asks whether the goal is met when every task is done, and never marks it met itself', () => {
    const s = goalSummary(goal(), [task('a', { status: 'done' }), task('b', { status: 'done' })], [], NOW, TZ);
    expect(s).toMatchObject({ state: 'to_confirm', needsYou: true, line: 'All 2 tasks are done. Is the goal met?' });
    expect(s.milestone.status).toBe('open');
  });

  it('says when a goal was met, in the person’s zone', () => {
    const met = goal({ status: 'achieved', achievedAt: fromWall(2026, 11, 19, 23, 30, TZ) });
    expect(goalSummary(met, [], [], NOW, TZ)).toMatchObject({ state: 'achieved', line: 'Met on Thu 19 Nov', needsYou: false });
  });

  it('counts the days to the deadline for an open goal only', () => {
    const due = fromWall(2026, 11, 24, 18, 0, TZ);
    expect(goalSummary(goal({ deadline: due }), [], [], NOW, TZ).dueInDays).toBe(14);
    expect(goalSummary(goal({ deadline: due, status: 'achieved' }), [], [], NOW, TZ).dueInDays).toBeUndefined();
  });

  it('lists an objective’s goals with the ones that need the person first, and leaves dropped ones out', () => {
    const s = {
      milestones: [
        goal({ id: 'later', deadline: NOW + 20 * DAY }), goal({ id: 'met', status: 'achieved', achievedAt: NOW }), goal({ id: 'gone', status: 'dropped' }),
        goal({ id: 'soon', deadline: NOW + 2 * DAY }), goal({ id: 'needs' }), goal({ id: 'elsewhere', projectId: 'q' }),
      ],
      tasks: [], planProposals: [proposal({ milestoneId: 'needs' })],
    };
    expect(goalsFor('p', s, NOW, TZ).map(g => g.milestone.id)).toEqual(['needs', 'soon', 'later', 'met']);
  });
});

describe('tasks added by hand', () => {
  const canAsk = (tasks: Task[], proposals: PlanProposal[] = [], m = goal()) => goalSummary(m, tasks, proposals, NOW, TZ).canAsk;

  it('leave an open goal free to ask for a plan until a plan waits or was approved', () => {
    expect(canAsk([])).toBe(true);
    expect(canAsk([task('a'), task('b', { status: 'done' })])).toBe(true);
    expect(canAsk([task('a', { status: 'done' })])).toBe(true);
    expect(canAsk([task('a')], [proposal({ decision: 'declined', decidedAt: NOW })])).toBe(true);
    expect(canAsk([task('a')], [proposal()])).toBe(false);
    expect(canAsk([task('a', { proposalId: 'plan-r1' })])).toBe(false);
    expect(canAsk([], [], goal({ status: 'achieved' }))).toBe(false);
    expect(canAsk([], [], goal({ status: 'dropped' }))).toBe(false);
  });

  it('show the waiting plan before asking whether the goal is met', () => {
    expect(goalSummary(goal(), [task('a', { status: 'done' })], [proposal()], NOW, TZ).state).toBe('plan_waiting');
    const s = { milestones: [goal()], tasks: [task('a', { status: 'done' })], planProposals: [proposal()] };
    expect(milestonesToConfirm(s)).toEqual([]);
    expect(milestonesToConfirm({ ...s, planProposals: [] })).toHaveLength(1);
  });

  it('ask whether the goal is met once the one task is done', () => {
    expect(goalSummary(goal(), [task('a', { status: 'done' })], [], NOW, TZ).state).toBe('to_confirm');
  });

  it('are offered an open goal of their objective, plus the one they already have', () => {
    const list = [goal(), goal({ id: 'met', status: 'achieved' }), goal({ id: 'gone', status: 'dropped' }), goal({ id: 'else', projectId: 'q' })];
    expect(goalOptions('p', list).map(m => m.id)).toEqual(['g1']);
    expect(goalOptions('p', list, 'gone').map(m => m.id)).toEqual(['g1', 'gone']);
    expect(goalOptions('q', list, 'gone').map(m => m.id)).toEqual(['else']);
  });

  it('are never part of what is sent', () => {
    useStore.getState().reset();
    const projectId = useStore.getState().projects[0]?.id ?? '';
    const id = useStore.getState().addMilestone({ title: 'Ship it', doneWhen: 'Shipped', projectId, importance: 65 });
    const milestone = useStore.getState().milestones.find(m => m.id === id)!; // just added
    const brief = () => planBrief(useStore.getState(), milestone, { projectName: true, notes: false });
    const bare = brief();
    useStore.getState().addTask(task('secret', { title: 'A private errand', projectId, milestoneId: id }));
    expect(brief()).toEqual(bare);
    expect(JSON.stringify(brief())).not.toContain('A private errand');
  });
});

describe('dropped goals', () => {
  it('lists one objective’s dropped goals, newest first', () => {
    const list = [
      goal({ id: 'old', status: 'dropped', createdAt: 1 }), goal({ id: 'open' }), goal({ id: 'new', status: 'dropped', createdAt: 2 }),
      goal({ id: 'else', status: 'dropped', projectId: 'other' }),
    ];
    expect(droppedGoals(goal().projectId, list).map(m => m.id)).toEqual(['new', 'old']);
  });
});

describe('Home rows for goals', () => {
  const s = { milestones: [goal(), goal({ id: 'g2', title: 'Quiet goal' })], tasks: [task('a', { status: 'done' })], planProposals: [] as PlanProposal[] };

  it('lists only goals waiting on the person', () => {
    expect(goalsNeedingYou(s, NOW, TZ)).toEqual([{ id: 'g1', title: 'Publish the launch post', detail: 'Its task is done. Is the goal met?' }]);
  });

  it('shows them in the activity list as rows that open the goal', () => {
    const items = buildActivity({ now: NOW, tz: TZ, tasks: [], sessions: [], recs: [], pending: [], goals: goalsNeedingYou(s, NOW, TZ) });
    expect(items).toEqual([expect.objectContaining({ kind: 'goal', goalId: 'g1', title: 'Publish the launch post' })]);
  });
});

describe('the request in flight', () => {
  const ev = (type: string, at: number, extra: Record<string, unknown> = {}, runId = 'r1') => ({ id: `${runId}-${type}-${at}`, at, runId, type, ...extra }) as unknown as AgentEvent;
  const started = (at: number, runId = 'r1', milestoneId = 'g1') => ev('run.started', at, { milestoneId, provider: 'scripted', model: 'demo', fields: ['goal'] }, runId);

  it('is idle when nothing was asked for this goal', () => {
    expect(goalRun('g1', [started(NOW, 'r9', 'other')], NOW, 60_000)).toEqual({ state: 'idle' });
  });

  it('waits while the newest request has no outcome, and says when it is being asked a second time', () => {
    expect(goalRun('g1', [started(NOW)], NOW + 5_000, 60_000)).toEqual({ state: 'waiting', runId: 'r1', repairing: false });
    const invalid = ev('run.reply', NOW + 2_000, { valid: false, usage: { inputTokens: 1, outputTokens: 1 }, costUsd: 0, errorCount: 2 });
    expect(goalRun('g1', [started(NOW), invalid], NOW + 5_000, 60_000)).toMatchObject({ state: 'waiting', repairing: true });
  });

  it('reads a request that never finished as timed out', () => {
    expect(goalRun('g1', [started(NOW)], NOW + 61_000, 60_000)).toEqual({ state: 'failed', kind: 'timeout' });
  });

  it('reports why the newest request failed, and forgets an older failure once a newer request succeeds', () => {
    const failed = [started(NOW), ev('run.failed', NOW + 1_000, { kind: 'offline' })];
    expect(goalRun('g1', failed, NOW + 2_000, 60_000)).toEqual({ state: 'failed', kind: 'offline' });
    const later = [...failed, started(NOW + 3_000, 'r2'), ev('plan.proposed', NOW + 4_000, { proposalId: 'plan-r2', taskCount: 5 }, 'r2')];
    expect(goalRun('g1', later, NOW + 5_000, 60_000)).toEqual({ state: 'idle' });
  });

  it('has a plain sentence for every failure except a cancelled request', () => {
    for (const kind of ['offline', 'timeout', 'auth', 'rate_limited', 'server', 'bad_request', 'refused', 'invalid'] as const) expect(failureLine(kind)).not.toBe('');
    expect(failureLine('cancelled')).toBe('');
  });
});

describe('what the person is shown before sending', () => {
  const m = goal({ deadline: fromWall(2026, 11, 24, 18, 0, TZ) });
  const project = { id: 'p', name: 'Parabolic OS', goal: 'Ship the MVP' };

  it('shows every field of the brief, with dates exactly as sent', () => {
    const brief = outbound({ milestone: m, project, now: NOW, timeZone: TZ, shares: { projectName: true, notes: true }, notesText: 'Keep it short' });
    const rows = briefRows(brief);
    const shown = rows.map(r => r.value).join('\n');
    // `briefFields` is what the request sends and the audit log names.
    expect(briefFields(brief)).toEqual(['goal', 'doneWhen', 'today', 'deadline', 'projectName', 'notes']);
    for (const field of briefFields(brief)) expect(shown, field).toContain(brief[field as keyof GoalBrief]);
    expect(rows.find(r => r.label === 'Dates')?.value).toBe('Today 2026-11-10, due 2026-11-24');
  });

  it('leaves the objective out unless it is included', () => {
    const brief = outbound({ milestone: m, project, now: NOW, timeZone: TZ, shares: { projectName: false, notes: false } });
    expect(briefRows(brief).map(r => r.label)).toEqual(['Goal', 'Done when', 'Dates']);
  });
});

describe('the new-goal form', () => {
  it('needs a name, a “done when” and an objective', () => {
    expect(goalProblem({ title: ' ', doneWhen: 'x', projectId: 'p' })).toBe('Give the goal a name.');
    expect(goalProblem({ title: 'x', doneWhen: '', projectId: 'p' })).toBe('Say how you’ll know it’s done.');
    expect(goalProblem({ title: 'x', doneWhen: 'y', projectId: '' })).toBe('Pick an objective.');
    expect(goalProblem({ title: 'x', doneWhen: 'y', projectId: 'p' })).toBeNull();
  });

  it('puts a deadline at 18:00 local on its day, across the change to winter time', () => {
    // Europe/Rome leaves summer time on 25 Oct 2026: a week from 20 Oct is 7 local days, not 168 hours.
    const before = fromWall(2026, 10, 20, 9, 0, TZ);
    const week = goalDeadlines(before, TZ).find(d => d.key === 'week')?.at;
    expect(week).toBe(fromWall(2026, 10, 27, 18, 0, TZ));
    expect(formatHM(week ?? 0, TZ)).toBe('18:00');
    expect(goalDeadlines(before, TZ).find(d => d.key === 'none')?.at).toBeUndefined();
  });
});

describe('the plan to approve', () => {
  it('numbers the tasks, names what each waits on, and shows the estimate as it would be planned', () => {
    const candidates = DEMO_DRAFT.tasks.map((d, i) => task(`c${i}`, { estimateMin: d.estimateMin + 5 }));
    const rows = planRows(proposal(), candidates);
    expect(rows.map(r => r.n)).toEqual([1, 2, 3, 4, 5]);
    expect(rows[1]).toMatchObject({ key: 'gaps', title: 'List what is missing today', estimateMin: 20, draftEstimateMin: 15, after: [1] });
    expect(rows.every(r => r.reason && r.doneWhen)).toBe(true);
    expect(afterWords([])).toBe('');
    expect(afterWords([1])).toBe('After task 1.');
    expect(afterWords([1, 2, 4])).toBe('After tasks 1, 2 and 4.');
  });

  const deadline = fromWall(2026, 11, 24, 18, 0, TZ);
  const at = (d: number, h: number) => fromWall(2026, 11, d, h, 0, TZ);
  const preview = (over: Partial<PlanPreview>): PlanPreview => ({
    totalMin: 200, horizonDays: 14, unplaced: [], fitsBeforeDeadline: true,
    placed: [{ taskId: 'a', start: at(10, 14), end: at(10, 15) }, { taskId: 'b', start: at(16, 10), end: at(16, 11) }], ...over,
  });

  it('says it fits, with where the first and last tasks land', () => {
    expect(planFit(preview({}), 2, deadline, NOW, TZ)).toEqual({ tone: 'ok', lead: 'Fits before Tue 24 Nov.', rest: 'The first task lands today at 14:00, the last on Mon 16 Nov.' });
  });

  it('warns when it does not fit, naming what has no room', () => {
    expect(planFit(preview({ fitsBeforeDeadline: false, unplaced: ['c'] }), 3, deadline, NOW, TZ)).toMatchObject({ tone: 'warn', lead: 'Doesn’t fit before Tue 24 Nov.', rest: '1 of 3 tasks have no room in the next 14 days.' });
    expect(planFit(preview({ fitsBeforeDeadline: false, placed: [{ taskId: 'a', start: at(25, 10), end: at(25, 11) }] }), 1, deadline, NOW, TZ).rest).toBe('The last task would end on Wed 25 Nov.');
  });

  it('describes a goal without a deadline by what fits in the days ahead', () => {
    expect(planFit(preview({ fitsBeforeDeadline: null }), 2, undefined, NOW, TZ)).toMatchObject({ tone: 'plain', lead: 'All 2 fit in the next 14 days.' });
    expect(planFit(preview({ fitsBeforeDeadline: null, placed: [] }), 2, undefined, NOW, TZ)).toMatchObject({ tone: 'warn', lead: 'No room in the next 14 days.' });
  });

  it('writes days as weekday, day and month', () => {
    expect(dayLabel(deadline, TZ)).toBe('Tue 24 Nov');
  });
});

describe('the demo assistant', () => {
  const st = () => useStore.getState();
  beforeEach(() => { st().reset(); useStore.setState({ toast: null }); });

  it('is the only connection, and only in demo mode', () => {
    expect(planConnection(false)).toBeNull();
    expect(planConnection(true)).toMatchObject({ consented: true, name: 'the demo assistant' });
  });

  it('returns a plan that passes the same checks as a real reply', () => {
    expect(validateDraft(JSON.parse(JSON.stringify(DEMO_DRAFT)))).toMatchObject({ ok: true });
  });

  it('gives way to Cancel without answering', async () => {
    const stop = new AbortController();
    const pending = demoProvider(5_000).complete({ job: 'plan.decompose', system: '', user: '', schema: {}, maxOutputTokens: 1, effort: 'low' }, 'demo', stop.signal);
    stop.abort();
    await expect(pending).resolves.toEqual({ status: 'failed', kind: 'cancelled' });
  });

  it('walks the whole flow: a goal, one request, a plan that waits, approval, and a goal that asks to be confirmed', async () => {
    const connection = { ...planConnection(true)!, provider: demoProvider(0) }; // a connection always exists in demo mode
    const id = st().addMilestone({ title: 'Publish the launch post', doneWhen: 'The post is live', projectId: st().projects[0]?.id ?? '', deadline: st().now + 14 * DAY, importance: 65 });
    const before = st().tasks;

    const first = startPlan(id, connection, { projectName: false });
    expect(startPlan(id, connection, { projectName: false })).toBe(first); // a second tap joins the request in flight
    expect(goalRun(id, st().agentEvents, st().now, 60_000).state).toBe('waiting');
    expect((await first).status).toBe('proposed');
    expect(st().agentEvents.filter(e => e.type === 'run.started')).toHaveLength(1);
    expect(st().tasks).toBe(before);

    const tz = st().settings.timeZone;
    const summary = () => goalSummary(st().milestones[0]!, st().tasks, st().planProposals, st().now, tz); // the goal was just added
    expect(summary().state).toBe('plan_waiting');
    expect(goalsNeedingYou(st(), st().now, tz)).toHaveLength(1);

    st().decidePlanProposal(summary().pending?.id ?? '', 'approved');
    expect(summary()).toMatchObject({ state: 'in_progress', total: 5, done: 0 });
    for (const t of st().tasks.filter(x => x.milestoneId === id)) st().completeWithCriterion(t.id);
    expect(summary().state).toBe('to_confirm');
    expect(st().milestones[0]?.status).toBe('open');
    st().achieveMilestone(id);
    expect(summary()).toMatchObject({ state: 'achieved', needsYou: false });
  });

  it('records a cancelled request as cancelled and adds no plan', async () => {
    const connection = { ...planConnection(true)!, provider: demoProvider(5_000) }; // a connection always exists in demo mode
    const id = st().addMilestone({ title: 'Goal', doneWhen: 'Done', projectId: st().projects[0]?.id ?? '', importance: 50 });
    const pending = startPlan(id, connection, { projectName: false });
    cancelPlan(id);
    expect(await pending).toEqual({ status: 'failed', kind: 'cancelled' });
    expect(st().planProposals).toEqual([]);
    expect(goalRun(id, st().agentEvents, st().now + MINUTE, 60_000)).toEqual({ state: 'failed', kind: 'cancelled' });
  });
});
