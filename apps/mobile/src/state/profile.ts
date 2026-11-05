/**
 * What the Profile area says about the person: their week, what the planner has learned, and where each objective
 * stands. Pure: inputs in, outputs out; every day boundary uses the person's zone.
 */
import { WEEKDAY_SHORT, addDays, pad2, dayDiff, startOfDay, toWall, type FocusSession, type Instant, type Project, type Task, type WorkKind } from '@parabolic/shared';

export interface RhythmDay {
  day: Instant;
  /** One letter for the axis, from the day's weekday in the person's zone. */
  letter: string;
  weekday: string;
  focusMin: number;
  done: number;
  today: boolean;
}

export interface WeekRhythm {
  days: RhythmDay[];
  focusMin: number;
  done: number;
  /** The day with the most focused time, if any day had some. */
  best: RhythmDay | null;
}

/** The last seven days ending today: focused minutes and tasks finished on each. */
export function weekRhythm(a: { now: Instant; tz: string; tasks: Task[]; sessions: FocusSession[] }): WeekRhythm {
  const today = startOfDay(a.now, a.tz);
  const days: RhythmDay[] = [];
  for (let i = 6; i >= 0; i--) {
    const day = addDays(today, -i, a.tz);
    const weekday = WEEKDAY_SHORT[toWall(day, a.tz).weekday] ?? '';
    const focusMin = a.sessions.filter(s => s.endedAt <= a.now && dayDiff(s.endedAt, day, a.tz) === 0).reduce((n, s) => n + s.activeMin, 0);
    const done = a.tasks.filter(t => t.status === 'done' && t.completedAt != null && t.completedAt <= a.now && dayDiff(t.completedAt, day, a.tz) === 0).length;
    days.push({ day, letter: weekday.charAt(0), weekday, focusMin, done, today: i === 0 });
  }
  const best = days.reduce<RhythmDay | null>((b, d) => (d.focusMin > 0 && (b == null || d.focusMin > b.focusMin) ? d : b), null);
  return { days, focusMin: days.reduce((n, d) => n + d.focusMin, 0), done: days.reduce((n, d) => n + d.done, 0), best };
}

export const KIND_NAME: Record<WorkKind, string> = {
  deep: 'Deep work', creative: 'Creative work', admin: 'Admin', comms: 'Messages and calls', physical: 'Movement', learning: 'Learning',
};

/** A learned factor this close to 1 is not worth saying. */
export const BIAS_SAY_FROM = 0.1;

export interface LearnedEstimate { kind: WorkKind; factor: number; sentence: string }

/** What the planner has learned about the person's estimates, largest difference first. Plain sentences, no scores. */
export function learnedEstimates(bias: Record<WorkKind, number>): LearnedEstimate[] {
  return (Object.keys(bias) as WorkKind[])
    .map(kind => ({ kind, factor: bias[kind] }))
    .filter(x => Math.abs(x.factor - 1) >= BIAS_SAY_FROM)
    .sort((x, y) => Math.abs(y.factor - 1) - Math.abs(x.factor - 1))
    .map(x => {
      const pct = Math.round(Math.abs(x.factor - 1) * 100);
      return { ...x, sentence: `${KIND_NAME[x.kind]} takes you about ${pct}% ${x.factor > 1 ? 'longer' : 'less'} than you estimate` };
    });
}

export interface ObjectiveSummary {
  project: Project;
  open: number;
  done: number;
  total: number;
  /** Share of tasks finished, 0 to 1. Zero when there are no tasks. */
  progress: number;
  /** The open task to do next: nearest deadline first, then most important. */
  next: Task | null;
  /** Days from today to the nearest open deadline, in the person's zone. */
  dueInDays: number | null;
}

const isOpen = (t: Task) => t.status === 'todo' || t.status === 'in_progress';

export function objectiveSummary(a: { project: Project; tasks: Task[]; now: Instant; tz: string }): ObjectiveSummary {
  const mine = a.tasks.filter(t => t.projectId === a.project.id && t.status !== 'archived');
  const open = mine.filter(isOpen);
  const done = mine.filter(t => t.status === 'done').length;
  const next = [...open].sort((x, y) => (x.deadline ?? Infinity) - (y.deadline ?? Infinity) || y.importance - x.importance)[0] ?? null;
  const deadlines = open.map(t => t.deadline).filter((d): d is Instant => d != null);
  const nearest = deadlines.length ? Math.min(...deadlines) : null;
  return {
    project: a.project, open: open.length, done, total: mine.length,
    progress: mine.length ? done / mine.length : 0, next,
    dueInDays: nearest == null ? null : dayDiff(a.now, nearest, a.tz),
  };
}

/** "Due today", "Due tomorrow", "Due in 4 days", "Overdue by 2 days". */
export function dueWords(days: number): string {
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  if (days > 1) return `Due in ${days} days`;
  return days === -1 ? 'Overdue by a day' : `Overdue by ${-days} days`;
}

/** "6 h 40 min", "45 min", "0 min". */
export function hoursWords(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** A minute of the day as "09:30". */
export const clockOf = (min: number) => `${pad2(Math.floor(min / 60) % 24)}:${pad2(min % 60)}`;

/** Focused time as a big figure and its unit: 45 → "45" min; 400 → "6" h 40 min; 120 → "2" h. */
export function focusFigure(min: number): { value: string; unit: string } {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return { value: String(m), unit: 'min' };
  return { value: String(h), unit: m ? `h ${m} min` : 'h' };
}
