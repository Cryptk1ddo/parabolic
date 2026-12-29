import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { scriptedProvider, type ModelResult, type Route } from '@parabolic/agent';
import { createCapacityModel, rankNow, type EngineInput } from '@parabolic/scheduler';
import { HOUR, MINUTE, type FixedEvent, type FocusSession, type Task } from '@parabolic/shared';
import { REPO_ROOT } from '../../../packages/scheduler/test/research/register';
import { milestonesToConfirm } from '../src/state/agent';
import { proposalPreview } from '../src/state/agent-preview';
import { buildExport } from '../src/state/export';
import { parseImport, type ImportData } from '../src/state/import';
import { useStore } from '../src/state/store';

const SENTINEL_EVENT = 'SENTINEL-EVENT-TITLE dentist with Dr Quill';
const SENTINEL_NOTE = 'SENTINEL-CHECKIN-NOTE slept badly after the argument';
const SENTINEL_GOAL = 'Launch the newsletter';
const route: Route = { provider: 'scripted', model: 'asked-model', effort: 'low', maxOutputTokens: 2000, timeoutMs: 30_000 };
const prices = { 'reported-model': { input: 3, output: 15 } };

const task = (key: string, dependsOn: string[] = []) => ({
  key, title: `Task ${key}`, kind: 'creative', demand: 'medium', estimateMin: 30, dependsOn,
  firstStep: `Open ${key}`, doneWhen: `${key} is finished`, reason: `Moves the launch forward with ${key}`,
});
const draft = { summary: 'Plan', questions: [], tasks: [task('a'), task('b', ['a']), task('c')] };
const reply = (obj: unknown): ModelResult => ({ status: 'ok', text: JSON.stringify(obj), usage: { inputTokens: 900, outputTokens: 300 }, model: 'reported-model' });
const invalid = () => reply({ ...draft, tasks: [{ ...task('a'), estimateMin: 33 }] });

const st = () => useStore.getState();
const deps = (provider: ReturnType<typeof scriptedProvider>, over: Record<string, unknown> = {}) => ({
  provider, route, pricePerMTok: prices, consented: true, shares: { projectName: false, notes: false }, signal: new AbortController().signal, ...over,
});
const types = () => st().agentEvents.map(e => e.type);
const addGoal = () => st().addMilestone({ title: SENTINEL_GOAL, doneWhen: 'Issue one is sent', projectId: 'polymath', deadline: st().now + 9 * 24 * HOUR, importance: 80 });

function engineInput(): EngineInput {
  const s = st();
  return {
    now: s.now, settings: s.settings, tasks: s.tasks, events: s.events, lastProjectId: s.lastProjectId,
    capacity: createCapacityModel({ samples: s.samples, reports: s.reports, events: s.events, settings: s.settings, asOf: s.now }),
    projectName: id => s.projects.find(p => p.id === id)?.name,
  };
}

beforeEach(() => {
  st().reset();
  // The demo world has health samples, check-ins, calendar events; add recognisable text where the types allow it.
  const at = st().now;
  const event: FixedEvent = { id: 'sentinel-ev', title: SENTINEL_EVENT, start: at + 4 * 60 * MINUTE, end: at + 5 * 60 * MINUTE, source: 'parabolic', kind: 'personal' } as FixedEvent;
  useStore.setState({
    events: [...st().events, event],
    reports: [...st().reports, { id: 'sentinel-report', recordedAt: at - MINUTE, energy: 40, notes: SENTINEL_NOTE }],
    estimateDays: [{ id: '2026-01-01', date: '2026-01-01', day: 1, readiness: 55, estimateAt10: 57, plannedCount: 2 }],
    toast: null,
  });
});

