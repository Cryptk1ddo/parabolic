/**
 * Capture's rules. A sentence goes in, a task and where it could go come out. Pure; nothing is placed here:
 * the person chooses, and only Add changes the plan. The voice card reads a spoken task by the same rules.
 */
import { parseCapture, type Parsed } from '@parabolic/capture';
import {
  MINUTE, WEEKDAY_SHORT, atMinuteOfDay, dayDiff, formatDuration, formatHM, repeatLabel, toWall,
  type Demand, type EngineSettings, type Id, type Repeat, type FixedEvent, type Instant, type Milestone, type Project, type Task,
} from '@parabolic/shared';
import { allBusy, nearestSlots, rankNow, workdayBounds, type EngineInput } from '@parabolic/scheduler';
import { DEFAULT_IMPORTANCE } from './goals';
import { countsToward } from './task-edit';

export const DEFAULT_ESTIMATE_MIN = 30;
/** Where a task goes before any objective exists. Not a stored objective; screens show "No objective". */
const INBOX = 'inbox';

export { parseCapture, type Parsed };

/** Spoken words as a task title: single spaces, a capital first letter, no closing full stop. */
export function dictatedTitle(said: string): string {
  const t = said.replace(/\s+/g, ' ').trim().replace(/[.。]+$/, '');
  return t ? t.charAt(0).toLocaleUpperCase() + t.slice(1) : '';
}

/** Whether the words left after reading a sentence are enough of a title to add. */
export const hasTitle = (title: string) => title.length >= 3;

/** A time tapped on the Timeline wins; else the day or time written in the sentence; else (undefined) now. */
export function captureNear(p: Pick<Parsed, 'when' | 'whenHasTime'>, settings: EngineSettings, tapped?: Instant): Instant | undefined {
  if (tapped != null) return tapped;
  if (p.when == null) return undefined;
  return p.whenHasTime ? p.when : atMinuteOfDay(p.when, settings.workdayStart, settings.timeZone);
}

/** The objective a task gets when none is chosen: the one last worked on, else the first one, else the inbox. */
export const defaultProject = (projects: Project[], lastProjectId: Id | undefined): Id =>
  projects.find(p => p.id === lastProjectId)?.id ?? projects[0]?.id ?? INBOX;

/** The task Add writes. `goal` is passed only when the task counts toward it. */
export function captureTask(a: {
  id: Id; now: Instant; title: string; projectId: Id; minutes: number; deadline: Instant | null; repeat: Repeat | null;
  scheduledAt?: Instant; importance?: number; demand?: Demand; goal?: Milestone;
}): Task {
  const demand = a.demand ?? 'medium';
  return {
    id: a.id, title: a.title, projectId: a.projectId, importance: a.importance ?? DEFAULT_IMPORTANCE,
    urgency: a.deadline ? 60 : 40, estimateMin: a.minutes, baseEstimateMin: a.minutes, demand, kind: demand === 'low' ? 'admin' : 'deep', deadline: a.deadline ?? undefined, dependsOn: [], status: 'todo',
    firstStep: 'Spend the first five minutes defining what “done” looks like.', contribution: 'Not linked to a goal.', steps: [], skipCount: 0,
    createdAt: a.now, updatedAt: a.now, scheduledAt: a.scheduledAt, ...(a.repeat ? { repeat: a.repeat } : {}),
    ...(a.goal ? { milestoneId: a.goal.id, contribution: countsToward(a.goal.title) } : {}),
  };
}

export interface ReadBackPart { text: string; strong?: boolean }

/** "A 15 min phone call, tomorrow at 15:00, no deadline." One sentence saying how the text was read, so a wrong reading is seen before Add. */
export function readBack(p: { minutes: number | null; deadlineLabel: string | null; call: boolean; whenLabel?: string | null; repeat?: Repeat | null }, estimateMin = DEFAULT_ESTIMATE_MIN): ReadBackPart[] {
  const len = formatDuration(p.minutes ?? estimateMin);
  const noun = p.call ? 'phone call' : 'task';
  // "Every Monday, starting today". Left out when it only repeats the weekday ("every Monday, starting Monday").
  const start = p.whenLabel && p.repeat && p.whenLabel !== repeatLabel(p.repeat).replace(/^every /, '') ? `starting ${p.whenLabel}` : null;
  return [
    { text: /^(8|11|18)/.test(len) ? 'An ' : 'A ' },
    { text: len, strong: true },
    { text: p.minutes == null ? ` ${noun} (a guess), ` : ` ${noun}, ` },
    ...(p.repeat ? [{ text: repeatLabel(p.repeat), strong: true }, { text: ', ' }] : []),
    ...(p.repeat ? (start ? [{ text: start, strong: true }, { text: ', ' }] : []) : p.whenLabel ? [{ text: p.whenLabel, strong: true }, { text: ', ' }] : []),
    p.deadlineLabel ? { text: `due ${p.deadlineLabel}`, strong: true } : { text: 'no deadline', strong: true },
    { text: '.' },
  ];
}

export interface TimeOption { start: Instant; end: Instant; title: string; reason: string }
export interface CaptureOptions { heading: string; options: TimeOption[] }

