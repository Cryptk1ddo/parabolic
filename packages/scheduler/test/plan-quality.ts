/**
 * Measures of plan quality (PAR-152). Report only: nothing here changes a plan or fails a build.
 * They exist so that two planners can be compared on the same input before a cleverer one is built (PAR-153).
 * Pure: the plan and its input in, counts out.
 */
import { MINUTE, addDays, dayDiff, type Id, type Instant, type Task } from '@parabolic/shared';
import { LOW_CAPACITY_THRESHOLD, type EngineInput, type PlanBlock } from '../src';

export interface PlanQuality {
  /** Days in the plan. */
  days: number;
  /** Open tasks in the input. */
  open: number;
  /** Open tasks with a block in the plan (approved times included). */
  placed: number;
  /** Open tasks with a deadline after now and before the end of the last planned day. */
  deadlines: number;
  /** Of those, tasks with no block, or whose block ends after the deadline. */
  deadlinesMissed: number;
  /**
   * The fewest of those deadlines any planner could miss under the same daily budget: a floor, not a target.
   * It ignores openings, dependencies and snoozes, so the true floor may be higher. Without a budget it only
   * counts approved times that end late. `deadlinesMissed - deadlinesFloor` is the most a better planner could gain.
   */
  deadlinesFloor: number;
  /** Open tasks whose deadline had passed at `now`. No plan can meet these, so they are counted apart. */
  overdue: number;
  /** Minutes of high-demand work the planner placed (approved times are the person's choice and are left out). */
  highDemandMin: number;
  /** Of those, minutes whose block starts at a capacity below `LOW_CAPACITY_THRESHOLD`. */
  highDemandLowCapacityMin: number;
  /** Capacity at the start of high-demand blocks, weighted by minutes; null when there are none. */
  highDemandMeanCapacity: number | null;
  /** Pairs of consecutive task blocks in one day that belong to different projects. */
  contextSwitches: number;
  /**
   * Budget minutes left unused on a day while open, unscheduled tasks were still waiting after it.
   * A task that could not be placed (snoozed, blocked, too long for any opening) still counts as waiting.
   */
  unusedBudgetMin: number;
}

const isOpen = (t: Task) => t.status === 'todo' || t.status === 'in_progress';
const minutes = (b: PlanBlock) => Math.round((b.end - b.start) / MINUTE);

export function planQuality(input: EngineInput, plan: PlanBlock[][], budgetMin?: number): PlanQuality {
  const { now, tasks, settings } = input;
  const byId = new Map<Id, Task>();
  for (const t of tasks) if (!byId.has(t.id)) byId.set(t.id, t);
  const open = tasks.filter(isOpen);
  const horizonEnd: Instant = addDays(now, plan.length, settings.timeZone);

  /** First block of each task, with the day it is on. */
  const blockOf = new Map<Id, { block: PlanBlock; day: number }>();
  plan.forEach((blocks, day) => {
    for (const b of blocks) if (b.type === 'task' && b.taskId != null && !blockOf.has(b.taskId)) blockOf.set(b.taskId, { block: b, day });
  });

  let deadlines = 0, deadlinesMissed = 0, deadlinesFloor = 0, overdue = 0;
  const movable: { min: number; room: number }[] = [];
  for (const t of open) {
    if (t.deadline == null) continue;
    if (t.deadline < now) { overdue += 1; continue; }
    if (t.deadline >= horizonEnd) continue;
    deadlines += 1;
    const b = blockOf.get(t.id)?.block;
    const missed = !b || b.end > t.deadline;
    if (missed) deadlinesMissed += 1;
    // An approved time is the person's: no planner may move it, so a late one is missed by every planner.
    if (t.scheduledAt != null) { if (missed) deadlinesFloor += 1; continue; }
    // At most the budget of every day up to and including the deadline's day can go before it.
    if (budgetMin != null) movable.push({ min: t.estimateMin, room: budgetMin * (dayDiff(now, t.deadline, settings.timeZone) + 1) });
  }
  // Moore-Hodgson: the fewest late jobs on one machine. Take jobs by deadline; when they no longer fit, drop the longest.
  movable.sort((a, b) => a.room - b.room || a.min - b.min);
  const kept: number[] = [];
  let total = 0;
  for (const j of movable) {
    kept.push(j.min);
    total += j.min;
    if (total > j.room) {
      const longest = kept.indexOf(Math.max(...kept));
      total -= kept[longest]!; // `kept` is not empty: `j` was just added
      kept.splice(longest, 1);
      deadlinesFloor += 1;
    }
  }

  let highDemandMin = 0, highDemandLowCapacityMin = 0, weighted = 0, contextSwitches = 0, unusedBudgetMin = 0;
  /** Minutes of open, unscheduled work not yet placed, going down day by day. */
  let waiting = open.filter(t => t.scheduledAt == null).reduce((s, t) => s + t.estimateMin, 0);
  for (const blocks of plan) {
    let lastProject: Id | undefined;
    let used = 0;
    for (const b of blocks) {
      if (b.type !== 'task' || b.taskId == null) continue;
      const t = byId.get(b.taskId);
      if (!t) continue;
      if (lastProject != null && t.projectId !== lastProject) contextSwitches += 1;
      lastProject = t.projectId;
      if (b.approved) continue;
      const min = minutes(b);
      used += min;
      if (t.demand === 'high') {
        const cap = input.capacity.at(b.start).value;
        highDemandMin += min;
        weighted += cap * min;
        if (cap < LOW_CAPACITY_THRESHOLD) highDemandLowCapacityMin += min;
      }
    }
    waiting -= used;
    if (budgetMin != null) unusedBudgetMin += Math.max(0, Math.min(budgetMin - used, waiting));
  }

  return {
    days: plan.length, open: open.length, placed: open.filter(t => blockOf.has(t.id)).length,
    deadlines, deadlinesMissed, deadlinesFloor, overdue,
    highDemandMin, highDemandLowCapacityMin,
    highDemandMeanCapacity: highDemandMin > 0 ? Math.round((weighted / highDemandMin) * 10) / 10 : null,
    contextSwitches, unusedBudgetMin,
  };
}

