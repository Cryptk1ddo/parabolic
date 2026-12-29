/**
 * What the goal screens show (PAR-138), worked out from goals, their tasks, plan proposals and the agent log. Pure.
 * Like `agent.ts`, this reads planning records only: no body or calendar signal comes near it.
 */
import { reduceRun, type GoalBrief, type PlanPreview } from '@parabolic/agent';
import {
  MONTH_NAMES, WEEKDAY_SHORT, addDays, atMinuteOfDay, dayDiff, formatHM, startOfDay, toWall,
  type AgentEvent, type Id, type Instant, type Milestone, type PlanProposal, type RunFailure, type Task,
} from '@parabolic/shared';

export type GoalState = 'no_plan' | 'plan_waiting' | 'in_progress' | 'to_confirm' | 'achieved' | 'dropped';

export interface GoalSummary {
  milestone: Milestone;
  state: GoalState;
  total: number;
  done: number;
  /** The newest plan still waiting for a decision. */
  pending?: PlanProposal;
  /** One line under the title. */
  line: string;
  /** The goal is waiting on the person: a plan to approve, or a finished goal to confirm. */
  needsYou: boolean;
  /** A plan may still be asked for: hand-made tasks don’t count as one. */
  canAsk: boolean;
  dueInDays?: number;
}

/** "Tue 24 Nov", in the person's zone. */
export function dayLabel(t: Instant, tz: string): string {
  const w = toWall(t, tz);
  return `${WEEKDAY_SHORT[w.weekday] ?? ''} ${w.day} ${(MONTH_NAMES[w.month - 1] ?? '').slice(0, 3)}`.trim();
}

export function goalSummary(m: Milestone, tasks: Task[], proposals: PlanProposal[], now: Instant, tz: string): GoalSummary {
  const mine = tasks.filter(t => t.milestoneId === m.id);
  const done = mine.filter(t => t.status === 'done').length;
  const pending = proposals.filter(p => p.milestoneId === m.id && p.decision === undefined).sort((a, b) => b.createdAt - a.createdAt)[0];
  const state: GoalState = m.status === 'achieved' ? 'achieved' : m.status === 'dropped' ? 'dropped'
    : pending ? 'plan_waiting'
    : mine.length > 0 && done === mine.length ? 'to_confirm'
    : mine.length > 0 ? 'in_progress' : 'no_plan';
  const n = mine.length;
  const line = {
    achieved: m.achievedAt !== undefined ? `Met on ${dayLabel(m.achievedAt, tz)}` : 'Met',
    dropped: 'Dropped',
    to_confirm: n === 1 ? 'Its task is done. Is the goal met?' : `All ${n} tasks are done. Is the goal met?`,
    plan_waiting: 'Plan waiting for your approval',
    in_progress: `${done} of ${n} ${n === 1 ? 'task' : 'tasks'} done`,
    no_plan: 'No plan yet',
  }[state];
  return {
    milestone: m, state, total: n, done, line, needsYou: state === 'to_confirm' || state === 'plan_waiting',
    canAsk: m.status === 'open' && !pending && !mine.some(t => t.proposalId !== undefined),
    ...(pending ? { pending } : {}),
    ...(m.deadline !== undefined && m.status === 'open' ? { dueInDays: dayDiff(now, m.deadline, tz) } : {}),
  };
}

/** An objective's goals: the ones that need the person first, then open ones by due date, then finished ones. */
export function goalsFor(projectId: Id, s: { milestones: Milestone[]; tasks: Task[]; planProposals: PlanProposal[] }, now: Instant, tz: string): GoalSummary[] {
  const rank = (g: GoalSummary) => (g.needsYou ? 0 : g.milestone.status === 'open' ? 1 : 2);
  return s.milestones
    .filter(m => m.projectId === projectId && m.status !== 'dropped')
    .map(m => goalSummary(m, s.tasks, s.planProposals, now, tz))
    .sort((a, b) => rank(a) - rank(b) || (a.milestone.deadline ?? Infinity) - (b.milestone.deadline ?? Infinity) || a.milestone.createdAt - b.milestone.createdAt);
}

/** The goals a task of this objective can count toward: the open ones, plus the one it already has. */
export function goalOptions(projectId: Id, milestones: Milestone[], currentId?: Id): Milestone[] {
  return milestones.filter(m => m.projectId === projectId && (m.status === 'open' || m.id === currentId));
}

/** What the person can change about an open goal. Its objective stays. */
export interface GoalEdit { title: string; doneWhen: string; deadline: Instant | null; importance: number }

