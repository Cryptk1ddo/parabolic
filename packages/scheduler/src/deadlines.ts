/**
 * When the tasks cannot all be done by their deadlines, the planner says so and asks (decision of 2026-11-17 on
 * PAR-153). `findDeadlineConflict` reads the plan as `planDays` makes it, names the tasks that would be late, and
 * suggests what to let slip, least important first. It changes nothing. Only `decideDeadlineConflict(…, 'accepted')`
 * changes tasks, and the caller keeps the task list from before to undo it exactly (rule 4).
 *
 * `planDays` itself is not changed: no task is ever left out or moved because of a deadline without the person's answer.
 */
import { MINUTE, addDays, startOfDay, type Id, type Instant, type Task } from '@parabolic/shared';
import { planDays, type EngineInput, type PlanBlock, type PlanOptions } from './engine';

export interface DeadlineSlip {
  taskId: Id;
  /**
   * Set when holding this task back is what lets others make their deadlines: it is not planned before this time.
   * Not set when the task is late whatever is done, and the person is only asked to accept that.
   */
  until?: Instant;
}

export interface DeadlineConflict {
  /** The same for the same late tasks and the same suggestion, so an answer can be remembered. */
  id: string;
  /** Due inside the planned days and not finished by their deadline in the plan as it stands. */
  late: Id[];
  /** What to let slip, least important first. Nothing here happens until the person accepts. */
  slip: DeadlineSlip[];
  /** Tasks that were late, or would have been, and make their deadline if the suggestion is accepted. */
  fit: Id[];
  /** Why this suggestion, in one sentence (rule 5). */
  reason: string;
}

/** Most tasks tried as "could this one give way", least important first, and most rounds: keeps the search short on a long list. */
const MAX_CANDIDATES = 6;
const MAX_ROUNDS = 4;

const isOpen = (t: Task) => t.status === 'todo' || t.status === 'in_progress';

/** When each planned task ends, across the planned days. */
function ends(plan: PlanBlock[][]): Map<Id, Instant> {
  const out = new Map<Id, Instant>();
  for (const day of plan) for (const b of day) if (b.type === 'task' && b.taskId != null) out.set(b.taskId, b.end);
  return out;
}

/** Least important first; of two as important, the longer, then by id: a fixed order, so the suggestion never flickers. */
const leastFirst = (a: Task, b: Task) => a.importance - b.importance || b.estimateMin - a.estimateMin || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** `basePlan`: the plan for these same arguments, when the caller already has it, so it is not worked out twice. */
export function findDeadlineConflict(
  input: EngineInput, days: number, opts: PlanOptions = {}, accepted: readonly Id[] = [], basePlan?: PlanBlock[][],
): DeadlineConflict | null {
  const tz = input.settings.timeZone;
  const horizonEnd = addDays(startOfDay(input.now, tz), days, tz);
  // Tasks whose deadline the plan can speak for: open, due inside the planned days, with no time the person fixed
  // themselves, and not already accepted as late.
  const watched = input.tasks.filter(t => isOpen(t) && t.deadline != null && t.deadline > input.now && t.deadline <= horizonEnd
    && t.scheduledAt == null && !accepted.includes(t.id));
  if (!watched.length) return null;

  const lateIn = (tasks: Task[], skip: ReadonlySet<Id>): Task[] => {
    const end = ends(tasks === input.tasks ? basePlan ?? planDays(input, days, opts) : planDays({ ...input, tasks }, days, opts));
    return watched.filter(t => !skip.has(t.id) && !((end.get(t.id) ?? Infinity) <= (t.deadline as Instant)));
  };
  const weight = (list: Task[]) => list.reduce((n, t) => n + t.importance, 0);

  const late0 = lateIn(input.tasks, new Set());
  if (!late0.length) return null;

  let tasks = input.tasks;
  let late = late0;
  const slip: DeadlineSlip[] = [];
  const slipped = new Set<Id>();
  const pool = [...watched].sort(leastFirst).slice(0, MAX_CANDIDATES);

  for (let round = 0; round < MAX_ROUNDS && late.length; round++) {
    const until = Math.max(...late.map(t => t.deadline as Instant));
    // Something on time that matters less than what it would save, held back until the late tasks are due.
    let moved = false;
    for (const c of pool) {
      if (slipped.has(c.id) || late.some(t => t.id === c.id)) continue;
      const held = tasks.map(t => (t.id === c.id ? { ...t, snoozedUntil: Math.max(t.snoozedUntil ?? 0, until) } : t));
      const skip = new Set(slipped).add(c.id);
      const after = lateIn(held, skip);
      // Importance-weighted: letting it slip must cost less than the lateness it removes.
      if (weight(after) + c.importance < weight(late)) {
        tasks = held; late = after; slipped.add(c.id); slip.push({ taskId: c.id, until });
        moved = true;
        break;
      }
    }
    if (moved) continue;
    // Nothing less important can give way: the least important late task is late whatever is done.
    const l = [...late].sort(leastFirst)[0] as Task; // `late` is not empty here
    slipped.add(l.id); slip.push({ taskId: l.id });
    late = late.filter(t => t.id !== l.id);
  }
  // Out of rounds: whatever is still late is shown too. Nothing is ever left out of the question.
  for (const t of [...late].sort(leastFirst)) { slipped.add(t.id); slip.push({ taskId: t.id }); }

  const stillOnTime = new Set(lateIn(tasks, slipped).map(t => t.id));
  const involved = new Set([...late0.map(t => t.id), ...slip.map(s => s.taskId)]);
  const fit = watched.filter(t => involved.has(t.id) && !slipped.has(t.id) && !stillOnTime.has(t.id)).map(t => t.id);
  const giving = slip.filter(s => s.until != null).length;
  const reason = fit.length
    ? `Not everything fits before it is due. Holding back the least important ${giving === 1 ? 'task' : 'tasks'} lets ${fit.length === 1 ? 'the other' : `the other ${fit.length}`} finish on time.`
    : 'There is not enough open time before the deadline, and nothing less important could give way.';
  return {
    id: `late:${late0.map(t => t.id).sort().join(',')}|slip:${slip.map(s => `${s.taskId}@${s.until ?? ''}`).join(',')}`,
    late: late0.map(t => t.id), slip, fit, reason,
  };
}

/**
 * The person's answer. `accepted` holds back the tasks the suggestion moves and returns the ids now knowingly late,
 * for the caller to remember so it does not ask again. `declined` changes nothing.
 */
export function decideDeadlineConflict(conflict: DeadlineConflict, decision: 'accepted' | 'declined', tasks: Task[], at: Instant): { tasks: Task[]; accepted: Id[] } {
  if (decision === 'declined') return { tasks, accepted: [] };
  const until = new Map(conflict.slip.filter(s => s.until != null).map(s => [s.taskId, s.until as Instant]));
  return {
    tasks: tasks.map(t => (until.has(t.id) && isOpen(t) ? { ...t, snoozedUntil: Math.max(t.snoozedUntil ?? 0, until.get(t.id) as Instant), updatedAt: at } : t)),
    accepted: conflict.slip.map(s => s.taskId),
  };
}

/** How long before its deadline a task ends in a plan, in minutes; negative when late, null when it is not planned. */
export function slackMin(plan: PlanBlock[][], task: Task): number | null {
  const end = ends(plan).get(task.id);
  return end == null || task.deadline == null ? null : Math.round((task.deadline - end) / MINUTE);
}