/** Adds the counts of several plans. The mean capacity is weighted by each plan's high-demand minutes. */
export function totalQuality(rows: PlanQuality[]): PlanQuality {
  const sum = (f: (q: PlanQuality) => number) => rows.reduce((s, q) => s + f(q), 0);
  const highDemandMin = sum(q => q.highDemandMin);
  return {
    days: sum(q => q.days), open: sum(q => q.open), placed: sum(q => q.placed),
    deadlines: sum(q => q.deadlines), deadlinesMissed: sum(q => q.deadlinesMissed), deadlinesFloor: sum(q => q.deadlinesFloor), overdue: sum(q => q.overdue),
    highDemandMin, highDemandLowCapacityMin: sum(q => q.highDemandLowCapacityMin),
    highDemandMeanCapacity: highDemandMin > 0 ? Math.round((sum(q => (q.highDemandMeanCapacity ?? 0) * q.highDemandMin) / highDemandMin) * 10) / 10 : null,
    contextSwitches: sum(q => q.contextSwitches), unusedBudgetMin: sum(q => q.unusedBudgetMin),
  };
}

/** A plain-text table, one row per named plan and, unless `total` is false, a total. */
export function formatQuality(rows: { name: string; q: PlanQuality }[], total = true): string {
  const cols: [string, (q: PlanQuality) => string][] = [
    ['open', q => String(q.open)], ['placed', q => String(q.placed)],
    ['due', q => String(q.deadlines)], ['missed', q => String(q.deadlinesMissed)], ['floor', q => String(q.deadlinesFloor)], ['overdue', q => String(q.overdue)],
    ['hard min', q => String(q.highDemandMin)], ['in low', q => String(q.highDemandLowCapacityMin)],
    ['mean cap', q => (q.highDemandMeanCapacity == null ? '-' : q.highDemandMeanCapacity.toFixed(1))],
    ['switches', q => String(q.contextSwitches)], ['unused', q => String(q.unusedBudgetMin)],
  ];
  const width = Math.max(4, ...rows.map(r => r.name.length)) + 2;
  const line = (name: string, cells: string[]) => `${name.padEnd(width)}${cells.map(c => c.padStart(9)).join('')}`;
  const all = total ? [...rows, { name: 'total', q: totalQuality(rows.map(r => r.q)) }] : rows;
  return [line('plan', cols.map(([h]) => h)), ...all.map(r => line(r.name, cols.map(([, f]) => f(r.q))))].join('\n');
}