describe('the agent slice, end to end', () => {
  it('goes from a goal to an achieved goal, changes the plan only on approval, and sends nothing but the brief', async () => {
    const provider = scriptedProvider([invalid(), reply(draft)]);
    const before = st().tasks;
    const goalId = addGoal();
    expect(goalId).not.toBe('');
    expect(st().milestones[0]).toMatchObject({ title: SENTINEL_GOAL, status: 'open', importance: 80 });

    const out = await st().requestPlan(goalId, deps(provider));
    expect(out.status).toBe('proposed');
    expect(provider.calls).toHaveLength(2);
    expect(st().planProposals).toHaveLength(1);
    expect(st().tasks).toBe(before);

    // The preview places the tasks and never overlaps a fixed event.
    const proposal = st().planProposals[0]!;
    const milestone = st().milestones[0]!;
    const input = engineInput();
    const preview = proposalPreview(proposal, milestone, st().bias, input, st().now);
    expect(preview.placed.length).toBe(3);
    const fixed = st().events.filter(e => !e.allDay);
    for (const p of preview.placed) {
      for (const e of fixed) expect(p.start < e.end && e.start < p.end, `${p.taskId} overlaps ${e.id}`).toBe(false);
    }

    // Approval adds exactly three tasks.
    st().decidePlanProposal(proposal.id, 'approved');
    const added = st().tasks.filter(t => !before.includes(t));
    expect(added).toHaveLength(3);
    expect(st().tasks).toHaveLength(before.length + 3);
    for (const t of added) {
      expect(t.contribution).toBeTruthy();
      expect(t.milestoneId).toBe(goalId);
      expect(t.proposalId).toBe(proposal.id);
      expect(t.scheduledAt).toBeUndefined();
    }
    const [a, b, c] = ['a', 'b', 'c'].map(k => added.find(t => t.id.endsWith(`~${k}`))!) as [Task, Task, Task];
    expect(b.dependsOn).toEqual([a.id]);

    // The engine ranks one of them with a reason, and not the dependent one before its blocker is done.
    const ranking = rankNow(engineInput());
    const ours = new Set(added.map(t => t.id));
    const first = ranking.ranked.find(r => ours.has(r.task.id));
    expect(first).toBeDefined();
    expect(first!.reason.length).toBeGreaterThan(0);
    expect(ranking.ranked.some(r => r.task.id === b.id)).toBe(false);

    // Criterion, session, plain completion.
    st().completeWithCriterion(a.id);
    expect(st().tasks.find(t => t.id === a.id)).toMatchObject({ status: 'done', verification: { method: 'criterion', criterion: 'a is finished' } });
    const session: FocusSession = { id: 'sess-b', taskId: b.id, startedAt: st().now - 30 * MINUTE, endedAt: st().now, plannedMin: 30, activeMin: 30, interruptions: 0, outcome: 'done' };
    st().finishSession(session);
    expect(st().tasks.find(t => t.id === b.id)).toMatchObject({ status: 'done', verification: { method: 'session', sessionId: 'sess-b' } });
    expect(milestonesToConfirm(st())).toEqual([]);
    st().complete(c.id);
    expect(st().tasks.find(t => t.id === c.id)?.verification).toBeUndefined();
    expect(milestonesToConfirm(st()).map(m => m.id)).toEqual([goalId]);

    st().achieveMilestone(goalId);
    expect(st().milestones[0]).toMatchObject({ status: 'achieved' });
    expect(st().milestones[0]?.achievedAt).toBe(st().now);
    expect(milestonesToConfirm(st())).toEqual([]);

    expect(types()).toEqual([
      'run.started', 'run.reply', 'run.reply', 'plan.proposed', 'plan.decided', 'task.verified', 'task.verified', 'milestone.achieved',
    ]);

    // Leak check over everything sent.
    const sent = JSON.stringify(provider.calls);
    expect(sent).toContain(SENTINEL_GOAL);
    for (const needle of [SENTINEL_EVENT, SENTINEL_NOTE, 'SENTINEL-', ...st().samples.map(x => x.id), ...st().events.map(e => e.title), ...st().reports.flatMap(r => (r.notes ? [r.notes] : []))]) {
      expect(sent, needle).not.toContain(needle);
    }
    for (const c2 of provider.calls) {
      const keys = Object.keys(JSON.parse(c2.req.user) as Record<string, unknown>);
      for (const k of keys) expect(['goal', 'doneWhen', 'today', 'deadline', 'projectName', 'notes']).toContain(k);
    }
    // The audit log never holds goal text.
    expect(JSON.stringify(st().agentEvents)).not.toContain(SENTINEL_GOAL);
  });
});

