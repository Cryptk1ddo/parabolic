/**
 * The engine's public entry points: rank what to do now, lay out a day,
 * find valid slots for postponing, and propose adjustments for approval.
 *
 * Everything is a pure function of its input. Same input, same output.
 */
import {
  MINUTE, addDays, dayDiff, startOfDay,
  type EngineSettings, type FixedEvent, type Id, type Instant, type Recommendation, type Task,
} from '@parabolic/shared';
import { freeIntervals, minutesOf, nextWindow, type Window } from './availability';
import type { CapacityEstimate, CapacityModel } from './capacity';
import { explain } from './explain';
import { DEMAND_ENERGY, compareScored, scoreBounds, scoreTask, unblocksIndex, type ScoredTask, type Weights } from './score';

export interface EngineInput {
  now: Instant;
  settings: EngineSettings;
  tasks: Task[];
  events: FixedEvent[];
  capacity: CapacityModel;
  lastProjectId?: Id;
  weights?: Weights;
  projectName?: (projectId: string) => string | undefined;
}

export interface RankedTask extends ScoredTask {
  reason: string;
}

export interface Ranking {
  now: Instant;
  window: Window | null;
  capacity: CapacityEstimate;
  ranked: RankedTask[];
  blocked: { task: Task; blockers: Task[] }[];
  deferred: { task: Task; until: Instant }[];
}

const isOpen = (t: Task) => t.status === 'todo' || t.status === 'in_progress';

/** Tasks by id. If an id repeats, the first one wins, as `tasks.find` would. */
function indexById(tasks: Task[]): Map<Id, Task> {
  const byId = new Map<Id, Task>();
  for (const t of tasks) if (!byId.has(t.id)) byId.set(t.id, t);
  return byId;
}

const openBlockers = (task: Task, byId: ReadonlyMap<Id, Task>): Task[] =>
  task.dependsOn.map(id => byId.get(id)).filter((x): x is Task => !!x && isOpen(x));

export function blockersOf(task: Task, tasks: Task[]): Task[] {
  return openBlockers(task, indexById(tasks));
}

/** What to do next, best first, each with its reason. */
export function rankNow(input: EngineInput): Ranking {
  const { now, settings, tasks, events } = input;
  const window = nextWindow(now, events, tasks, settings);
  const capacity = input.capacity.at(window?.start ?? now);
  const windowMin = window?.minutes ?? 60;
  const open = tasks.filter(isOpen);
  const byId = indexById(tasks);
  const unblocksOf = unblocksIndex(open);
  const blocked: Ranking['blocked'] = [];
  const deferred: Ranking['deferred'] = [];
  const scored: ScoredTask[] = [];
  for (const t of open) {
    const bl = openBlockers(t, byId);
    if (bl.length) {
      blocked.push({ task: t, blockers: bl });
      continue;
    }
    const later = Math.max(t.snoozedUntil ?? 0, t.scheduledAt != null && t.scheduledAt > now + 5 * MINUTE ? t.scheduledAt : 0);
    if (later > now) {
      deferred.push({ task: t, until: later });
      continue;
    }
    scored.push(scoreTask(t, { now, windowMin, capacity, lastProjectId: input.lastProjectId, openTasks: open, unblocksOf, weights: input.weights }));
  }
  scored.sort(compareScored);
  const ctx = { now, timeZone: settings.timeZone, windowMin, windowUntil: window?.until, capacity, projectName: input.projectName };
  return {
    now, window, capacity, blocked,
    deferred: deferred.sort((a, b) => a.until - b.until),
    ranked: scored.map(s => ({ ...s, reason: explain(s, ctx) })),
  };
}

/* ---------- Day plan ---------- */

export type BlockType = 'event' | 'task' | 'break' | 'open';
export interface PlanBlock {
  id: string;
  type: BlockType;
  start: Instant;
  end: Instant;
  title: string;
  taskId?: Id;
  eventId?: Id;
  /** The user approved this time; the planner did not choose it. */
  approved?: boolean;
}

/** Deadline inside the opening being filled gets this many extra points, so it lands before it is due. */
export const DEADLINE_IN_WINDOW_BONUS = 40;
export const BREAK_AFTER_MIN = 45;
export const BREAK_MIN = 10;

