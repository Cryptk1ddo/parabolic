/**
 * What approving a plan proposal would do to the plan, before the person approves it. Pure: it builds the
 * candidate tasks the same way approval does and runs the ordinary day planner over them. Nothing is stored.
 * This is the one agent file that touches engine input; `agent.ts` must not (see the boundary test).
 */
import type { EngineInput, EstimateBias } from '@parabolic/scheduler';
import { previewPlan, toTasks, type PlanPreview } from '@parabolic/agent';
import type { Instant, Milestone, PlanProposal, Task } from '@parabolic/shared';

export function proposalPreview(
  proposal: PlanProposal, milestone: Milestone, bias: EstimateBias, input: EngineInput, at: Instant, horizonDays?: number,
): PlanPreview {
  return previewPlan(toTasks(proposal, milestone, bias, at), input, milestone.deadline, horizonDays);
}

/** The tasks approval would add, and where the day planner would put them. For the plan sheet. */
export function proposalView(
  proposal: PlanProposal, milestone: Milestone, bias: EstimateBias, input: EngineInput, at: Instant, horizonDays?: number,
): { candidates: Task[]; preview: PlanPreview } {
  const candidates = toTasks(proposal, milestone, bias, at);
  return { candidates, preview: previewPlan(candidates, input, milestone.deadline, horizonDays) };
}
