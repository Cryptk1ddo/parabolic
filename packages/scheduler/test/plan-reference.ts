/**
 * The day planner as it was before PAR-144, kept word for word as the reference the faster planner must match.
 * It rescans and rescores every open task for each placement, so it is slow on long task lists. Tests only.
 */
import { MINUTE, addDays, dayDiff, startOfDay, type Id, type Task } from '@parabolic/shared';
import {
  BREAK_AFTER_MIN, BREAK_MIN, DEADLINE_IN_WINDOW_BONUS, freeIntervals, scoreTask, type EngineInput, type PlanBlock, type PlanOptions,
} from '../src';

const isOpen = (t: Task) => t.status === 'todo' || t.status === 'in_progress';

export function planDaysReference(input: EngineInput, days = 2, opts: PlanOptions = {}): PlanBlock[][] {
  const { now, settings, tasks, events } = input;
  const tz = settings.timeZone;
  const placed = new Set<Id>();
  let last = input.lastProjectId;
  const open = tasks.filter(isOpen);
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
      const b = tasks.find(x => x.id === id);
      return !b || !isOpen(b) || placed.has(id);
    });

    let budget = opts.budgetMin ?? Infinity;
    for (const iv of freeIntervals(dayStart, from, events, tasks, settings)) {
      let cur = iv.start;
      while (iv.end - cur >= settings.minWindowMin * MINUTE) {
        const remain = Math.round((iv.end - cur) / MINUTE);
        const cands = open.filter(t => !placed.has(t.id) && ready(t) && t.estimateMin <= remain && t.estimateMin <= budget
          && !(t.snoozedUntil != null && t.snoozedUntil > cur) && t.scheduledAt == null);
        if (!cands.length) break;
        const capacity = input.capacity.at(cur);
        let best: Task | undefined;
        let bestScore = -Infinity;
        for (const t of cands) {
          const s = scoreTask(t, { now: cur, windowMin: remain, capacity, lastProjectId: last, openTasks: open, weights: input.weights });
          const bonus = t.deadline != null && t.deadline >= cur && t.deadline <= iv.end ? DEADLINE_IN_WINDOW_BONUS : 0;
          const total = s.score + bonus;
          if (total > bestScore || (total === bestScore && best && t.id < best.id)) {
            bestScore = total;
            best = t;
          }
        }
        const t = best!;
        blocks.push({ id: `task:${t.id}`, type: 'task', start: cur, end: cur + t.estimateMin * MINUTE, title: t.title, taskId: t.id });
        placed.add(t.id);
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