/**
 * Lay out flexible tasks into the free time of `days` local days starting today.
 * Greedy, slot by slot, re-scoring for each slot with the capacity at that hour.
 * Tasks are indexed once and the candidate list shrinks as tasks are placed (PAR-144); the plan itself is unchanged.
 * Guarantees: no block overlaps a fixed event or another block; dependencies come first.
 */
export interface PlanOptions {
  /**
   * Most flexible-task minutes to place per day (approved times not counted).
   * Leaves the rest of the free time open instead of filling every gap.
   */
  budgetMin?: number;
}

/** A day's task budget from readiness: 5 hours at 75, scaling linearly, between 2 and 7 hours. */
export function dailyBudget(readiness: number): number {
  return Math.round(Math.max(120, Math.min(420, (readiness / 75) * 300)) / 5) * 5;
}

export function planDays(input: EngineInput, days = 2, opts: PlanOptions = {}): PlanBlock[][] {
  const { now, settings, tasks, events } = input;
  const tz = settings.timeZone;
  const placed = new Set<Id>();
  let last = input.lastProjectId;
  const open = tasks.filter(isOpen);
  const byId = indexById(tasks);
  const unblocksOf = unblocksIndex(open);
  /** Open tasks the planner may still place, in list order. A task with an approved time is never a candidate. */
  let pending = open.filter(t => t.scheduledAt == null);
  const out: PlanBlock[][] = [];

  for (let d = 0; d < days; d++) {
    const dayStart = d === 0 ? startOfDay(now, tz) : addDays(now, d, tz);
    const blocks: PlanBlock[] = [];
    for (const e of events) {
      if (dayDiff(dayStart, e.start, tz) === 0) blocks.push({ id: `ev:${e.id}`, type: 'event', start: e.start, end: e.end, title: e.title, eventId: e.id });
    }
    const from = d === 0 ? Math.ceil(now / (5 * MINUTE)) * 5 * MINUTE : dayStart;
    for (const t of open) {
      if (t.scheduledAt != null && dayDiff(dayStart, t.scheduledAt, tz) === 0 && t.scheduledAt + t.estimateMin * MINUTE > from) {
        blocks.push({ id: `task:${t.id}`, type: 'task', start: t.scheduledAt, end: t.scheduledAt + t.estimateMin * MINUTE, title: t.title, taskId: t.id, approved: true });
        placed.add(t.id);
      }
    }
    const ready = (t: Task) => t.dependsOn.every(id => {
      const b = byId.get(id);
      return !b || !isOpen(b) || placed.has(id);
    });

    let budget = opts.budgetMin ?? Infinity;
    for (const iv of freeIntervals(dayStart, from, events, tasks, settings)) {
      let cur = iv.start;
      while (iv.end - cur >= settings.minWindowMin * MINUTE) {
        const remain = Math.round((iv.end - cur) / MINUTE);
        const cands = pending.filter(t => t.estimateMin <= remain && t.estimateMin <= budget
          && !(t.snoozedUntil != null && t.snoozedUntil > cur) && ready(t));
        if (!cands.length) break;
        const capacity = input.capacity.at(cur);
        const ctx = { now: cur, windowMin: remain, capacity, lastProjectId: last, openTasks: open, unblocksOf, weights: input.weights };
        const bonusOf = (t: Task) => (t.deadline != null && t.deadline >= cur && t.deadline <= iv.end ? DEADLINE_IN_WINDOW_BONUS : 0);
        // First pass, cheap: the most each candidate could total, and the least the eventual winner must total.
        const most: number[] = [];
        let floor = -Infinity;
        for (const t of cands) {
          const b = scoreBounds(t, ctx);
          const bonus = bonusOf(t);
          most.push(b.max + bonus);
          if (b.min + bonus > floor) floor = b.min + bonus;
        }
        // Second pass, exact: only candidates that could still win or tie. The winner and the tie-break are as before.
        let best: Task | undefined;
        let bestScore = -Infinity;
        cands.forEach((t, i) => {
          if (most[i]! < floor) return; // `most` has one entry per candidate
          const total = scoreTask(t, ctx).score + bonusOf(t);
          if (total > bestScore || (total === bestScore && best && t.id < best.id)) {
            bestScore = total;
            best = t;
          }
        });
        const t = best!;
        blocks.push({ id: `task:${t.id}`, type: 'task', start: cur, end: cur + t.estimateMin * MINUTE, title: t.title, taskId: t.id });
        placed.add(t.id);
        pending = pending.filter(x => x.id !== t.id);
        last = t.projectId;
        cur += t.estimateMin * MINUTE;
        budget -= t.estimateMin;
        if (t.estimateMin >= BREAK_AFTER_MIN && iv.end - cur >= (BREAK_MIN + 15) * MINUTE) {
          blocks.push({ id: `break:${t.id}`, type: 'break', start: cur, end: cur + BREAK_MIN * MINUTE, title: 'Break' });
          cur += BREAK_MIN * MINUTE;
        }
      }
      if (iv.end - cur >= 15 * MINUTE) blocks.push({ id: `open:${cur}`, type: 'open', start: cur, end: iv.end, title: 'Open time' });
    }
    out.push(blocks.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id)));
  }
  return out;
}

