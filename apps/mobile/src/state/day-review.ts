/**
 * What did not happen, and the day in review (PAR-163). Pure. A planned time that passes does not move or drop the
 * task (rule 4): it is listed as missed until the person does it, gives it a new time or puts it back in the queue.
 */
import { MINUTE, dayDiff, minuteOfDay, type FocusSession, type Id, type Instant, type Task } from '@parabolic/shared';
import type { PlanBlock } from '@parabolic/scheduler';

const open = (t: Task) => t.status === 'todo' || t.status === 'in_progress';

/**
 * Open tasks whose planned time is over, earliest first. A snoozed task waits until its snooze ends, and the task
 * being focused on (`focusing`, PAR-164) is happening, not missed.
 */
export function missedTasks(tasks: Task[], now: Instant, focusing?: Id): (Task & { scheduledAt: Instant })[] {
  return pastTasks(tasks, now, focusing).filter(t => !snoozed(t, now));
}

export const snoozed = (t: Task, now: Instant) => t.snoozedUntil != null && t.snoozedUntil > now;

/** The missed tasks and the snoozed ones among them, which the Timeline still draws so that they are never nowhere. */
export function pastTasks(tasks: Task[], now: Instant, focusing?: Id): (Task & { scheduledAt: Instant })[] {
  return tasks
    .filter((t): t is Task & { scheduledAt: Instant } => open(t) && t.scheduledAt != null
      && t.id !== focusing && t.scheduledAt + t.estimateMin * MINUTE <= now)
    .sort((a, b) => a.scheduledAt - b.scheduledAt);
}

const TOMORROW_SHOWN = 3;

export function dayReview(a: { now: Instant; tz: string; tasks: Task[]; sessions: FocusSession[]; plans: PlanBlock[][]; focusing?: Id }): {
  done: Task[]; focusMin: number; missed: Task[]; tomorrow: { title: string; start: Instant }[];
} {
  const { now, tz } = a;
  const today = (t: Instant) => dayDiff(now, t, tz) === 0;
  return {
    done: a.tasks.filter(t => t.status === 'done' && t.completedAt != null && today(t.completedAt)),
    focusMin: a.sessions.filter(s => today(s.endedAt)).reduce((sum, s) => sum + s.activeMin, 0),
    missed: missedTasks(a.tasks, now, a.focusing),
    // Breaks and open time are not things to look ahead to, and neither is a day-long event.
    tomorrow: a.plans.flat()
      .filter(b => (b.type === 'task' || b.type === 'event') && dayDiff(now, b.start, tz) === 1 && b.end - b.start < 23 * 60 * MINUTE)
      .sort((x, y) => x.start - y.start)
      .slice(0, TOMORROW_SHOWN)
      .map(b => ({ title: b.title, start: b.start })),
  };
}

/** The quiet "Review today" row: after the workday, and only when something was planned, done or missed today. */
export function showReviewRow(a: { now: Instant; tz: string; workdayEnd: number; tasks: Task[]; sessions: FocusSession[] }): boolean {
  const { now, tz } = a;
  if (minuteOfDay(now, tz) < a.workdayEnd) return false;
  const today = (t: Instant | undefined) => t != null && dayDiff(now, t, tz) === 0;
  return a.sessions.some(s => today(s.endedAt))
    || a.tasks.some(t => (t.status === 'done' ? today(t.completedAt) : open(t) && today(t.scheduledAt)));
}