const dayWord = (start: Instant, now: Instant, tz: string) => {
  const d = dayDiff(now, start, tz);
  return d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : WEEKDAY_SHORT[toWall(start, tz).weekday]!;
};

/** Why a slot is a good one, in the person's own terms: what it follows, what it comes before, or how long the opening is. */
function reasonFor(start: Instant, end: Instant, a: { events: FixedEvent[]; tasks: Task[]; settings: EngineSettings }): string {
  const busy = allBusy(a.events, a.tasks);
  const prev = busy.filter(b => b.end <= start).sort((x, y) => y.end - x.end)[0];
  const next = busy.filter(b => b.start >= end).sort((x, y) => x.start - y.start)[0];
  if (prev && start - prev.end <= 15 * MINUTE) return `Right after ${prev.label}.`;
  if (next && next.start - end <= 15 * MINUTE) return `Before ${next.label}.`;
  const wd = workdayBounds(start, a.settings);
  const from = prev && prev.end > wd.start ? prev.end : wd.start;
  const to = next && next.start < wd.end ? next.start : wd.end;
  return `An open ${formatDuration(Math.round((to - from) / MINUTE))} window.`;
}

/**
 * Where a task of `minutes` could go: the best two openings in the next two days, or, when none is long enough, the first
 * opening that is within two weeks. With a deadline, only openings that end before it count; if none do, the heading says so.
 */
export function captureOptions(a: { minutes: number; deadline: Instant | null; deadlineLabel?: string | null; near?: Instant; events: FixedEvent[]; tasks: Task[]; settings: EngineSettings; now: Instant }): CaptureOptions {
  const tz = a.settings.timeZone;
  const near = a.near ?? a.now;
  const pick = (days: number, count: number) => nearestSlots(near, a.minutes, a.events, a.tasks, a.settings, a.now, { count: count * 3, days });
  const before = (s: { end: Instant }) => a.deadline == null || s.end <= a.deadline;
  const make = (s: { start: Instant; end: Instant }, suffix = ''): TimeOption => ({
    start: s.start, end: s.end, title: `${dayWord(s.start, a.now, tz)} ${formatHM(s.start, tz)}, ${formatDuration(a.minutes)}`,
    reason: `${suffix}${reasonFor(s.start, s.end, a)}`,
  });
  const near2 = pick(2, 2);
  const fit = near2.filter(before).slice(0, 2);
  if (fit.length) return { heading: 'Best time', options: fit.map(s => make(s)) };
  if (near2.length) return { heading: `Nothing fits before ${a.deadlineLabel ?? 'the deadline'}`, options: near2.slice(0, 2).map(s => make(s, 'After the deadline. ')) };
  const far = pick(14, 1).filter(before);
  if (far.length) return { heading: `No ${formatDuration(a.minutes)} window in the next 2 days`, options: far.slice(0, 1).map(s => make(s, 'The first window that long. ')) };
  return { heading: `No ${formatDuration(a.minutes)} window in the next 2 weeks`, options: [] };
}

export interface CaptureDraft {
  title: string; minutes: number; deadline: Instant | null; repeat: Repeat | null;
  /** The first offered time, with why. Null when there is none, so the task joins the queue. */
  slot: { start: Instant; end: Instant; reason: string } | null;
}

/** What Capture opened with `text` and left untouched would add. Null when the title is too short to add. */
export function captureDraft(text: string, w: Pick<EngineInput, 'now' | 'settings' | 'events' | 'tasks'>): CaptureDraft | null {
  const p = parseCapture(text, { now: w.now, tz: w.settings.timeZone });
  if (!hasTitle(p.title)) return null;
  const minutes = p.minutes ?? DEFAULT_ESTIMATE_MIN;
  const [first] = captureOptions({ minutes, deadline: p.deadline, deadlineLabel: p.deadlineLabel, near: captureNear(p, w.settings), events: w.events, tasks: w.tasks, settings: w.settings, now: w.now }).options;
  return { title: p.title, minutes, deadline: p.deadline, repeat: p.repeat, slot: first ? { start: first.start, end: first.end, reason: first.reason } : null };
}

/** False once the offered time has started, or the day has changed and "today" no longer means what it did. */
export function draftStillFits(draft: CaptureDraft, seenNow: Instant, now: Instant, tz: string): boolean {
  return dayDiff(seenNow, now, tz) === 0 && (draft.slot == null || draft.slot.start >= now);
}

/** What the toast says once a task is added: its time, else where it ranks. `input` is from before the add. */
export function addedLine(task: Task, slot: { start: Instant; end: Instant } | null | undefined, input: EngineInput): string {
  const tz = input.settings.timeZone;
  if (slot) return `Added at ${formatHM(slot.start, tz)} to ${formatHM(slot.end, tz)}.`;
  const pos = rankNow({ ...input, tasks: [task, ...input.tasks] }).ranked.findIndex(r => r.task.id === task.id);
  return pos >= 0 ? `Added. It ranks #${pos + 1} in your feed right now.` : 'Added to your queue.';
}