/* ---------- Postponing ---------- */

export interface Slot {
  start: Instant;
  freeMin: number;
}

/** Valid future starts for a task: the first openings that fit it, today after the current window, then tomorrow. */
export function slotsFor(taskId: Id, input: EngineInput, max = 3): Slot[] {
  const { now, settings, tasks, events } = input;
  const task = tasks.find(t => t.id === taskId);
  if (!task) return [];
  const win = nextWindow(now, events, tasks, settings, taskId);
  const after = Math.max(win?.end ?? now, now + 30 * MINUTE);
  const res: Slot[] = [];
  for (let d = 0; d < 2 && res.length < max; d++) {
    const day = d === 0 ? now : addDays(now, 1, settings.timeZone);
    let perDay = 0;
    for (const iv of freeIntervals(day, d === 0 ? after : day, events, tasks, settings, taskId)) {
      const start = Math.ceil(iv.start / (5 * MINUTE)) * 5 * MINUTE;
      const free = Math.round((iv.end - start) / MINUTE);
      if (free < task.estimateMin) continue;
      res.push({ start, freeMin: free });
      perDay++;
      if (res.length >= max || (d === 0 && perDay >= 2) || d === 1) break;
    }
  }
  return res;
}

/**
 * The slot for putting a task at exactly `start` (a drag-to-move on the timeline), or null when the
 * task would overlap a fixed event or another planned task, leave the workday, or start in the past.
 */
export function slotAt(taskId: Id, start: Instant, input: EngineInput): Slot | null {
  const { now, settings, tasks, events } = input;
  const task = tasks.find(t => t.id === taskId);
  if (!task || start < now) return null;
  const end = start + task.estimateMin * MINUTE;
  const iv = freeIntervals(start, start, events, tasks, settings, taskId).find(i => i.start <= start && i.end >= end);
  return iv ? { start, freeMin: Math.round((iv.end - start) / MINUTE) } : null;
}

/* ---------- Recommendations (always require approval) ---------- */

function baseRec(kind: Recommendation['kind'], task: Task, input: EngineInput, cap: CapacityEstimate, windowMin: number): Omit<Recommendation, 'id' | 'reason' | 'factors'> {
  return {
    createdAt: input.now,
    kind,
    taskId: task.id,
    previousStart: task.scheduledAt ?? null,
    confidence: cap.confidence,
    inputs: { capacity: cap.value, capacityConfidence: cap.confidence, windowMin, missingSignals: cap.missing },
  };
}

/** The top task as a "start now" recommendation. */
export function recommendNow(input: EngineInput): Recommendation | null {
  const r = rankNow(input);
  const top = r.ranked[0];
  if (!top) return null;
  const windowMin = r.window?.minutes ?? 60;
  return {
    ...baseRec('start_now', top.task, input, r.capacity, windowMin),
    id: `start_now:${top.task.id}:${input.now}`,
    reason: top.reason,
    score: top.score,
    factors: top.factors,
    proposedStart: r.window && !r.window.later ? input.now : r.window?.start,
    proposedEnd: (r.window && !r.window.later ? input.now : r.window?.start ?? input.now) + Math.min(top.task.estimateMin, windowMin) * MINUTE,
  };
}

