/**
 * Delegate: what could be handed to an assistant, and the brief the Chat tab opens with. Pure and
 * computed on the phone from tasks and the calendar. No health data is read here, and nothing in
 * this file talks to a provider.
 */
import { dayDiff, formatHM, type FixedEvent, type Instant, type Task } from '@parabolic/shared';

export type Level = 'full' | 'draft' | 'confirm' | 'no';
export interface Delegability { level: Level; label: string; reason: string }

const WRITING = /\b(draft|write|summar\w*|research|compile|outline|report|compare|search|shortlist|proofread|translate)\b/i;
const ACTING = /\b(book|order|buy|pay|send|invoice|reserve|submit|file)\b/i;

/** Whether, and how far, a task could be handed off. Rule-based and explained; it never reads the calendar or health data. */
export function delegability(t: Task): Delegability {
  if (t.status === 'done' || t.status === 'archived') return { level: 'no', label: 'Done', reason: 'Already finished.' };
  if (t.kind === 'physical') return { level: 'no', label: 'Yours', reason: 'Needs you in person.' };
  if (ACTING.test(t.title)) return { level: 'confirm', label: 'You confirm', reason: 'It can prepare this; you confirm the sending, booking or payment.' };
  if (t.kind === 'comms') return { level: 'draft', label: 'Draft only', reason: 'Needs your voice. It can draft.' };
  if (t.kind === 'admin' || WRITING.test(t.title)) return { level: 'full', label: 'Fully delegable', reason: 'Routine work with a clear result.' };
  return { level: 'no', label: 'Yours', reason: 'Needs your own thinking.' };
}

export interface BriefLine { tag: string; text: string }

/** The Chat tab's first message: the day in a few lines, each with a bold lead. Empty when there is nothing to say. */
export function morningBrief(a: {
  now: Instant; tz: string; tasks: Task[]; events: FixedEvent[]; top?: { title: string; reason: string };
}): BriefLine[] {
  const { now, tz, tasks, events, top } = a;
  const open = tasks.filter(t => t.status === 'todo' || t.status === 'in_progress');
  const lines: BriefLine[] = [];
  if (top) lines.push({ tag: top.title, text: top.reason });
  const due = open.filter(t => t.deadline != null && dayDiff(now, t.deadline, tz) === 0);
  if (due.length) lines.push({ tag: 'Due today', text: due.slice(0, 3).map(t => t.title).join(', ') + (due.length > 3 ? ` and ${due.length - 3} more.` : '.') });
  const next = events.filter(e => e.start > now && dayDiff(now, e.start, tz) === 0).sort((x, y) => x.start - y.start)[0];
  if (next) lines.push({ tag: next.title, text: `starts at ${formatHM(next.start, tz)}.` });
  const handable = open.filter(t => delegability(t).level !== 'no').length;
  if (handable) lines.push({ tag: 'Could be handed off', text: `${handable} ${handable === 1 ? 'task' : 'tasks'}. See the Tasks tab.` });
  return lines;
}

/** Open tasks that could be handed off, most important and urgent first. */
export function suggestions(tasks: Task[], limit = 6): { task: Task; d: Delegability }[] {
  return tasks
    .map(task => ({ task, d: delegability(task) }))
    .filter(x => x.d.level !== 'no')
    .sort((x, y) => y.task.importance * y.task.urgency - x.task.importance * x.task.urgency)
    .slice(0, limit);
}
