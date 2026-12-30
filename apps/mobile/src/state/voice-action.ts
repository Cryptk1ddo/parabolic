/**
 * What a spoken command would do, worked out before anything is written. Pure: the time and zone come from the engine
 * input. A target is never guessed, and a time the person named or picked is never swapped for another.
 */
import { dayLabel, matchTitle, parseVoice, titleScore, type SpokenWhen, type VoiceIntent, type VoiceProblem } from '@parabolic/capture';
import { blockersOf, nearestSlots, placementConflicts, proposeMove, slotAt, workdayBounds, type EngineInput, type PlanBlock } from '@parabolic/scheduler';
import {
  MINUTE, MONTH_NAMES, addDays, atMinuteOfDay, dayDiff, formatDuration, formatHM, minuteOfDay, repeatLabel, startOfDay, toWall,
  type Id, type Instant, type Recommendation, type Task,
} from '@parabolic/shared';
import type { VoiceLang } from '../voice/language';
import { liveFocus, type ActiveFocus } from './active-focus';
import { captureDraft, type CaptureDraft } from './capture';
import { dictatedTitle } from './fab-hold';

export type { VoiceLang };

/** What was said, on its way to the card. Memory only: never a route param, the store or a log (AGENTS.md rule 7). */
export interface Utterance { text: string; lang: VoiceLang; sure: boolean }

/** Silence, or words that hold no title and no command, such as “add” or “...”: there is nothing to show. */
export function saidNothing(text: string, lang: VoiceLang, c: { now: Instant; tz: string }): boolean {
  const intent = parseVoice(text, lang, c);
  return intent.kind === 'capture' && !dictatedTitle(intent.text);
}

export interface Fingerprint { updatedAt: Instant; scheduledAt: Instant | null; estimateMin: number }

export type VoicePreview =
  | { kind: 'move'; carry: boolean; task: Task; rec: Recommendation; seen: Fingerprint; before: string; after: string; notes: string[] }
  | { kind: 'times'; task: Task; why: string; options: Instant[] }
  | { kind: 'focus'; task: Task; before: string; after: string; notes: string[] }
  | { kind: 'pick'; intent: 'move' | 'focus' | 'carry'; why: string; tasks: Task[] }
  | { kind: 'problem'; title: string; detail: string; meant?: string }
  | { kind: 'capture'; text: string; draft: CaptureDraft | null };

export interface VoiceWorld { input: EngineInput; todayPlan: PlanBlock[]; activeFocus: ActiveFocus | null }

type Problem = Extract<VoicePreview, { kind: 'problem' }>;
type Command = Extract<VoiceIntent, { kind: 'move' | 'focus' | 'carry' }>;

const PROBLEMS: Record<VoiceProblem, [title: string, detail: string]> = {
  no_target: ['Which task?', 'Say the task’s name after the command.'],
  no_when: ['When?', 'Say a day or a time, such as “tomorrow at 15:00”.'],
  bad_when: ['I didn’t get the time', 'Say the day or time again, such as “tomorrow at 15:00”.'],
  many: ['One change at a time', 'Say one change, then hold again for the next.'],
  unsupported: ['Voice can’t delete', 'Open the task to delete it.'],
  unsure: ['Did you mean this?', 'Part of the command was unclear.'],
};

const isOpen = (t: Task) => t.status === 'todo' || t.status === 'in_progress';
const problem = (title: string, detail: string): Problem => ({ kind: 'problem', title, detail });

/**
 * Open tasks a command can mean: those in today's plan, those timed today or earlier, and the one in the open focus
 * session. A task planned only for a later day is never one.
 */
export function voiceTargets(w: VoiceWorld): Task[] {
  const { now, settings, tasks } = w.input;
  const planned = new Set(w.todayPlan.map(b => b.taskId));
  return tasks.filter(t => isOpen(t) && (t.scheduledAt != null
    ? dayDiff(now, t.scheduledAt, settings.timeZone) <= 0
    : planned.has(t.id) || w.activeFocus?.taskId === t.id));
}

/** The one rule for what cannot be moved, besides fixed events (which are not tasks). */
export function whyNotMovable(task: Task, w: Pick<VoiceWorld, 'activeFocus'>): string | null {
  return w.activeFocus?.taskId === task.id ? `“${task.title}” is in your open focus session, so it stays where it is.` : null;
}