/** A move proposal for postponing a task into a valid slot. */
export function proposeMove(taskId: Id, slot: Slot, input: EngineInput, reason?: string): Recommendation | null {
  const task = input.tasks.find(t => t.id === taskId);
  if (!task) return null;
  const cap = input.capacity.at(slot.start);
  return {
    ...baseRec('move', task, input, cap, slot.freeMin),
    id: `move:${taskId}:${slot.start}`,
    proposedStart: slot.start,
    proposedEnd: slot.start + task.estimateMin * MINUTE,
    reason: reason ?? `This opening has ${slot.freeMin} free minutes and does not touch any fixed commitment.`,
    factors: [],
  };
}

export const LOW_CAPACITY_THRESHOLD = 45;

/**
 * When health adaptation is on and capacity is low with at least medium confidence,
 * propose moving today's planned deep work to tomorrow. Never applied automatically.
 */
export function lowCapacityAdjustments(input: EngineInput): Recommendation[] {
  const { now, settings } = input;
  if (!settings.adaptToHealth) return [];
  const cap = input.capacity.at(now);
  if (cap.value >= LOW_CAPACITY_THRESHOLD || cap.confidence === 'low') return [];
  const [today] = planDays(input, 1);
  const deep = (today ?? []).filter(b => b.type === 'task' && !b.approved)
    .map(b => input.tasks.find(t => t.id === b.taskId)!)
    .filter(t => t.demand === 'high' && (t.deadline == null || dayDiff(now, t.deadline, settings.timeZone) >= 1));
  const recs: Recommendation[] = [];
  let tasks = input.tasks;
  for (const t of deep) {
    const tomorrow = addDays(now, 1, settings.timeZone);
    const iv = freeIntervals(tomorrow, tomorrow, input.events, tasks, settings).find(i => minutesOf(i) >= t.estimateMin);
    if (!iv) continue;
    const rec = proposeMove(t.id, { start: iv.start, freeMin: minutesOf(iv) }, { ...input, tasks },
      `Estimated capacity is ${cap.value} today, below what this needs (${DEMAND_ENERGY.high}). Tomorrow has a ${minutesOf(iv)}-minute opening that avoids fixed events.`);
    if (!rec) continue;
    recs.push({ ...rec, kind: 'defer_to_tomorrow', id: `defer:${t.id}:${iv.start}` });
    // Reserve the slot so the next proposal does not collide with this one.
    tasks = tasks.map(x => (x.id === t.id ? { ...x, scheduledAt: iv.start } : x));
  }
  return recs;
}

export interface DecisionResult {
  tasks: Task[];
  recommendation: Recommendation;
}

/**
 * Apply the user's decision. Only 'approved' changes tasks; 'undone' restores
 * exactly what was there before an approved move, and changes nothing for a
 * suggestion that was never approved. Rejects an approval that would overlap a fixed event.
 */
export function decide(rec: Recommendation, decision: 'approved' | 'dismissed' | 'undone', tasks: Task[], events: FixedEvent[], at: Instant): DecisionResult {
  const recommendation: Recommendation = { ...rec, decision, decidedAt: at };
  if (rec.kind === 'start_now' || rec.kind === 'calibrate' || decision === 'dismissed') return { tasks, recommendation };
  if (decision === 'approved') {
    if (rec.proposedStart == null || rec.proposedEnd == null) throw new Error('A move recommendation needs a proposed time.');
    const clash = events.find(e => e.start < rec.proposedEnd! && rec.proposedStart! < e.end);
    if (clash) throw new Error(`Proposed time overlaps “${clash.title}”. Fixed events are never moved.`);
    return { tasks: tasks.map(t => (t.id === rec.taskId ? { ...t, scheduledAt: rec.proposedStart, snoozedUntil: undefined, updatedAt: at } : t)), recommendation };
  }
  if (rec.decision !== 'approved') return { tasks, recommendation };
  return {
    tasks: tasks.map(t => (t.id === rec.taskId ? { ...t, scheduledAt: rec.previousStart ?? undefined, updatedAt: at } : t)),
    recommendation,
  };
}
