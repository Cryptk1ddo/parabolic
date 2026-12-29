/**
 * Editing and deleting a task: a direct user edit, as the data model allows. Pure.
 * The estimate stays derived (base × the kind's bias), a task can never wait on itself through a chain, and a
 * planned time that no longer fits is dropped rather than left overlapping a fixed event.
 */
import { roundTo5, placementConflicts, type EstimateBias } from '@parabolic/scheduler';
import type { Demand, FixedEvent, Id, Instant, Milestone, Repeat, Task } from '@parabolic/shared';

export const TITLE_MIN = 3;
export const ESTIMATE_MIN = 5;
export const ESTIMATE_MAX = 8 * 60;

export interface TaskEdit {
  title: string;
  description: string;
  baseEstimateMin: number;
  deadline: Instant | null;
  demand: Demand;
  /** 0 to 100, the ranking’s largest input. */
  importance: number;
  projectId: Id;
  dependsOn: Id[];
  repeat: Repeat | null;
  /** The goal the task counts toward. */
  milestoneId: Id | null;
}

export function editableFrom(t: Task): TaskEdit {
  return {
    title: t.title, description: t.description ?? '', baseEstimateMin: t.baseEstimateMin, deadline: t.deadline ?? null,
    demand: t.demand, importance: t.importance, projectId: t.projectId, dependsOn: [...t.dependsOn], repeat: t.repeat ?? null, milestoneId: t.milestoneId ?? null,
  };
}

/** The reason a task added to a goal by hand is shown with. */
export const countsToward = (goalTitle: string) => `Counts toward ${goalTitle}.`;

/** A line `countsToward` wrote, as opposed to any other stored text. */
const GOAL_LINE = /^Counts toward .+\.$/;

/**
 * The line under a task's title. Only the goal line follows the goal's current name; a plan task keeps its own reason,
 * and stored text that is not the goal line is shown as it is. Display only: nothing is written back.
 */
export function contributionLine(task: Task, milestones: Milestone[]): string | undefined {
  if (task.proposalId !== undefined || task.milestoneId === undefined) return task.contribution;
  const goal = milestones.find(m => m.id === task.milestoneId);
  if (!goal) return task.contribution;
  if (task.contribution !== undefined && !GOAL_LINE.test(task.contribution)) return task.contribution;
  return countsToward(goal.title);
}

const open = (t: Task) => t.status === 'todo' || t.status === 'in_progress';

/** True when `taskId` waiting on `candidateId` would close a loop (the candidate already waits on it, at any depth). */
export function wouldCycle(taskId: Id, candidateId: Id, tasks: Task[]): boolean {
  if (taskId === candidateId) return true;
  const byId = new Map(tasks.map(t => [t.id, t]));
  const seen = new Set<Id>();
  const stack = [candidateId];
  while (stack.length) {
    const id = stack.pop()!; // loop guard: the stack is non-empty
    if (id === taskId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(byId.get(id)?.dependsOn ?? []));
  }
  return false;
}

/** Open tasks this one could wait on: not itself, and none that would make a loop. */
export function dependencyOptions(task: Task, tasks: Task[]): Task[] {
  return tasks.filter(t => open(t) && !wouldCycle(task.id, t.id, tasks));
}

/** What is wrong with the edit, in words for the person, or null when it can be saved. */
export function editProblem(task: Task, e: TaskEdit, tasks: Task[]): string | null {
  if (e.title.trim().length < TITLE_MIN) return 'Give it a short title, for example “Draft the pricing page”.';
  if (!Number.isFinite(e.baseEstimateMin) || e.baseEstimateMin < ESTIMATE_MIN || e.baseEstimateMin > ESTIMATE_MAX) return 'The estimate must be between 5 minutes and 8 hours.';
  if (!Number.isFinite(e.importance) || e.importance < 0 || e.importance > 100) return 'Say how much it matters.';
  if (e.dependsOn.some(id => wouldCycle(task.id, id, tasks))) return 'That would make tasks wait on each other in a loop.';
  // One that already had both (a plan task made repeating before this rule) can still be saved as it is.
  if (e.repeat && e.milestoneId && !(task.repeat && task.milestoneId === e.milestoneId)) return 'A repeating task can’t count toward a goal, because it never finishes.';
  return null;
}

export interface EditResult {
  task: Task;
  /** The planned time was dropped because the new length overlaps something; the planner offers a new one. */
  unplanned: boolean;
}

export function applyEdit(task: Task, e: TaskEdit, a: { bias: EstimateBias; events: FixedEvent[]; tasks: Task[]; now: Instant; milestones?: Milestone[] }): EditResult {
  const base = roundTo5(e.baseEstimateMin);
  const lengthChanged = base !== task.baseEstimateMin;
  const estimateMin = lengthChanged ? roundTo5(base * a.bias[task.kind]) : task.estimateMin;
  const description = e.description.trim();
  let scheduledAt = task.scheduledAt;
  let unplanned = false;
  if (scheduledAt != null && lengthChanged && placementConflicts(scheduledAt, estimateMin, a.events, a.tasks, task.id).length) {
    scheduledAt = undefined;
    unplanned = true;
  }
  const next: Task = {
    ...task,
    title: e.title.trim(),
    baseEstimateMin: base,
    estimateMin,
    deadline: e.deadline ?? undefined,
    demand: e.demand,
    importance: e.importance,
    projectId: e.projectId,
    dependsOn: [...new Set(e.dependsOn)].filter(id => id !== task.id),
    scheduledAt,
    updatedAt: a.now,
  };
  if (description) next.description = description; else delete next.description;
  if (e.repeat) next.repeat = e.repeat; else delete next.repeat;
  // A goal belongs to one objective: a task never stays on another objective’s goal.
  const goal = a.milestones?.find(m => m.id === e.milestoneId);
  const milestoneId = goal && goal.projectId !== e.projectId ? null : e.milestoneId;
  if (milestoneId) next.milestoneId = milestoneId; else delete next.milestoneId;
  // The reason shown for the task is rewritten only when its goal really changes.
  if ((milestoneId ?? undefined) !== task.milestoneId) next.contribution = milestoneId && goal ? countsToward(goal.title) : 'Not linked to a goal.';
  return { task: next, unplanned };
}

/** The task removed, and no other task left waiting on it. */
export function withoutTask(tasks: Task[], id: Id, now: Instant): Task[] {
  return tasks.filter(t => t.id !== id).map(t => (t.dependsOn.includes(id) ? { ...t, dependsOn: t.dependsOn.filter(x => x !== id), updatedAt: now } : t));
}