/** "Today", "Tomorrow", "Friday", "Mon 2 Nov"; a passed day is "Yesterday" or its date. */
function dayName(t: Instant, w: VoiceWorld): string {
  const { now, settings: { timeZone: tz } } = w.input;
  const ahead = dayDiff(now, t, tz);
  const wall = toWall(t, tz);
  const name = ahead >= 0 ? dayLabel(ahead, t, { now, tz })
    : ahead === -1 ? 'yesterday' : `${wall.day} ${MONTH_NAMES[wall.month - 1]?.slice(0, 3)}`;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export const dayTime = (t: Instant, w: VoiceWorld) => `${dayName(t, w)} ${formatHM(t, w.input.settings.timeZone)}`;
const beforeLabel = (task: Task, w: VoiceWorld) => (task.scheduledAt == null ? 'No time yet' : dayTime(task.scheduledAt, w));

/** Weekday names and dates keep their capitals inside a sentence; "today" and "tomorrow" do not. */
const inSentence = (day: string) => (/^(Today|Tomorrow|Yesterday)$/.test(day) ? day.toLowerCase() : day);

/** What the toast says once a move is approved. */
export const movedLine = (start: Instant, w: VoiceWorld) =>
  `Moved to ${inSentence(dayName(start, w))} ${formatHM(start, w.input.settings.timeZone)}. Fixed events untouched.`;

/** The line under a new task's title: when it would go, and what else was read from the words. */
export function draftLine({ slot, repeat, deadline }: CaptureDraft, w: VoiceWorld): string {
  const tz = w.input.settings.timeZone;
  return [
    'Task',
    slot ? `${dayTime(slot.start, w)}–${formatHM(slot.end, tz)}` : 'No time yet',
    ...(repeat ? [repeatLabel(repeat)] : []),
    ...(deadline != null ? [`due ${inSentence(dayName(deadline, w))} ${formatHM(deadline, tz)}`] : []),
  ].join(' · ');
}

/** What an Undo that could not restore everything says (`UndoNote`); silence means the move was put back exactly. */
export const UNDO_NOTE = {
  edited: 'Time put back. Your other changes are kept.',
  kept: 'Not undone: this task has changed since.',
} as const;

function waitingNotes(task: Task, tasks: Task[]): string[] {
  return blockersOf(task, tasks).map(b => `It waits on “${b.title}”.`);
}

/** Why `start` cannot hold the task, naming what is there. */
function whyTaken(task: Task, start: Instant, w: VoiceWorld): string {
  const { now, settings, events, tasks } = w.input;
  const tz = settings.timeZone;
  const when = dayTime(start, w);
  if (start < now) return `${when} has already passed.`;
  const clashes = placementConflicts(start, task.estimateMin, events, tasks, task.id);
  const clash = clashes.find(c => c.kind === 'event') ?? clashes[0];
  if (clash) return `${when} is taken by “${clash.label}”.`;
  const end = start + task.estimateMin * MINUTE;
  const day = workdayBounds(start, settings);
  if (start < day.start || end > day.end) return `${when} is outside your workday (${formatHM(day.start, tz)} to ${formatHM(day.end, tz)}).`;
  return `There is not enough room at ${when}.`;
}

/** Openings on the day of `near`, closest first, other than where the task already is. */
export function openings(task: Task, near: Instant, w: VoiceWorld): Instant[] {
  const { now, settings, events, tasks } = w.input;
  return nearestSlots(near, task.estimateMin, events, tasks, settings, now, { count: 4, days: 1, excludeTaskId: task.id })
    .map(s => s.start)
    .filter(s => s !== task.scheduledAt)
    .slice(0, 3);
}

function times(task: Task, wanted: Instant, w: VoiceWorld): VoicePreview {
  const options = openings(task, wanted, w);
  const full = options.length ? '' : ` No opening that day fits ${formatDuration(task.estimateMin)}.`;
  return { kind: 'times', task, why: `${whyTaken(task, wanted, w)}${full}`, options };
}

function move(task: Task, start: Instant, carry: boolean, timed: boolean, notes: string[], w: VoiceWorld): VoicePreview {
  const { settings: { timeZone: tz }, tasks } = w.input;
  const slot = slotAt(task.id, start, w.input);
  if (!slot) return times(task, start, w);
  const end = start + task.estimateMin * MINUTE;
  const reason = `You asked to move it to ${inSentence(dayName(start, w))}${timed ? ` at ${formatHM(start, tz)}` : ''}.`;
  const rec = proposeMove(task.id, slot, w.input, reason);
  if (!rec) return problem('Task not found', 'This task no longer exists.');
  return {
    kind: 'move', carry, task, rec,
    seen: { updatedAt: task.updatedAt, scheduledAt: task.scheduledAt ?? null, estimateMin: task.estimateMin },
    before: beforeLabel(task, w),
    after: `${dayTime(start, w)}–${formatHM(end, tz)}`,
    notes: [
      ...notes,
      ...(task.deadline != null && end > task.deadline ? ['This is after its deadline.'] : []),
      ...waitingNotes(task, tasks),
    ],
  };
}

function already(task: Task, at: Instant, w: VoiceWorld): Problem {
  return problem('Nothing to change', `“${task.title}” is already planned for ${inSentence(dayName(at, w))} at ${formatHM(at, w.input.settings.timeZone)}.`);
}

/** `when` is null for a carry: tomorrow, at the task's own time of day. */
function planMove(task: Task, when: SpokenWhen | null, w: VoiceWorld): VoicePreview {
  const { now, settings: { timeZone: tz } } = w.input;
  const carry = when == null;
  const day = when?.day ?? addDays(now, 1, tz);
  const named = when?.minute ?? null;
  // A day alone keeps the task's time of day; a task with none takes the first opening.
  const minute = named ?? (task.scheduledAt != null ? minuteOfDay(task.scheduledAt, tz) : null);
  const wanted = minute == null ? null : atMinuteOfDay(day, minute, tz);
  if (wanted != null && wanted === task.scheduledAt && wanted >= now) return already(task, wanted, w);
  if (wanted != null && slotAt(task.id, wanted, w.input)) return move(task, wanted, carry, when?.exact ?? false, [], w);
  // A time or part of day the person said is theirs to change.
  if (wanted != null && named != null && (when?.exact || wanted < now)) return times(task, wanted, w);
  const near = wanted ?? atMinuteOfDay(day, w.input.settings.workdayStart, tz);
  const [nearest] = openings(task, near, w);
  if (nearest == null) return times(task, near, w);
  const note = wanted == null ? [] : [`${formatHM(wanted, tz)} isn’t free that day, so this is the nearest opening.`];
  return move(task, nearest, carry, false, note, w);
}

function focus(task: Task, w: VoiceWorld): VoicePreview {
  const { tasks } = w.input;
  const open = liveFocus(w.activeFocus, tasks);
  const other = open && open.taskId !== task.id ? tasks.find(t => t.id === open.taskId) : undefined;
  return {
    kind: 'focus', task,
    before: beforeLabel(task, w),
    after: `Focus now, ${formatDuration(task.estimateMin)}`,
    notes: [
      ...(other ? [`The focus session on “${other.title}” is still open, so it is shown first.`] : []),
      ...waitingNotes(task, tasks),
    ],
  };
}

/** The fixed event, today or later, that the words name better than any task. */
function namedEvent(spoken: string, targets: Task[], w: VoiceWorld): string | null {
  const { now, settings: { timeZone: tz }, events } = w.input;
  const today = startOfDay(now, tz);
  const match = matchTitle(spoken, events.filter(e => e.end > today));
  if (match.kind === 'none') return null;
  const [best] = match.kind === 'one' ? [match.item] : match.items;
  if (!best) return null;
  return titleScore(spoken, best.title) > Math.max(0, ...targets.map(t => titleScore(spoken, t.title))) ? best.title : null;
}

/** The task the command means, or what to show instead. */
function target(intent: Command, w: VoiceWorld, taskId: Id | undefined): { task: Task } | { show: VoicePreview } {
  const targets = voiceTargets(w);
  const nothing = { show: problem('Nothing to change', 'No open tasks are planned for today.') };
  const pick = (why: string, tasks: Task[]) => ({ show: { kind: 'pick' as const, intent: intent.kind, why, tasks } });
  if (taskId != null) {
    const chosen = targets.find(t => t.id === taskId);
    return chosen ? { task: chosen } : (targets.length ? pick('That task is no longer open today. Choose one.', targets) : nothing);
  }
  const event = namedEvent(intent.target, targets, w);
  if (event != null) {
    return { show: problem('That’s a fixed event', intent.kind === 'focus'
      ? `“${event}” is a fixed event, not a task, so there is nothing to focus on.`
      : `“${event}” is a fixed event, so it stays where it is.`) };
  }
  if (!targets.length) return nothing;
  const match = matchTitle(intent.target, targets);
  if (match.kind === 'one') return { task: match.item };
  if (match.kind === 'some') return pick(`More than one task sounds like “${intent.target}”. Choose one.`, match.items);
  return pick(`No task for today sounds like “${intent.target}”. Choose one.`, targets);
}

export function voicePreview(text: string, lang: VoiceLang, w: VoiceWorld, chosen: { taskId?: Id; start?: Instant } = {}): VoicePreview {
  const { now, settings: { timeZone: tz } } = w.input;
  const intent = parseVoice(text, lang, { now, tz });
  // The draft reads the words as Capture would be opened with them.
  if (intent.kind === 'capture') return { kind: 'capture', text: intent.text, draft: captureDraft(dictatedTitle(intent.text), w.input) };
  if (intent.kind === 'problem') {
    const [title, detail] = PROBLEMS[intent.problem];
    return { kind: 'problem', title, detail, ...(intent.meant != null ? { meant: intent.meant } : {}) };
  }
  const found = target(intent, w, chosen.taskId);
  if ('show' in found) return found.show;
  const { task } = found;
  if (intent.kind === 'focus') return focus(task, w);
  const why = whyNotMovable(task, w);
  if (why) return problem('It can’t be moved', why);
  const { start } = chosen;
  if (start != null) {
    return start === task.scheduledAt && start >= now ? already(task, start, w) : move(task, start, intent.kind === 'carry', true, [], w);
  }
  return planMove(task, intent.kind === 'move' ? intent.when : null, w);
}
