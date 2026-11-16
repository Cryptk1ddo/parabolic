/**
 * Deadline-guarded planner (PAR-153), a prototype. Not exported by the engine and not called by the app.
 *
 * It is `planDays` with one extra rule. Before each placement it works out which deadlines can still be met
 * (the same count as the floor in `plan-quality.ts`) and how much spare room each has. A candidate whose
 * minutes would use up room that an earlier deadline needs is set aside for that slot; the best-scoring of the
 * rest is placed, by the same score and tie-break as `planDays`. With the guard off it is `planDays` exactly.
 *
 * Rules kept: fixed events and approved times are never moved (rule 3), the output is a plan to show, not a
 * change (rule 4), and every placement the guard changed carries its reason (rule 5). Pure: no clock, no I/O.
 */
import { MINUTE, addDays, dayDiff, startOfDay, type Id, type Instant, type Task } from '@parabolic/shared';
import {
  BREAK_AFTER_MIN, BREAK_MIN, DEADLINE_IN_WINDOW_BONUS, freeIntervals, scoreBounds, scoreTask, unblocksIndex,
  type EngineInput, type Interval, type PlanBlock, type PlanOptions,
} from '../src';

export interface GuardedOptions extends PlanOptions {
  /** False gives `planDays` exactly. Default true. */
  guard?: boolean;
}

/** One placement the guard changed. */
export interface GuardNote {
  /** The task placed. */
  taskId: Id;
  /** The task the score alone would have placed in that slot. */
  insteadOf: Id;
  /** The task whose deadline had the least room to spare. */
  protects: Id;
  /** Why, in plain words. */
  reason: string;
}

export interface GuardedPlan {
  plan: PlanBlock[][];
  notes: GuardNote[];
}

const isOpen = (t: Task) => t.status === 'todo' || t.status === 'in_progress';

export function planDaysGuarded(input: EngineInput, days = 2, opts: GuardedOptions = {}): PlanBlock[][] {
  return planGuarded(input, days, opts).plan;
}