/** An objective's dropped goals, newest first. */
export function droppedGoals(projectId: Id, milestones: Milestone[]): Milestone[] {
  return milestones.filter(m => m.projectId === projectId && m.status === 'dropped').sort((a, b) => b.createdAt - a.createdAt);
}

/** Goals waiting on the person, as rows for Home's activity list. */
export function goalsNeedingYou(s: { milestones: Milestone[]; tasks: Task[]; planProposals: PlanProposal[] }, now: Instant, tz: string): { id: Id; title: string; detail: string }[] {
  return s.milestones
    .filter(m => m.status === 'open')
    .map(m => goalSummary(m, s.tasks, s.planProposals, now, tz))
    .filter(g => g.needsYou)
    .map(g => ({ id: g.milestone.id, title: g.milestone.title, detail: g.line }));
}

/* ---------- The request in flight ---------- */

export type GoalRun =
  | { state: 'idle' }
  | { state: 'waiting'; runId: Id; repairing: boolean }
  | { state: 'failed'; kind: RunFailure };

/** The newest request for this goal, read from the agent log. A request that never finished reads as timed out. */
export function goalRun(milestoneId: Id, events: AgentEvent[], now: Instant, timeoutMs: number): GoalRun {
  let runId: Id | undefined;
  for (const e of events) if (e.type === 'run.started' && e.milestoneId === milestoneId) runId = e.runId;
  if (runId === undefined) return { state: 'idle' };
  const mine = events.filter(e => e.runId === runId);
  const state = reduceRun(mine, now, timeoutMs);
  if (state === 'drafting' || state === 'repairing') return { state: 'waiting', runId, repairing: state === 'repairing' };
  if (state === 'proposed') return { state: 'idle' };
  if (state === 'interrupted') return { state: 'failed', kind: 'timeout' };
  const failed = mine.find(e => e.type === 'run.failed');
  return { state: 'failed', kind: failed?.type === 'run.failed' ? failed.kind : 'server' };
}

/** What to say when a request fails. Empty for a request the person cancelled. Nothing changed in any of these cases. */
export function failureLine(kind: RunFailure): string {
  return {
    offline: 'Couldn’t reach the assistant. Check the connection and try again.',
    timeout: 'The assistant took too long to answer.',
    auth: 'The assistant didn’t accept the key. Check the connection.',
    rate_limited: 'The assistant is busy. Try again in a minute.',
    server: 'The assistant had a problem on its side.',
    bad_request: 'The assistant didn’t accept the request.',
    refused: 'The assistant declined to plan this goal.',
    invalid: 'The reply wasn’t a usable plan, twice. Nothing was added.',
    cancelled: '',
  }[kind];
}

/* ---------- What is sent ---------- */

/**
 * The brief, as rows to show before it is sent. Built from the brief itself, so the screen cannot show less than
 * what leaves the phone. Dates read exactly as sent.
 */
export function briefRows(brief: GoalBrief): { label: string; value: string }[] {
  const rows = [{ label: 'Goal', value: brief.goal }];
  if (brief.doneWhen !== undefined) rows.push({ label: 'Done when', value: brief.doneWhen });
  rows.push({ label: 'Dates', value: `Today ${brief.today}${brief.deadline !== undefined ? `, due ${brief.deadline}` : ''}` });
  if (brief.projectName !== undefined) rows.push({ label: 'Objective', value: brief.projectName });
  if (brief.notes !== undefined) rows.push({ label: 'Notes', value: brief.notes });
  return rows;
}

/* ---------- The new-goal form ---------- */

export type ImportanceKey = 'some' | 'a_lot' | 'most';
export const IMPORTANCE: Record<ImportanceKey, number> = { some: 40, a_lot: 65, most: 90 };
export const IMPORTANCE_OPTIONS: { value: ImportanceKey; label: string }[] = [
  { value: 'some', label: 'Some' }, { value: 'a_lot', label: 'A lot' }, { value: 'most', label: 'Most of all' },
];
/** The word nearest a stored number, so one that is no preset (60 from Capture) still shows a choice. */
export const importanceKey = (n: number): ImportanceKey => (n < 53 ? 'some' : n < 78 ? 'a_lot' : 'most');
/** What a new task gets when the person says nothing about how much it matters. */
export const DEFAULT_IMPORTANCE = IMPORTANCE.a_lot;
/** The value a tap on an option writes. Tapping the option already shown keeps the stored number, so 60 stays 60. */
export const pickImportance = (current: number, key: ImportanceKey): number => (importanceKey(current) === key ? current : IMPORTANCE[key]);
export const GOAL_TITLE_MAX = 80;
export const GOAL_DONE_WHEN_MAX = 160;
/** Deadlines land at 18:00 of the chosen day, as in Capture and task editing. */
const DEADLINE_MIN = 18 * 60;