describe('refusal paths', () => {
  const proposeOne = async () => {
    const provider = scriptedProvider([reply(draft)]);
    const goalId = addGoal();
    await st().requestPlan(goalId, deps(provider));
    return { goalId, proposal: st().planProposals[0]! };
  };

  it('adds nothing when the plan is declined', async () => {
    const { proposal } = await proposeOne();
    const before = st().tasks;
    st().decidePlanProposal(proposal.id, 'declined');
    expect(st().tasks).toBe(before);
    expect(st().planProposals[0]?.decision).toBe('declined');
    expect(st().toast?.message).toBe('Plan declined');
  });

  it('restores the identical plan and the undecided proposal on undo', async () => {
    const { proposal } = await proposeOne();
    const before = st().tasks;
    st().decidePlanProposal(proposal.id, 'approved');
    expect(st().toast?.message).toBe('Added 3 tasks');
    st().toast?.undo?.();
    expect(st().tasks).toBe(before);
    expect(st().planProposals[0]).toBe(proposal);
    expect(st().planProposals[0]?.decision).toBeUndefined();
    const decided = st().agentEvents.filter(e => e.type === 'plan.decided').map(e => (e.type === 'plan.decided' ? e.decision : ''));
    expect(decided).toEqual(['approved', 'undone']);
  });

  it('lets the person edit a plan that waits for them: only the proposal changes, and approval adds what is left', async () => {
    const { proposal } = await proposeOne();
    const before = st().tasks;
    const events = st().agentEvents;
    expect(st().editPlanProposal(proposal.id, { type: 'remove', key: 'b' })).toBe(true);
    expect(st().editPlanProposal(proposal.id, { type: 'retitle', key: 'a', title: ' My own words ' })).toBe(true);
    expect(st().editPlanProposal(proposal.id, { type: 'estimate', key: 'c', estimateMin: 30 })).toBe(true);
    // Nothing but the proposal has changed: no task, no event.
    expect(st().tasks).toBe(before);
    expect(st().agentEvents).toBe(events);
    expect(st().planProposals[0]?.draft.tasks.map(t => t.key)).toEqual(['a', 'c']);

    st().decidePlanProposal(proposal.id, 'approved');
    const added = st().tasks.filter(t => !before.includes(t));
    expect(added.map(t => t.title)).toEqual(['My own words', added[1]?.title]);
    expect(added).toHaveLength(2);
    expect(added[1]?.baseEstimateMin).toBe(30);
    expect(added.every(t => t.dependsOn.every(d => added.some(x => x.id === d)))).toBe(true);
    // Undo returns to the edited plan, still waiting.
    st().toast?.undo?.();
    expect(st().tasks).toBe(before);
    expect(st().planProposals[0]?.draft.tasks.map(t => t.key)).toEqual(['a', 'c']);
    expect(st().planProposals[0]?.decision).toBeUndefined();
  });

  it('refuses an edit that is not allowed, and any edit once the plan is decided', async () => {
    const { proposal } = await proposeOne();
    expect(st().editPlanProposal(proposal.id, { type: 'estimate', key: 'a', estimateMin: 7 })).toBe(false);
    expect(st().editPlanProposal(proposal.id, { type: 'retitle', key: 'a', title: '' })).toBe(false);
    expect(st().editPlanProposal('nope', { type: 'remove', key: 'a' })).toBe(false);
    expect(st().planProposals[0]).toBe(proposal);
    st().decidePlanProposal(proposal.id, 'declined');
    const decided = st().planProposals[0];
    expect(st().editPlanProposal(proposal.id, { type: 'remove', key: 'a' })).toBe(false);
    expect(st().planProposals[0]).toBe(decided);
  });

  it('says "Added 1 task" for a single task', async () => {
    const provider = scriptedProvider([reply({ ...draft, tasks: [task('a')] })]);
    const goalId = addGoal();
    await st().requestPlan(goalId, deps(provider));
    st().decidePlanProposal(st().planProposals[0]!.id, 'approved');
    expect(st().toast?.message).toBe('Added 1 task');
  });

  it('adds no proposal and no task when a run fails', async () => {
    for (const replies of [
      [{ status: 'failed', kind: 'offline' }],
      [{ status: 'refused' }],
      [invalid(), invalid()],
    ] as ModelResult[][]) {
      st().reset();
      const before = st().tasks;
      const goalId = addGoal();
      const out = await st().requestPlan(goalId, deps(scriptedProvider(replies)));
      expect(out.status).toBe('failed');
      expect(st().planProposals).toEqual([]);
      expect(st().tasks).toBe(before);
      expect(types().at(-1)).toBe('run.failed');
    }
  });

  it('makes no provider call and writes no event without consent', async () => {
    const provider = scriptedProvider([reply(draft)]);
    const goalId = addGoal();
    const out = await st().requestPlan(goalId, deps(provider, { consented: false }));
    expect(out).toEqual({ status: 'blocked', reason: 'needs_consent' });
    expect(provider.calls).toHaveLength(0);
    expect(st().agentEvents).toEqual([]);
    expect(st().planProposals).toEqual([]);
  });

  it('does not plan a goal that does not exist or is not open', async () => {
    const provider = scriptedProvider([reply(draft)]);
    expect(await st().requestPlan('nope', deps(provider))).toEqual({ status: 'failed', kind: 'bad_request' });
    const goalId = addGoal();
    st().achieveMilestone(goalId);
    expect(await st().requestPlan(goalId, deps(provider))).toEqual({ status: 'failed', kind: 'bad_request' });
    expect(provider.calls).toHaveLength(0);
  });

  it('keeps a task open when the criterion is not confirmed, and offers no other path that records one', async () => {
    const { proposal } = await proposeOne();
    st().decidePlanProposal(proposal.id, 'approved');
    const a = st().tasks.find(t => t.id.endsWith('~a'))!;
    // "Not yet" means completeWithCriterion is simply never called.
    expect(st().tasks.find(t => t.id === a.id)?.status).toBe('todo');
    expect(st().tasks.find(t => t.id === a.id)?.verification).toBeUndefined();
    const recorders = Object.entries(st()).filter(([, v]) => typeof v === 'function').map(([k]) => k).filter(k => /verif|criterion/i.test(k));
    expect(recorders).toEqual(['completeWithCriterion']);
    // A task without a criterion is not verified by it either.
    const plain = st().tasks.find(t => t.doneWhen === undefined && t.status === 'todo')!;
    st().completeWithCriterion(plain.id);
    expect(st().tasks.find(t => t.id === plain.id)?.status).toBe('todo');
  });

  it('adds nothing when the same proposal is approved twice, or an unknown one is decided', async () => {
    const { proposal } = await proposeOne();
    st().decidePlanProposal(proposal.id, 'approved');
    const after = st().tasks;
    const events = st().agentEvents;
    st().decidePlanProposal(proposal.id, 'approved');
    expect(st().tasks).toBe(after);
    st().decidePlanProposal('plan-unknown', 'approved');
    expect(st().tasks).toBe(after);
    expect(st().agentEvents).toBe(events);
  });

  it('ignores an empty goal title', () => {
    expect(st().addMilestone({ title: '   ', doneWhen: 'x', projectId: 'polymath', importance: 50 })).toBe('');
    expect(st().milestones).toEqual([]);
  });

  it('records no verification for an ordinary completion', () => {
    const t = st().tasks.find(x => x.status === 'todo' && x.doneWhen === undefined)!;
    st().complete(t.id);
    const done = st().tasks.find(x => x.id === t.id)!;
    expect(done.status).toBe('done');
    expect(done.verification).toBeUndefined();
    expect(st().agentEvents).toEqual([]);
  });

  it('tracks monthly spend from replies, stops at the monthly limit, and lets an explicit override or new month proceed (PAR-140)', async () => {
    const goalId = addGoal();
    st().setAssistantMonthlyLimit(0.01);
    const first = scriptedProvider([reply(draft)]);
    expect((await st().requestPlan(goalId, deps(first))).status).toBe('proposed');
    expect(first.calls).toHaveLength(1);

    // One reply at 900 input + 300 output on { input: 3, output: 15 } costs $0.0072 (< $0.01). A second pushes over $0.01.
    const second = scriptedProvider([reply(draft)]);
    expect((await st().requestPlan(goalId, deps(second))).status).toBe('proposed');
    expect(second.calls).toHaveLength(1);

    // Now spent ($0.0144) >= limit ($0.01): blocked before any provider call.
    const blocked = scriptedProvider([reply(draft)]);
    expect(await st().requestPlan(goalId, deps(blocked))).toEqual({ status: 'blocked', reason: 'over_limit' });
    expect(blocked.calls).toHaveLength(0);

    // Explicit one-run approval ("Ask anyway") goes through without changing the limit.
    const override = scriptedProvider([reply(draft)]);
    expect((await st().requestPlan(goalId, deps(override, { allowOverLimit: true }))).status).toBe('proposed');
    expect(override.calls).toHaveLength(1);
    expect(st().assistantMonthlyLimitUsd).toBe(0.01);

    // Invalid limits are ignored; turning the limit off or raising it unblocks requests.
    st().setAssistantMonthlyLimit(0);
    st().setAssistantMonthlyLimit(-5);
    st().setAssistantMonthlyLimit(Number.NaN);
    expect(st().assistantMonthlyLimitUsd).toBe(0.01);
    st().setAssistantMonthlyLimit(null);
    const unblocked = scriptedProvider([reply(draft)]);
    expect((await st().requestPlan(goalId, deps(unblocked))).status).toBe('proposed');
    expect(unblocked.calls).toHaveLength(1);

    // Restore default so later tests start cleanly.
    st().setAssistantMonthlyLimit(5);
  });
});

