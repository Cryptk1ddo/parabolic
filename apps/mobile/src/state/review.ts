/** The review queue on Home: suggestions waiting for approval, in the order the engine gave them. Pure. */
import { WEEKDAY_SHORT, dayDiff, formatHM, toWall, type Instant, type Recommendation, type Task } from '@parabolic/shared';
import { isTaskRecommendation, type TaskRecommendation } from './recommendations';

/** What a suggestion would do, which sets its colour: move (indigo), later (amber), start now (cyan). */
export type ReviewTone = 'move' | 'later' | 'start';

export interface ReviewItem {
  rec: TaskRecommendation;
  task: Task;
  tone: ReviewTone;
  /** Inside the circle: "13:00", "Tmrw", "Fri" or "Now". */
  badge: string;
  /** Under the circle: one short word or two. */
  label: string;
}

/** A label that fits under a 60 pt circle: the title when it is short, otherwise its last word ("Draft quarterly report" → "Report"). */
export function shortLabel(title: string): string {
  const t = title.trim();
  if (t.length <= 10) return t;
  const last = t.split(/\s+/).pop() ?? t;
  return last.charAt(0).toUpperCase() + last.slice(1);
}

function badgeFor(rec: TaskRecommendation, now: Instant, tz: string): string {
  if (rec.proposedStart == null) return rec.kind === 'start_now' ? 'Now' : '—';
  const d = dayDiff(now, rec.proposedStart, tz);
  if (d === 0) return formatHM(rec.proposedStart, tz);
  if (d === 1) return 'Tmrw';
  return WEEKDAY_SHORT[toWall(rec.proposedStart, tz).weekday] ?? formatHM(rec.proposedStart, tz);
}

/**
 * What the review row holds: the adjustments waiting for approval, then the engine's "start now" for the top task.
 * The start-now drops out once it was decided today (its id changes with the clock, so it is matched by task), and
 * when an adjustment already concerns the same task.
 */
export function reviewSuggestions(pending: Recommendation[], startNow: Recommendation | null, decided: Recommendation[], now: Instant, tz: string): TaskRecommendation[] {
  const adjustments = pending.filter(isTaskRecommendation);
  if (!startNow || !isTaskRecommendation(startNow)) return adjustments;
  const done = decided.some(d => d.kind === 'start_now' && d.taskId === startNow.taskId && d.decidedAt != null && dayDiff(d.decidedAt, now, tz) === 0);
  const dup = adjustments.some(p => p.taskId === startNow.taskId);
  return done || dup ? adjustments : [...adjustments, startNow];
}

export function reviewQueue(pending: Recommendation[], tasks: Task[], now: Instant, tz: string): ReviewItem[] {
  const byId = new Map(tasks.map(t => [t.id, t]));
  return pending.filter(isTaskRecommendation).flatMap(rec => {
    const task = byId.get(rec.taskId);
    if (!task) return [];
    const tone: ReviewTone = rec.kind === 'start_now' ? 'start' : rec.kind === 'defer_to_tomorrow' ? 'later' : 'move';
    return [{ rec, task, tone, badge: badgeFor(rec, now, tz), label: shortLabel(task.title) }];
  });
}