export function goalDeadlines(now: Instant, tz: string): { key: string; label: string; at?: Instant }[] {
  const day = (n: number) => atMinuteOfDay(addDays(startOfDay(now, tz), n, tz), DEADLINE_MIN, tz);
  return [
    { key: 'none', label: 'None' }, { key: 'week', label: 'In a week', at: day(7) },
    { key: 'two_weeks', label: 'In two weeks', at: day(14) }, { key: 'month', label: 'In a month', at: day(30) },
  ];
}

/** Why the goal cannot be saved yet, or null. */
export function goalProblem(g: { title: string; doneWhen: string; projectId: string }): string | null {
  if (!g.title.trim()) return 'Give the goal a name.';
  if (!g.doneWhen.trim()) return 'Say how you’ll know it’s done.';
  if (!g.projectId) return 'Pick an objective.';
  return null;
}

/* ---------- The plan to approve ---------- */

export interface PlanRow {
  /** The task's key in the draft, for the person's own edits. */
  key: string;
  n: number;
  title: string;
  /** As it would be planned: the model's estimate adjusted by what the app has learned. */
  estimateMin: number;
  /** The estimate as the draft holds it, before that adjustment. This is the value an edit changes. */
  draftEstimateMin: number;
  reason: string;
  doneWhen: string;
  /** The numbers of the tasks it waits on. */
  after: number[];
}

/** `candidates` are the tasks approval would add, in the draft's order. */
export function planRows(p: PlanProposal, candidates: Task[]): PlanRow[] {
  const number = new Map(p.draft.tasks.map((d, i) => [d.key, i + 1]));
  return p.draft.tasks.map((d, i) => ({
    key: d.key, n: i + 1, title: d.title, estimateMin: candidates[i]?.estimateMin ?? d.estimateMin, draftEstimateMin: d.estimateMin, reason: d.reason, doneWhen: d.doneWhen,
    after: d.dependsOn.flatMap(k => number.get(k) ?? []),
  }));
}

/** "After task 1", "After tasks 1 and 2". */
export function afterWords(after: number[]): string {
  if (!after.length) return '';
  if (after.length === 1) return `After task ${after[0]}.`;
  return `After tasks ${after.slice(0, -1).join(', ')} and ${after[after.length - 1]}.`;
}

export interface PlanFit { tone: 'ok' | 'warn' | 'plain'; lead: string; rest: string }

/** Whether the plan fits, in two short sentences. The preview is how the days look now; it is not a promise. */
export function planFit(preview: PlanPreview, total: number, deadline: Instant | undefined, now: Instant, tz: string): PlanFit {
  const first = preview.placed[0];
  const last = preview.placed[preview.placed.length - 1];
  const days = `the next ${preview.horizonDays} days`;
  const when = (t: Instant) => {
    const d = dayDiff(now, t, tz);
    return `${d === 0 ? 'today' : d === 1 ? 'tomorrow' : `on ${dayLabel(t, tz)}`} at ${formatHM(t, tz)}`;
  };
  if (!first || !last) return { tone: 'warn', lead: `No room in ${days}.`, rest: 'The tasks would wait in your queue until time opens up.' };
  const missing = preview.unplaced.length;
  if (deadline !== undefined && preview.fitsBeforeDeadline === true) {
    return { tone: 'ok', lead: `Fits before ${dayLabel(deadline, tz)}.`, rest: `The first task lands ${when(first.start)}, the last on ${dayLabel(last.start, tz)}.` };
  }
  if (deadline !== undefined && preview.fitsBeforeDeadline === false) {
    return {
      tone: 'warn', lead: `Doesn’t fit before ${dayLabel(deadline, tz)}.`,
      rest: missing ? `${missing} of ${total} tasks have no room in ${days}.` : `The last task would end on ${dayLabel(last.end, tz)}.`,
    };
  }
  return {
    tone: missing ? 'warn' : 'plain',
    lead: missing ? `${preview.placed.length} of ${total} tasks fit in ${days}.` : `All ${total} fit in ${days}.`,
    rest: `The first task lands ${when(first.start)}.`,
  };
}
