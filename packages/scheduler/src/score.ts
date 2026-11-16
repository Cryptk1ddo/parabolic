/**
 * Transparent weighted ranking. Seven factors, each normalised to 0-1 and
 * multiplied by a fixed weight. Weights sum to 100, so the score reads as
 * "out of 100". No randomness, no hidden terms.
 */
import { HOUR, type Id, type Instant, type ScoreFactor, type Task } from '@parabolic/shared';
import type { CapacityEstimate } from './capacity';

export const WEIGHTS = {
  strategic: 26,
  urgency: 20,
  time_fit: 16,
  energy_match: 18,
  completion: 10,
  switching: 6,
  unblocks: 4,
} as const;
export type FactorKey = keyof typeof WEIGHTS;
export type Weights = Record<FactorKey, number>;

export const FACTOR_LABEL: Record<FactorKey, string> = {
  strategic: 'Strategic value',
  urgency: 'Deadline urgency',
  time_fit: 'Fits available time',
  energy_match: 'Energy match',
  completion: 'Completion likelihood',
  switching: 'Context switching',
  unblocks: 'Unblocks other work',
};

/** Energy each demand level needs, on the capacity scale. */
export const DEMAND_ENERGY = { low: 24, medium: 52, high: 76 } as const;

export interface ScoreContext {
  now: Instant;
  windowMin: number;
  capacity: CapacityEstimate;
  lastProjectId?: Id;
  /** Open tasks, used to count what a task unblocks. */
  openTasks: Task[];
  /** `unblocksIndex(openTasks)`, built once by a caller that scores many tasks. Gives the same answer as scanning `openTasks`. */
  unblocksOf?: ReadonlyMap<Id, Task[]>;
  weights?: Weights;
}

export interface ScoredTask {
  task: Task;
  score: number;
  factors: ScoreFactor[];
  fits: boolean;
  unblocks: Task[];
  /** A short, light, physical task chosen because capacity is very low. */
  restorative: boolean;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function deadlinePressure(task: Task, now: Instant): number {
  if (task.deadline == null) return 0;
  const h = (task.deadline - now) / HOUR;
  if (h <= 3) return 1;
  if (h <= 24) return 0.9;
  if (h <= 48) return 0.75;
  if (h <= 96) return 0.55;
  if (h <= 168) return 0.4;
  return 0.2;
}

/**
 * For each task id, the open tasks that wait on it, in the order of `openTasks`.
 * One pass instead of a scan of every open task for every task scored.
 */
export function unblocksIndex(openTasks: Task[]): Map<Id, Task[]> {
  const index = new Map<Id, Task[]>();
  for (const x of openTasks) {
    for (const id of new Set(x.dependsOn)) {
      if (id === x.id) continue; // a task does not unblock itself
      const list = index.get(id);
      if (list) list.push(x);
      else index.set(id, [x]);
    }
  }
  return index;
}

/** The seven factor values (0-1) for a task. The single place they are computed, for exact scores and for bounds alike. */
function factorValues(task: Task, ctx: ScoreContext, unblockCount: number): { values: Record<FactorKey, number>; fits: boolean; restorative: boolean } {
  const cap = ctx.capacity.value;
  const win = ctx.windowMin;
  const fits = task.estimateMin <= win;
  const needed = DEMAND_ENERGY[task.demand];

  const strategic = task.importance / 100;
  const urgency = Math.max(task.urgency / 100, deadlinePressure(task, ctx.now));
  const time_fit = fits ? 1 - ((win - task.estimateMin) / Math.max(win, 1)) * 0.3 : win >= 20 ? 0.3 + 0.3 * (win / task.estimateMin) : 0.05;

  const gap = needed - cap;
  let energy_match = gap > 0 ? clamp(1 - gap / 45, 0, 1) : 1 - Math.min(0.3, -gap / 200);
  if (cap >= 70 && task.demand === 'high') energy_match = 1;
  const restorative = cap < 40 && task.kind === 'physical' && task.demand === 'low';
  if (restorative) energy_match = 1;

  const completion = clamp(
    0.9 - 0.07 * task.skipCount - (fits ? 0 : 0.25) - Math.max(0, gap) / 120 + (task.status === 'in_progress' ? 0.1 : 0),
    0.15, 1,
  );
  const switching = ctx.lastProjectId ? (task.projectId === ctx.lastProjectId ? 1 : 0.5) : 0.7;
  const unblocks = clamp(unblockCount / 2, 0, 1);

  return { values: { strategic, urgency, time_fit, energy_match, completion, switching, unblocks }, fits, restorative };
}

const FACTOR_KEYS = Object.keys(WEIGHTS) as FactorKey[];

export function scoreTask(task: Task, ctx: ScoreContext): ScoredTask {
  const w = ctx.weights ?? WEIGHTS;
  const unblocks = ctx.unblocksOf
    ? ctx.unblocksOf.get(task.id) ?? []
    : ctx.openTasks.filter(x => x.id !== task.id && x.dependsOn.includes(task.id));
  const { values, fits, restorative } = factorValues(task, ctx, unblocks.length);
  const factors: ScoreFactor[] = FACTOR_KEYS.map(k => ({
    key: k,
    label: FACTOR_LABEL[k],
    value: Number(values[k].toFixed(4)),
    weight: w[k],
    points: Number((values[k] * w[k]).toFixed(2)),
  }));
  const score = Math.round(factors.reduce((a, f) => a + f.points, 0));
  return { task, score, factors, fits, unblocks, restorative };
}

/**
 * `scoreTask` rounds each factor's points to two places before adding them, which moves the total by at most
 * 0.005 per factor: 0.035 over seven. This margin covers that and floating-point error in the sum.
 */
const BOUND_SLACK = 0.04;

/**
 * Cheap limits on what `scoreTask` would return for this task: `min <= scoreTask(task, ctx).score <= max`,
 * usually equal. Lets a caller that only wants the best of many tasks skip the exact score for most of them.
 * Needs `ctx.unblocksOf`.
 */
export function scoreBounds(task: Task, ctx: ScoreContext & { unblocksOf: ReadonlyMap<Id, Task[]> }): { min: number; max: number } {
  const w = ctx.weights ?? WEIGHTS;
  const { values } = factorValues(task, ctx, ctx.unblocksOf.get(task.id)?.length ?? 0);
  let sum = 0;
  for (const k of FACTOR_KEYS) sum += values[k] * w[k];
  return { min: Math.round(sum - BOUND_SLACK), max: Math.round(sum + BOUND_SLACK) };
}

/** Deterministic order: score, then importance, then earlier deadline, then id. */
export function compareScored(a: ScoredTask, b: ScoredTask): number {
  return (
    b.score - a.score ||
    b.task.importance - a.task.importance ||
    (a.task.deadline ?? Infinity) - (b.task.deadline ?? Infinity) ||
    a.task.id.localeCompare(b.task.id)
  );
}
