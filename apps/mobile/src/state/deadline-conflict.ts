/**
 * The words for a deadline conflict (PAR-153): the row on Home and the question on its sheet. Pure, so the copy is
 * tested. The conflict itself comes from the engine (`findDeadlineConflict`); nothing here decides anything.
 */
import { formatDeadline, type Id, type Instant, type Task } from '@parabolic/shared';
import type { DeadlineConflict } from '@parabolic/scheduler';

const count = (n: number) => `${n} ${n === 1 ? 'task' : 'tasks'}`;

/** The row in Home's activity list. It opens the question. */
export function conflictRow(c: DeadlineConflict, tasks: Task[]): { title: string; detail: string } {
  const first = tasks.find(t => t.id === c.late[0]);
  const title = c.late.length === 1 && first ? first.title : `${count(c.late.length)} can’t all be done in time`;
  return { title, detail: c.late.length === 1 ? 'won’t be done by its deadline. Needs your answer' : 'Needs your answer' };
}

export interface ConflictLine { id: Id; title: string; detail: string }
export interface ConflictWords {
  title: string;
  reason: string;
  /** Tasks that finish on time if the person accepts. */
  fit: ConflictLine[];
  /** Tasks that would be late, least important first, each with what accepting does to it. */
  slip: ConflictLine[];
  accept: string;
  note: string;
}

/** Everything the sheet shows. `now` and `tz` word the deadlines the way the rest of the app does. */
export function conflictWords(c: DeadlineConflict, tasks: Task[], now: Instant, tz: string): ConflictWords {
  const byId = new Map(tasks.map(t => [t.id, t]));
  /** "today 13:00", "tomorrow", "Thu", "24 Nov": a deadline as it reads inside a sentence. */
  const when = (at: Instant) => formatDeadline(at, now, tz).replace(/^(Today|Tomorrow)/, w => w.toLowerCase());
  const due = (t: Task | undefined) => (t?.deadline != null ? `Due ${when(t.deadline)}.` : '');
  const line = (id: Id, detail: (t: Task | undefined) => string): ConflictLine => ({ id, title: byId.get(id)?.title ?? 'A task', detail: detail(byId.get(id)).trim() });
  const fit = c.fit.map(id => line(id, t => `Done in time. ${due(t)}`));
  const slip = c.slip.map(s => line(s.taskId, t => (s.until != null
    ? `Waits until ${when(s.until)}, so it will be late. ${due(t)}`
    : `Doesn’t fit before it is due, whatever else moves. ${due(t)}`)));
  const n = c.slip.length;
  return {
    title: fit.length ? `${count(fit.length)} ${fit.length === 1 ? 'fits' : 'fit'}, ${count(n)} would slip. OK?` : `${count(n)} can’t be done in time. OK?`,
    reason: c.reason,
    fit, slip,
    accept: n === 1 ? 'Let it slip' : `Let ${n} slip`,
    note: 'Nothing changes until you answer. You can undo it.',
  };
}
