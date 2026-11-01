/**
 * The next occurrence of a repeating task, made when one is done. Pure. It is a new task, hidden until its day, with the
 * same time of day for its deadline and planned start; a planned start that would overlap protected time is dropped,
 * so a repeat never lands on a fixed event.
 */
import { placementConflicts } from '@parabolic/scheduler';
import { atMinuteOfDay, minuteOfDay, nextOccurrence, type EngineSettings, type FixedEvent, type Id, type Instant, type Task } from '@parabolic/shared';

/** Occurrences share the first task's id as a stem, so they read as one series. */
const stem = (id: Id) => id.split('~')[0]!;

export function nextInstance(task: Task, a: { at: Instant; settings: EngineSettings; events: FixedEvent[]; tasks: Task[] }): Task | null {
  if (!task.repeat) return null;
  const tz = a.settings.timeZone;
  // Counted from the later of now and the day it was meant for, so finishing early never makes two for one day.
  const from = Math.max(a.at, task.scheduledAt ?? 0, task.deadline != null && task.deadline < a.at + 7 * 86_400_000 ? task.deadline : 0);
  const day = nextOccurrence(task.repeat, from, tz);
  const id = `${stem(task.id)}~${day}`;
  if (a.tasks.some(t => t.id === id)) return null;
  const sameTime = (t: Instant | undefined) => (t == null ? undefined : atMinuteOfDay(day, minuteOfDay(t, tz), tz));
  let scheduledAt = sameTime(task.scheduledAt);
  if (scheduledAt != null && placementConflicts(scheduledAt, task.estimateMin, a.events, a.tasks).length) scheduledAt = undefined;
  const next: Task = {
    ...task,
    id,
    status: 'todo',
    steps: task.steps.map(s => ({ ...s, done: false })),
    skipCount: 0,
    dependsOn: [],
    deadline: sameTime(task.deadline),
    scheduledAt,
    snoozedUntil: atMinuteOfDay(day, a.settings.workdayStart, tz),
    createdAt: a.at,
    updatedAt: a.at,
  };
  delete next.completedAt;
  delete next.remaining;
  return next;
}

/**
 * The tasks with the next occurrence added, when `before` (the task as it was, with its planned time) repeats and is
 * now done in `tasks`.
 */
export function withNextOccurrence(tasks: Task[], before: Task | undefined, a: { at: Instant; settings: EngineSettings; events: FixedEvent[] }): Task[] {
  if (!before || tasks.find(x => x.id === before.id)?.status !== 'done') return tasks;
  const next = nextInstance(before, { ...a, tasks });
  return next ? [...tasks, next] : tasks;
}