export function planGuarded(input: EngineInput, days = 2, opts: GuardedOptions = {}): GuardedPlan {
  const { now, settings, tasks, events } = input;
  const tz = settings.timeZone;
  const guard = opts.guard !== false;
  const budgetMin = opts.budgetMin ?? Infinity;
  const placed = new Set<Id>();
  let last = input.lastProjectId;
  const open = tasks.filter(isOpen);
  const byId = new Map<Id, Task>();
  for (const t of tasks) if (!byId.has(t.id)) byId.set(t.id, t);
  const unblocksOf = unblocksIndex(open);
  let pending = open.filter(t => t.scheduledAt == null);
  const out: PlanBlock[][] = [];
  const notes: GuardNote[] = [];

  /* The free time of every planned day, found once: the guard needs the days ahead as well as today. */
  const dayStarts: Instant[] = [];
  const free: Interval[][] = [];
  for (let d = 0; d < days; d++) {
    const dayStart = d === 0 ? startOfDay(now, tz) : addDays(now, d, tz);
    const from = d === 0 ? Math.ceil(now / (5 * MINUTE)) * 5 * MINUTE : dayStart;
    dayStarts.push(dayStart);
    free.push(freeIntervals(dayStart, from, events, tasks, settings));
  }
  const horizonEnd = addDays(now, days, tz);

  /**
   * The deadline a task has to be finished by for its own sake or for a task that waits on it:
   * a blocker of a task due at 17:00 that takes an hour is itself due at 16:00.
   */
  const dueMemo = new Map<Id, number>();
  const visiting = new Set<Id>();
  const dueOf = (t: Task): number => {
    const known = dueMemo.get(t.id);
    if (known != null) return known;
    if (visiting.has(t.id)) return Infinity; // a dependency loop: no deadline is passed round it
    visiting.add(t.id);
    let due = t.deadline ?? Infinity;
    for (const x of unblocksOf.get(t.id) ?? []) due = Math.min(due, dueOf(x) - x.estimateMin * MINUTE);
    visiting.delete(t.id);
    dueMemo.set(t.id, due);
    return due;
  };

  /** Free minutes of day `d` between `lower` and `upper`. */
  const freeBetween = (d: number, lower: Instant, upper: Instant) => {
    let ms = 0;
    for (const iv of free[d] ?? []) ms += Math.max(0, Math.min(iv.end, upper) - Math.max(iv.start, lower));
    return Math.floor(ms / MINUTE);
  };

  for (let d = 0; d < days; d++) {
    const dayStart = dayStarts[d]!; // one entry per planned day, filled above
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

    let budget = budgetMin;

    /** Minutes that can still be planned between `cur` and `due`: today's remaining budget and free time, then each later day's. */
    const roomBefore = (cur: Instant, due: Instant) => {
      let room = Math.min(budget, freeBetween(d, cur, due));
      for (let k = d + 1; k < days && dayStarts[k]! < due; k++) room += Math.min(budgetMin, freeBetween(k, -Infinity, due)); // k < days
      return room;
    };

    /**
     * For this slot: the deadlines that can still all be met, and for a candidate, the most minutes it may take
     * without making one of them late. A task due no later than every tight deadline costs them nothing.
     */
    const spareFor = (cur: Instant): ((t: Task) => { spare: number; protects?: Task }) => {
      const due = pending.map(t => ({ t, due: dueOf(t) })).filter(x => x.due < horizonEnd).sort((a, b) => a.due - b.due || a.t.id.localeCompare(b.t.id));
      // Moore-Hodgson, as in the floor: take by deadline, and when they no longer fit, give up the longest.
      let kept: { t: Task; due: number; room: number }[] = [];
      let total = 0;
      for (const x of due) {
        const room = roomBefore(cur, x.due);
        kept.push({ ...x, room });
        total += x.t.estimateMin;
        if (total > room) {
          let longest = 0;
          kept.forEach((k, i) => { if (k.t.estimateMin > kept[longest]!.t.estimateMin) longest = i; }); // `kept` is not empty
          total -= kept[longest]!.t.estimateMin;
          kept = kept.filter((_, i) => i !== longest);
        }
      }
      // Spare room of each kept deadline, counting every kept task due at or before it; then the least so far.
      const least: { due: number; spare: number; protects: Task }[] = [];
      let sum = 0;
      for (let i = 0; i < kept.length; i++) {
        const k = kept[i]!; // i < kept.length
        sum += k.t.estimateMin;
        if (kept[i + 1]?.due === k.due) continue; // same deadline: judged together at the last of them
        const spare = k.room - sum;
        const prev = least[least.length - 1];
        least.push(prev && prev.spare <= spare ? { ...prev, due: k.due } : { due: k.due, spare, protects: k.t });
      }
      const keptIds = new Set(kept.map(k => k.t.id));
      return t => {
        // A task whose own deadline can still be met only takes room from deadlines before its own.
        const limit = keptIds.has(t.id) ? dueOf(t) : Infinity;
        let hit: { spare: number; protects: Task } | undefined;
        for (const l of least) {
          if (l.due >= limit) break;
          hit = l;
        }
        return hit ?? { spare: Infinity };
      };
    };

    for (const iv of free[d] ?? []) {
      let cur = iv.start;
      while (iv.end - cur >= settings.minWindowMin * MINUTE) {
        const remain = Math.round((iv.end - cur) / MINUTE);
        const cands = pending.filter(t => t.estimateMin <= remain && t.estimateMin <= budget
          && !(t.snoozedUntil != null && t.snoozedUntil > cur) && ready(t));
        if (!cands.length) break;
        const capacity = input.capacity.at(cur);
        const ctx = { now: cur, windowMin: remain, capacity, lastProjectId: last, openTasks: open, unblocksOf, weights: input.weights };
        const bonusOf = (t: Task) => (t.deadline != null && t.deadline >= cur && t.deadline <= iv.end ? DEADLINE_IN_WINDOW_BONUS : 0);
        /** The best of a list by the planner's score and tie-break, scoring exactly only those that could still win. */
        const bestOf = (list: Task[]): Task | undefined => {
          const most: number[] = [];
          let floor = -Infinity;
          for (const t of list) {
            const b = scoreBounds(t, ctx);
            const bonus = bonusOf(t);
            most.push(b.max + bonus);
            if (b.min + bonus > floor) floor = b.min + bonus;
          }
          let best: Task | undefined;
          let bestScore = -Infinity;
          list.forEach((t, i) => {
            if (most[i]! < floor) return; // `most` has one entry per task in the list
            const score = scoreTask(t, ctx).score + bonusOf(t);
            if (score > bestScore || (score === bestScore && best && t.id < best.id)) {
              bestScore = score;
              best = t;
            }
          });
          return best;
        };

        const byScore = bestOf(cands)!; // `cands` is not empty
        let t = byScore;
        if (guard) {
          const spare = spareFor(cur);
          const cost = spare(byScore);
          if (byScore.estimateMin > cost.spare) {
            // If nothing is safe, the score decides as before: an empty slot would help no deadline.
            const safe = bestOf(cands.filter(c => c.estimateMin <= spare(c).spare));
            if (safe && cost.protects) {
              t = safe;
              notes.push({
                taskId: t.id, insteadOf: byScore.id, protects: cost.protects.id,
                reason: t.id === cost.protects.id
                  ? `Placed ahead of "${byScore.title}": this is the last room left before its deadline.`
                  : `Placed ahead of "${byScore.title}", which would have used the time "${cost.protects.title}" needs before its deadline.`,
              });
            }
          }
        }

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
  return { plan: out, notes };
}
