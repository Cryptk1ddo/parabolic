/** Rules for the two pages above and below Home: the rest of today, and yesterday. Pure; built only from what the app recorded. */
import { MINUTE, addDays, dayDiff, formatDuration, formatHM, startOfDay, type FocusSession, type Instant, type Recommendation, type Task } from '@parabolic/shared';
import type { DayItem } from './timeline';

export type AgendaRow =
  | { kind: 'now'; at: Instant }
  | { kind: 'item'; item: DayItem; note: string }
  | { kind: 'gap'; minutes: number; at: Instant }
  | { kind: 'rain'; start: Instant; end: Instant; raining: boolean };

const TONE_WORD: Record<DayItem['tone'], string> = { high: 'deep work', medium: 'focus work', low: 'light task', physical: 'movement', done: 'done' };

/** The end of an agenda line, after the time: its length and what kind of time it is ("20 min, fixed"). */
export function itemNote(item: DayItem): string {
  const len = formatDuration(Math.round((item.end - item.start) / MINUTE));
  return `${len}, ${item.fixed ? 'fixed' : TONE_WORD[item.tone]}`;
}

/**
 * The rest of today as one list: now, what is still to come in order, the free time between items (when it is long
 * enough to matter) and the rain, if any, at the hour it starts. Items that are over are left out.
 */
export function todayAgenda(a: { now: Instant; items: DayItem[]; rain: { start: Instant; end: Instant; raining: boolean } | null; minGapMin?: number }): AgendaRow[] {
  const minGap = (a.minGapMin ?? 30) * MINUTE;
  const upcoming = a.items.filter(i => i.tone !== 'done' && !i.past && i.end > a.now).sort((x, y) => x.start - y.start);
  const rows: AgendaRow[] = [{ kind: 'now', at: a.now }];
  let cursor = a.now;
  let rainDone = a.rain == null;
  const pushRain = (before: Instant) => {
    if (!rainDone && a.rain && a.rain.start <= before) { rows.push({ kind: 'rain', ...a.rain }); rainDone = true; }
  };
  for (const item of upcoming) {
    pushRain(item.start);
    if (item.start - cursor >= minGap) rows.push({ kind: 'gap', minutes: Math.round((item.start - cursor) / MINUTE), at: cursor });
    rows.push({ kind: 'item', item, note: itemNote(item) });
    cursor = Math.max(cursor, item.end);
  }
  if (!rainDone && a.rain) rows.push({ kind: 'rain', ...a.rain });
  return rows;
}

export interface YesterdayReview {
  sleepMin: number | null;
  focusMin: number;
  done: { id: string; title: string }[];
  /** Suggestions the person approved yesterday that moved something. */
  moved: { id: string; title: string; to: string }[];
  notFinished: { id: string; title: string; left: string }[];
}

/** A plain review of the day before: what was done, what moved because the person said so, what is still open. No score. */
export function yesterdayReview(a: { now: Instant; tz: string; tasks: Task[]; sessions: FocusSession[]; recs: Recommendation[]; sleepMin?: number }): YesterdayReview {
  const day = addDays(startOfDay(a.now, a.tz), -1, a.tz);
  const on = (t: Instant | undefined) => t != null && dayDiff(day, t, a.tz) === 0;
  const byId = new Map(a.tasks.map(t => [t.id, t]));
  const ss = a.sessions.filter(s => s.id !== 'seed-session' && on(s.startedAt));
  const done = a.tasks.filter(t => t.status === 'done' && on(t.completedAt)).map(t => ({ id: t.id, title: t.title }));
  const moved = a.recs
    .filter(r => r.decision === 'approved' && on(r.decidedAt) && r.proposedStart != null && byId.has(r.taskId))
    .map(r => ({ id: r.id, title: byId.get(r.taskId)!.title, to: dayDiff(day, r.proposedStart!, a.tz) === 0 ? formatHM(r.proposedStart!, a.tz) : `${dayDiff(day, r.proposedStart!, a.tz) === 1 ? 'today' : 'later'} ${formatHM(r.proposedStart!, a.tz)}` }));
  const open = (t: Task) => t.status === 'todo' || t.status === 'in_progress';
  const touched = new Set<string>([
    ...a.tasks.filter(t => open(t) && on(t.scheduledAt)).map(t => t.id),
    ...ss.filter(s => s.outcome !== 'done' && byId.get(s.taskId) && open(byId.get(s.taskId)!)).map(s => s.taskId),
  ]);
  const notFinished = [...touched].map(id => {
    const t = byId.get(id)!;
    const spent = ss.filter(s => s.taskId === id).reduce((n, s) => n + s.activeMin, 0);
    return { id, title: t.title, left: spent > 0 ? `${formatDuration(Math.max(5, t.estimateMin - spent))} left` : 'not started' };
  });
  return { sleepMin: a.sleepMin ?? null, focusMin: ss.reduce((n, s) => n + s.activeMin, 0), done, moved, notFinished };
}
