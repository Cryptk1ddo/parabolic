/**
 * What happened today, newest first, for the Home activity stack. Built only from
 * things the app has actually recorded; nothing is invented.
 */
import { dayDiff, formatHM, type FocusSession, type Instant, type Recommendation, type Task } from '@parabolic/shared';

export interface ActivityItem {
  id: string;
  kind: 'done' | 'focus' | 'moved' | 'added' | 'suggest' | 'rain';
  title: string;
  detail: string;
  at: Instant;
}

export const ACTIVITY_LIMIT = 3;

export function buildActivity(a: {
  now: Instant; tz: string; tasks: Task[]; sessions: FocusSession[]; recs: Recommendation[]; pending: Recommendation[];
  /** An umbrella line from the forecast, when rain is coming today. It reads first because it is about now. */
  rain?: { title: string; detail: string };
}): ActivityItem[] {
  const { now, tz, tasks, sessions, recs, pending, rain } = a;
  const today = (t: Instant | undefined) => t != null && dayDiff(now, t, tz) === 0 && t <= now + 60_000;
  const byId = new Map(tasks.map(t => [t.id, t]));
  const out: ActivityItem[] = [];
  if (rain) out.push({ id: 'rain', kind: 'rain', title: rain.title, detail: rain.detail, at: now + 1 });

  for (const r of pending) {
    const t = byId.get(r.taskId);
    if (t) out.push({ id: `p:${r.id}`, kind: 'suggest', title: t.title, detail: 'could move to tomorrow. Needs your approval', at: now });
  }
  for (const r of recs) {
    const t = byId.get(r.taskId);
    if (t && r.decision === 'approved' && today(r.decidedAt) && r.proposedStart != null) {
      out.push({ id: `m:${r.id}`, kind: 'moved', title: t.title, detail: `moved to ${formatHM(r.proposedStart, tz)}`, at: r.decidedAt! });
    }
  }
  for (const s of sessions) {
    if (!today(s.endedAt) || s.id === 'seed-session') continue;
    out.push({ id: `f:${s.id}`, kind: 'focus', title: byId.get(s.taskId)?.title ?? 'Focus session', detail: `focused for ${s.activeMin} min`, at: s.endedAt });
  }
  for (const t of tasks) {
    if (t.status === 'done' && today(t.completedAt)) out.push({ id: `d:${t.id}`, kind: 'done', title: t.title, detail: 'completed', at: t.completedAt! });
    else if (today(t.createdAt) && (t.id.startsWith('c') || t.id.startsWith('onb-'))) out.push({ id: `a:${t.id}`, kind: 'added', title: t.title, detail: t.scheduledAt != null ? `added at ${formatHM(t.scheduledAt, tz)}` : 'added to your queue', at: t.createdAt });
  }
  return out.sort((x, y) => y.at - x.at).slice(0, ACTIVITY_LIMIT);
}
