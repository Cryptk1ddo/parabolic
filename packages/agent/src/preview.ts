/**
 * Shows the person what an approval would do to the plan, before they approve.
 * It runs the ordinary day planner over the current plan plus the candidate tasks and reads back where
 * the candidates landed. Nothing is stored; the preview stays on the phone.
 */
import { planDays, type EngineInput } from '@parabolic/scheduler';
import { addDays, startOfDay, type Id, type Instant, type Task } from '@parabolic/shared';

export interface PlanPreview {
  totalMin: number;
  placed: { taskId: Id; start: Instant; end: Instant }[];
  /** Candidates with no slot inside the horizon. */
  unplaced: Id[];
  /** null: no deadline, or something is unplaced and the deadline lies beyond the horizon. */
  fitsBeforeDeadline: boolean | null;
  horizonDays: number;
}

export const DEFAULT_HORIZON_DAYS = 14;
export const MAX_HORIZON_DAYS = 28;

export function previewPlan(candidates: Task[], input: EngineInput, deadline: Instant | undefined, horizonDays: number = DEFAULT_HORIZON_DAYS): PlanPreview {
  const horizon = Math.min(MAX_HORIZON_DAYS, Math.max(1, Math.floor(Number.isFinite(horizonDays) ? horizonDays : DEFAULT_HORIZON_DAYS)));
  const totalMin = candidates.reduce((s, t) => s + t.estimateMin, 0);
  const ids = new Set(candidates.map(t => t.id));
  const days = planDays({ ...input, tasks: [...input.tasks, ...candidates] }, horizon);
  const placed = days
    .flat()
    .filter(b => b.type === 'task' && b.taskId !== undefined && ids.has(b.taskId))
    .map(b => ({ taskId: b.taskId as Id, start: b.start, end: b.end }))
    .sort((a, b) => a.start - b.start || a.taskId.localeCompare(b.taskId));
  const got = new Set(placed.map(p => p.taskId));
  const unplaced = candidates.filter(t => !got.has(t.id)).map(t => t.id);

  let fits: boolean | null;
  if (deadline === undefined) fits = null;
  else if (placed.some(p => p.end > deadline)) fits = false;
  else if (unplaced.length === 0) fits = true;
  else {
    const tz = input.settings.timeZone;
    const horizonEnd = addDays(startOfDay(input.now, tz), horizon, tz);
    fits = deadline < horizonEnd ? false : null;
  }
  return { totalMin, placed, unplaced, fitsBeforeDeadline: fits, horizonDays: horizon };
}