describe('editing, dropping and reopening a goal (PAR-158)', () => {
  const edit = (over: Record<string, unknown> = {}) => ({ title: SENTINEL_GOAL, doneWhen: 'Issue one is sent', deadline: st().milestones[0]!.deadline ?? null, importance: 80, ...over });
  const propose = async () => {
    const goalId = addGoal();
    await st().requestPlan(goalId, deps(scriptedProvider([reply(draft)])));
    return { goalId, proposal: st().planProposals[0]! };
  };
  /** A provider that answers only when the test says so, and ignores Cancel. */
  const held = () => {
    let answer: (r: ModelResult) => void = () => undefined;
    const provider = { ...scriptedProvider([]), complete: () => new Promise<ModelResult>(r => { answer = r; }) };
    return { provider, answer: () => answer(reply(draft)) };
  };

  it('changes the four fields, trims text, leaves every task alone, and Undo restores the same goal', () => {
    const id = addGoal();
    const goal = st().milestones[0]!;
    const tasks = st().tasks;
    const due = st().now + 20 * 24 * HOUR;
    expect(st().editMilestone(id, { title: '  New name ', doneWhen: ' New test ', deadline: due, importance: 40 })).toBeNull();
    expect(st().milestones[0]).toMatchObject({ title: 'New name', doneWhen: 'New test', deadline: due, importance: 40, status: 'open' });
    expect(st().tasks).toBe(tasks);
    expect(st().toast?.message).toBe('Changes saved');
    st().toast?.undo?.();
    expect(st().milestones[0]).toBe(goal);

    expect(st().editMilestone(id, edit({ deadline: null }))).toBeNull();
    expect(st().milestones[0]).not.toHaveProperty('deadline');
  });

  it('keeps a goal added after the edit when the edit is undone', () => {
    const id = addGoal();
    st().editMilestone(id, edit({ title: 'New name' }));
    const undo = st().toast?.undo;
    const other = addGoal();
    undo?.();
    expect(st().milestones.map(m => [m.id, m.title])).toEqual([[id, SENTINEL_GOAL], [other, SENTINEL_GOAL]]);
  });

  it('refuses an empty name or “Done when” and changes nothing', () => {
    const id = addGoal();
    const goals = st().milestones;
    expect(st().editMilestone(id, edit({ title: '  ' }))).toBe('Give the goal a name.');
    expect(st().editMilestone(id, edit({ doneWhen: '' }))).toBe('Say how you’ll know it’s done.');
    expect(st().milestones).toBe(goals);
  });

  it('locks the name and “Done when” while a plan waits, but not the date or importance', async () => {
    const { goalId } = await propose();
    const goals = st().milestones;
    expect(st().editMilestone(goalId, edit({ title: 'Other' }))).toBe('Decide on the waiting plan first.');
    expect(st().editMilestone(goalId, edit({ doneWhen: 'Other' }))).toBe('Decide on the waiting plan first.');
    expect(st().milestones).toBe(goals);
    expect(st().editMilestone(goalId, edit({ deadline: null, importance: 40 }))).toBeNull();
    expect(st().milestones[0]).toMatchObject({ importance: 40 });
  });

  it('locks them while a request runs, and frees them when it ends', async () => {
    const id = addGoal();
    const { provider, answer } = held();
    const request = st().requestPlan(id, deps(provider));
    expect(st().editMilestone(id, edit({ title: 'Other' }))).toBe('Cancel the plan request first.');
    expect(st().editMilestone(id, edit({ importance: 40 }))).toBeNull();
    answer();
    await request;
    st().decidePlanProposal(st().planProposals[0]!.id, 'declined');
    expect(st().editMilestone(id, edit({ title: 'Other' }))).toBeNull();
  });

  it('does not undo a new name once a plan is waiting for it', async () => {
    const id = addGoal();
    st().editMilestone(id, edit({ title: 'New name' }));
    const undo = st().toast?.undo;
    await st().requestPlan(id, deps(scriptedProvider([reply(draft)])));
    undo?.();
    expect(st().milestones[0]?.title).toBe('New name');
    expect(st().toast?.message).toBe('Not undone. Decide on the waiting plan first.');
  });

  it('drops a goal: declines the waiting plan, logs it, and leaves the tasks alone', async () => {
    const { goalId, proposal } = await propose();
    const tasks = st().tasks;
    st().dropMilestone(goalId);
    expect(st().milestones[0]?.status).toBe('dropped');
    expect(st().planProposals[0]).toMatchObject({ id: proposal.id, decision: 'declined', decidedAt: st().now });
    expect(st().agentEvents.at(-1)).toMatchObject({ type: 'plan.decided', proposalId: proposal.id, decision: 'declined' });
    expect(st().tasks).toBe(tasks);
    expect(st().toast?.message).toBe(`Dropped · ${SENTINEL_GOAL}`);
  });

  it('says the tasks stay on the list when the goal has some', async () => {
    const { goalId, proposal } = await propose();
    st().decidePlanProposal(proposal.id, 'approved');
    const tasks = st().tasks;
    st().dropMilestone(goalId);
    expect(st().toast?.message).toBe(`Dropped · ${SENTINEL_GOAL}. Its tasks stay on your list.`);
    expect(st().tasks).toBe(tasks);
  });

  it('restores the goal and its plan on Undo, and keeps what changed afterwards', async () => {
    const { goalId, proposal } = await propose();
    const goal = st().milestones[0]!;
    st().dropMilestone(goalId);
    const undo = st().toast?.undo;
    const added: Task = { ...st().tasks[0]!, id: 'added-later' };
    useStore.setState({ tasks: [...st().tasks, added] });
    const other = addGoal();
    undo?.();
    expect(st().milestones[0]).toBe(goal);
    expect(st().milestones[1]?.id).toBe(other);
    expect(st().planProposals[0]).toBe(proposal);
    expect(st().tasks.at(-1)).toBe(added);
    expect(st().agentEvents.at(-1)).toMatchObject({ type: 'plan.decided', proposalId: proposal.id, decision: 'undone' });
  });

  it('adds no proposal for a request that resolves after its goal was dropped', async () => {
    const id = addGoal();
    const { provider, answer } = held();
    const request = st().requestPlan(id, deps(provider));
    st().dropMilestone(id);
    answer();
    expect(await request).toEqual({ status: 'failed', kind: 'cancelled' });
    expect(st().planProposals).toEqual([]);
    expect(types()).toEqual(['run.started', 'run.reply', 'run.failed']);
  });

  it('adds no proposal for a request that resolves after its goal was met', async () => {
    const id = addGoal();
    const { provider, answer } = held();
    const request = st().requestPlan(id, deps(provider));
    st().achieveMilestone(id);
    answer();
    expect(await request).toEqual({ status: 'failed', kind: 'cancelled' });
    expect(st().planProposals).toEqual([]);
  });

  it('adds none for a request that resolves after everything was deleted or a backup was imported', async () => {
    for (const replace of [() => st().wipe(), (b: ImportData) => st().restoreBackup(b)]) {
      useStore.setState({ demo: false, storage: 'encrypted' });
      const parsed = parseImport(JSON.stringify(buildExport(st(), st().now, 'Europe/Rome')));
      if (!parsed.ok) throw new Error(parsed.problem);
      const backup = parsed.data;
      const { provider, answer } = held();
      const request = st().requestPlan(addGoal(), deps(provider));
      replace(backup);
      answer();
      expect(await request).toEqual({ status: 'failed', kind: 'cancelled' });
      expect(st().planProposals).toEqual([]);
      st().reset();
    }
  });

  it('adds none even when the drop was undone before the reply', async () => {
    const id = addGoal();
    const { provider, answer } = held();
    const request = st().requestPlan(id, deps(provider));
    st().dropMilestone(id);
    st().toast?.undo?.();
    answer();
    expect(await request).toEqual({ status: 'failed', kind: 'cancelled' });
    expect(st().planProposals).toEqual([]);
  });

  it('reopens only a dropped goal, and leaves an achieved one as it is', () => {
    const id = addGoal();
    const open = st().milestones;
    st().reopenMilestone(id);
    expect(st().milestones).toBe(open);
    st().dropMilestone(id);
    st().reopenMilestone(id);
    expect(st().milestones[0]?.status).toBe('open');

    st().achieveMilestone(id);
    const met = st().milestones;
    st().dropMilestone(id);
    st().reopenMilestone(id);
    expect(st().editMilestone(id, edit({ title: 'Other' }))).toBe('Only an open goal can be changed.');
    expect(st().milestones).toBe(met);
  });
});

describe('the agent state file', () => {
  it('does not read health, check-in, calendar, capacity or estimate data', () => {
    const code = readFileSync(`${REPO_ROOT}apps/mobile/src/state/agent.ts`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(code).not.toMatch(/samples|reports|estimateDays|capacity|HealthSample|SubjectiveReport|EngineInput/);
    expect(code).not.toMatch(/(?<![A-Za-z])events\s*[:.]/);
    expect(code).not.toMatch(/from '\.\.?\/(health|calendar)|insights/);
  });
});

