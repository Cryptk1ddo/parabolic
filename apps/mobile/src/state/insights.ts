/** Numbers for the Insights screen. Pure; built only from what the app recorded on that day. */
import { dayDiff, type FocusSession, type Instant, type Recommendation, type Task } from '@parabolic/shared';

export interface DayStats {
  completed: number;
  highValue: number;
  focusMin: number;
  plannedMin: number;
  accepted: number;
  decided: number;
  /** Average of (active - planned) over the day's sessions; null with no sessions. */
  avgOverPlan: number | null;
}

export function dayStats(a: { day: Instant; tz: string; tasks: Task[]; sessions: FocusSession[]; recs: Recommendation[] }): DayStats {
  const { day, tz, tasks, sessions, recs } = a;
  const on = (t: Instant | undefined) => t != null && dayDiff(day, t, tz) === 0;
  const done = tasks.filter(t => t.status === 'done' && on(t.completedAt));
  const ss = sessions.filter(s => on(s.startedAt) && s.id !== 'seed-session');
  const decided = recs.filter(r => (r.decision === 'approved' || r.decision === 'dismissed') && on(r.decidedAt));
  return {
    completed: done.length,
    highValue: done.filter(t => t.importance >= 70).length,
    focusMin: ss.reduce((n, s) => n + s.activeMin, 0),
    plannedMin: ss.reduce((n, s) => n + s.plannedMin, 0),
    accepted: decided.filter(r => r.decision === 'approved').length,
    decided: decided.length,
    avgOverPlan: ss.length ? Math.round(ss.reduce((n, s) => n + (s.activeMin - s.plannedMin), 0) / ss.length) : null,
  };
}

export type RangeWord = 'within' | 'above' | 'below';

/**
 * Where a reading sits against the user's own baseline, as a 0..1 marker position and a neutral word.
 * No baseline (fewer than the needed days) means no judgement at all: `null`.
 */
export function against(value: number | undefined, baseline: number | undefined): { pos: number; word: RangeWord } | null {
  if (value == null || baseline == null || baseline <= 0) return null;
  const ratio = value / baseline;
  return { pos: Math.max(0, Math.min(1, (ratio - 0.7) / 0.6)), word: ratio > 1.1 ? 'above' : ratio < 0.9 ? 'below' : 'within' };
}
