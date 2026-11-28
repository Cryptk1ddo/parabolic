/**
 * Turning a proposal into tasks, and back. Only an approval adds tasks; undo removes exactly those.
 * Approved tasks carry no scheduledAt: planDays places them like any other flexible task.
 */
import { roundTo5, type EstimateBias } from '@parabolic/scheduler';
import type { Instant, Milestone, PlanProposal, Task } from '@parabolic/shared';

export { NEUTRAL_BIAS } from '@parabolic/scheduler';
export type { PlanProposal };

const taskId = (p: PlanProposal, key: string) => `${p.id}~${key}`;

/** Urgency a new task gets: higher when there is a deadline (the same defaults as quick capture). */
const urgencyFor = (m: Milestone) => (m.deadline !== undefined ? 60 : 40);

export function toTasks(p: PlanProposal, m: Milestone, bias: EstimateBias, at: Instant): Task[] {
  return p.draft.tasks.map(d => ({
    id: taskId(p, d.key),
    title: d.title,
    projectId: m.projectId,
    importance: m.importance,
    urgency: urgencyFor(m),
    estimateMin: roundTo5(d.estimateMin * bias[d.kind]),
    baseEstimateMin: d.estimateMin,
    demand: d.demand,
    kind: d.kind,
    ...(m.deadline !== undefined ? { deadline: m.deadline } : {}),
    dependsOn: d.dependsOn.map(k => taskId(p, k)),
    status: 'todo' as const,
    firstStep: d.firstStep,
    contribution: d.reason,
    doneWhen: d.doneWhen,
    milestoneId: m.id,
    proposalId: p.id,
    steps: [],
    skipCount: 0,
    createdAt: at,
    updatedAt: at,
  }));
}

export function decidePlan(
  p: PlanProposal,
  d: 'approved' | 'declined',
  tasks: Task[],
  ctx: { milestone: Milestone; bias: EstimateBias; at: Instant },
): { tasks: Task[]; proposal: PlanProposal } {
  if (p.decision !== undefined) return { tasks, proposal: p };
  if (d === 'declined') return { tasks, proposal: { ...p, decision: 'declined', decidedAt: ctx.at } };
  const have = new Set(tasks.map(t => t.id));
  const added = toTasks(p, ctx.milestone, ctx.bias, ctx.at).filter(t => !have.has(t.id));
  return {
    tasks: [...tasks, ...added],
    proposal: { ...p, decision: 'approved', decidedAt: ctx.at, taskIds: added.map(t => t.id) },
  };
}

/** Remove exactly the tasks an approval added and reopen the decision. */
export function undoPlan(p: PlanProposal, tasks: Task[]): { tasks: Task[]; proposal: PlanProposal } {
  const gone = new Set(p.taskIds);
  const { decision: _decision, decidedAt: _decidedAt, ...rest } = p;
  return { tasks: tasks.filter(t => !gone.has(t.id)), proposal: { ...rest, taskIds: [] } };
}
