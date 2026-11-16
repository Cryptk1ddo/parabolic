import { describe, expect, it } from 'vitest';
import { NEUTRAL_BIAS } from '@parabolic/scheduler';
import type { Milestone, PlanProposal, Task } from '@parabolic/shared';
import { decidePlan, toTasks, undoPlan } from '../src';

const AT = Date.UTC(2026, 9, 20, 10);
const milestone: Milestone = { id: 'm1', projectId: 'proj', title: 'Ship', doneWhen: 'Live', deadline: Date.UTC(2026, 10, 5), importance: 80, status: 'open', createdAt: AT - 1000 };
const dt = (key: string, over: Record<string, unknown> = {}) => ({
  key, title: `Task ${key}`, kind: 'deep' as const, demand: 'medium' as const, estimateMin: 45, dependsOn: [] as string[],
  firstStep: `Start ${key}`, doneWhen: `${key} is done`, reason: `Because ${key} matters`, ...over,
});
const proposal = (): PlanProposal => ({
  id: 'plan-run1', milestoneId: 'm1', createdAt: AT, source: { provider: 'scripted', model: 'test' },
  draft: { summary: 's', tasks: [dt('t1'), dt('t2', { dependsOn: ['t1'], kind: 'admin', estimateMin: 20 }), dt('t3', { dependsOn: ['t1', 't2'] })], questions: [] }, taskIds: [],
});
const existing = (): Task[] => [{
  id: 'old', title: 'Old', projectId: 'proj', importance: 10, urgency: 10, estimateMin: 30, baseEstimateMin: 30, demand: 'low', kind: 'admin',
  dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: 1, updatedAt: 1,
}];
const ctx = { milestone, bias: NEUTRAL_BIAS, at: AT + 5 };
const deepFreeze = <T,>(o: T): T => { if (typeof o === 'object' && o) { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };

describe('toTasks', () => {
  const tasks = toTasks(proposal(), milestone, NEUTRAL_BIAS, AT);

  it('gives deterministic ids and maps dependencies to them', () => {
    expect(tasks.map(t => t.id)).toEqual(['plan-run1~t1', 'plan-run1~t2', 'plan-run1~t3']);
    expect(tasks[2]?.dependsOn).toEqual(['plan-run1~t1', 'plan-run1~t2']);
    expect(toTasks(proposal(), milestone, NEUTRAL_BIAS, AT)).toEqual(tasks);
  });

  it('copies reason, first step and done-when, and takes importance, deadline and project from the milestone', () => {
    const t = tasks[0]!;
    expect(t.contribution).toBe('Because t1 matters');
    expect(t.firstStep).toBe('Start t1');
    expect(t.doneWhen).toBe('t1 is done');
    expect(t.importance).toBe(80);
    expect(t.deadline).toBe(milestone.deadline);
    expect(t.projectId).toBe('proj');
    expect(t.milestoneId).toBe('m1');
    expect(t.proposalId).toBe('plan-run1');
    expect(t.title).toBe('Task t1');
  });

  it('leaves tasks unscheduled and open, with the defaults a new task gets', () => {
    for (const t of tasks) {
      expect(t.scheduledAt).toBeUndefined();
      expect('scheduledAt' in t).toBe(false);
      expect(t.status).toBe('todo');
      expect(t.steps).toEqual([]);
      expect(t.skipCount).toBe(0);
      expect(t.createdAt).toBe(AT);
      expect(t.updatedAt).toBe(AT);
      expect(t.urgency).toBe(60);
    }
    expect(toTasks(proposal(), { ...milestone, deadline: undefined }, NEUTRAL_BIAS, AT)[0]).not.toHaveProperty('deadline');
    expect(toTasks(proposal(), { ...milestone, deadline: undefined }, NEUTRAL_BIAS, AT)[0]?.urgency).toBe(40);
  });

  it('keeps the draft estimate as the base and applies the kind bias, rounded to 5', () => {
    const biased = toTasks(proposal(), milestone, { ...NEUTRAL_BIAS, deep: 1.25, admin: 0.7 }, AT);
    expect(biased.map(t => t.baseEstimateMin)).toEqual([45, 20, 45]);
    expect(biased.map(t => t.estimateMin)).toEqual([55, 15, 55]); // 56.25 -> 55, 14 -> 15
    expect(tasks.map(t => t.estimateMin)).toEqual([45, 20, 45]);
  });
});

describe('decidePlan', () => {
  it('adds exactly the proposal tasks when approved, and records the decision', () => {
    const before = existing();
    const r = decidePlan(proposal(), 'approved', before, ctx);
    expect(r.tasks.slice(0, 1)).toEqual(before);
    expect(r.tasks.slice(1)).toEqual(toTasks(proposal(), milestone, NEUTRAL_BIAS, ctx.at));
    expect(r.proposal.decision).toBe('approved');
    expect(r.proposal.decidedAt).toBe(ctx.at);
    expect(r.proposal.taskIds).toEqual(['plan-run1~t1', 'plan-run1~t2', 'plan-run1~t3']);
  });

  it('changes no existing task', () => {
    const before = existing();
    const r = decidePlan(proposal(), 'approved', before, ctx);
    expect(r.tasks[0]).toBe(before[0]);
  });

  it('adds nothing when declined and returns the same task list', () => {
    const before = existing();
    const r = decidePlan(proposal(), 'declined', before, ctx);
    expect(r.tasks).toBe(before);
    expect(r.proposal.decision).toBe('declined');
    expect(r.proposal.taskIds).toEqual([]);
  });

  it('adds nothing the second time it is approved', () => {
    const first = decidePlan(proposal(), 'approved', existing(), ctx);
    const again = decidePlan(first.proposal, 'approved', first.tasks, { ...ctx, at: ctx.at + 1000 });
    expect(again.tasks).toBe(first.tasks);
    expect(again.proposal).toBe(first.proposal);
    const declinedAfter = decidePlan(first.proposal, 'declined', first.tasks, ctx);
    expect(declinedAfter.tasks).toBe(first.tasks);
    expect(declinedAfter.proposal).toBe(first.proposal);
  });

  it('gives every added task a non-empty contribution', () => {
    const r = decidePlan(proposal(), 'approved', existing(), ctx);
    for (const t of r.tasks.slice(1)) expect((t.contribution ?? '').trim().length).toBeGreaterThan(0);
  });

  it('does not mutate its inputs', () => {
    const p = deepFreeze(proposal());
    const ts = deepFreeze(existing());
    const c = deepFreeze({ ...ctx, bias: { ...NEUTRAL_BIAS }, milestone: { ...milestone } });
    expect(() => decidePlan(p, 'approved', ts, c)).not.toThrow();
    expect(() => decidePlan(p, 'declined', ts, c)).not.toThrow();
  });
});

describe('undoPlan', () => {
  it('restores the previous task list and proposal exactly after approval', () => {
    const p0 = proposal();
    const t0 = existing();
    const approved = decidePlan(p0, 'approved', t0, ctx);
    const undone = undoPlan(approved.proposal, approved.tasks);
    expect(undone.tasks).toEqual(t0);
    expect(undone.proposal).toEqual(p0);
    expect(Object.keys(undone.proposal)).toEqual(Object.keys(p0));
  });

  it('removes only the proposal tasks, leaving tasks added since', () => {
    const approved = decidePlan(proposal(), 'approved', existing(), ctx);
    const extra = { ...existing()[0]!, id: 'later' };
    const undone = undoPlan(approved.proposal, [...approved.tasks, extra]);
    expect(undone.tasks.map(t => t.id)).toEqual(['old', 'later']);
  });

  it('allows the plan to be approved again afterwards', () => {
    const approved = decidePlan(proposal(), 'approved', existing(), ctx);
    const undone = undoPlan(approved.proposal, approved.tasks);
    expect(decidePlan(undone.proposal, 'approved', undone.tasks, ctx).tasks).toEqual(approved.tasks);
  });

  it('does not mutate its inputs', () => {
    const approved = decidePlan(proposal(), 'approved', existing(), ctx);
    deepFreeze(approved);
    expect(() => undoPlan(approved.proposal, approved.tasks)).not.toThrow();
  });
});
