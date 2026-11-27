/**
 * The Activity screen's day, around now (PAR-071). Pure: every value comes from the plan, the ranking and the record.
 * Nothing here schedules anything; times are the day plan's, the same the Timeline shows.
 */
import {
  MONTH_NAMES, addDays, atMinuteOfDay, dayDiff, formatDeadline, formatDuration, formatHM, minuteOfDay, WEEKDAY_SHORT, toWall,
  type FixedEvent, type Instant, type Recommendation, type Task,
} from '@parabolic/shared';
import type { FactorKey, PlanBlock, RankedTask, Window } from '@parabolic/scheduler';
import type { WhyLine } from './next-actions';
import { isTaskRecommendation, type TaskRecommendation } from './recommendations';

/* ---------- Day strip ---------- */

export type StripKind = 'done' | 'event' | 'task' | 'now' | 'from' | 'to';
export interface StripSegment { id: string; kind: StripKind; x: number; w: number }
export interface DayStrip { segments: StripSegment[]; now: number | null; ticks: { label: string; x: number }[] }

/** Narrowest mark, as a share of the bar, so a 5-minute block or a finish tick stays visible. */
export const STRIP_MIN_W = 0.012;

export function dayStrip(a: {
  now: Instant; tz: string; workdayStart: number; workdayEnd: number;
  events: FixedEvent[]; tasks: Task[]; plan: PlanBlock[]; pending: Recommendation[]; heroId?: string;
}): DayStrip {
  const { now, tz } = a;
  const today = (t: Instant) => dayDiff(now, t, tz) === 0;
  const timed = a.events.filter(e => !e.allDay && (today(e.start) || today(e.end - 1)));
  let startMin = a.workdayStart;
  let endMin = a.workdayEnd;
  for (const e of timed) {
    startMin = Math.min(startMin, today(e.start) ? minuteOfDay(e.start, tz) : 0);
    endMin = Math.max(endMin, today(e.end) ? minuteOfDay(e.end, tz) : 24 * 60);
  }
  startMin = Math.floor(startMin / 60) * 60;
  endMin = Math.min(24 * 60, Math.ceil(endMin / 60) * 60);
  const at = (m: number) => (m >= 24 * 60 ? addDays(now, 1, tz) : atMinuteOfDay(now, m, tz));
  const rs = at(startMin);
  const re = at(endMin);
  const frac = (t: Instant) => Math.max(0, Math.min(1, (t - rs) / (re - rs)));
  const seg = (id: string, kind: StripKind, s: Instant, e: Instant): StripSegment => {
    const x = frac(s);
    return { id, kind, x: Math.min(x, 1 - STRIP_MIN_W), w: Math.max(STRIP_MIN_W, frac(e) - x) };
  };

  const out: StripSegment[] = [];
  for (const e of timed) out.push(seg(`e:${e.id}`, 'event', e.start, e.end));
  for (const t of a.tasks) {
    if (t.status === 'done' && t.completedAt != null && today(t.completedAt) && t.completedAt <= now) out.push(seg(`d:${t.id}`, 'done', t.completedAt, t.completedAt));
  }
  const byId = new Map(a.tasks.map(t => [t.id, t]));
  const moving = new Set<string>();
  for (const r of a.pending) {
    if (!isTaskRecommendation(r)) continue;
    const t = byId.get(r.taskId);
    if (!t || r.proposedStart == null || !today(r.proposedStart)) continue;
    moving.add(t.id);
    const len = t.estimateMin * 60_000;
    if (t.scheduledAt != null && today(t.scheduledAt)) out.push(seg(`f:${r.id}`, 'from', t.scheduledAt, t.scheduledAt + len));
    out.push(seg(`t:${r.id}`, 'to', r.proposedStart, r.proposedStart + len));
  }
  for (const b of a.plan) {
    if (b.type !== 'task' || !b.taskId || b.end <= now || moving.has(b.taskId)) continue;
    out.push(seg(`p:${b.id}`, b.taskId === a.heroId ? 'now' : 'task', b.start, b.end));
  }

  const ticks: DayStrip['ticks'] = [];
  for (let m = startMin; m <= endMin; m += 180) ticks.push({ label: String((m / 60) % 24).padStart(2, '0'), x: frac(at(m)) });
  return { segments: out, now: now >= rs && now <= re ? frac(now) : null, ticks };
}

/* ---------- The now card ---------- */

export interface HeroWindow {
  /** "Best use of the next 65 min". */
  eyebrow: string;
  /** Share of the window the task takes, 0..1. Null when there is no window to draw. */
  fill: number | null;
  /** "08:40–08:50 · 55 min spare", or "Needs 1h 30m · 65 min open". */
  left: string;
  /** "Standup 09:45", or "Free until 22:00". */
  right: string;
}

export function heroWindow(win: Window | null, estimateMin: number, tz: string): HeroWindow {
  if (!win) return { eyebrow: 'No opening in the next two days', fill: null, left: '', right: '' };
  const free = formatDuration(win.minutes);
  const eyebrow = win.tomorrow ? `First opening tomorrow ${formatHM(win.start, tz)}`
    : win.current ? `After ${win.current.title}, ${free} free`
      : win.later ? `Next opening ${formatHM(win.start, tz)}, ${free}`
        : `Best use of the next ${free}`;
  const fits = estimateMin <= win.minutes;
  const spare = win.minutes - estimateMin;
  const left = fits
    ? `${formatHM(win.start, tz)}–${formatHM(win.start + estimateMin * 60_000, tz)}${spare >= 5 ? ` · ${formatDuration(spare)} spare` : ''}`
    : `Needs ${formatDuration(estimateMin)} · ${free} open`;
  const right = win.until ? `${win.until} ${formatHM(win.end, tz)}` : `Free until ${formatHM(win.end, tz)}`;
  return { eyebrow, fill: Math.min(1, estimateMin / Math.max(1, win.minutes)), left, right };
}

const EFFORT = { low: 'low effort', medium: 'moderate effort', high: 'deep focus' } as const;

/** "Client work · 10 min · low effort". */
export function heroMeta(task: Task, projectName?: string): string {
  return [projectName, formatDuration(task.estimateMin), EFFORT[task.demand]].filter(Boolean).join(' · ');
}

export interface Chip { key: FactorKey; label: string }

/** Up to three short labels for the strongest reasons, in the order `whyLines` gives them. */
export function factorChips(lines: WhyLine[], item: RankedTask, now: Instant, tz: string): Chip[] {
  const label = (l: WhyLine): string => {
    switch (l.key) {
      case 'energy_match': return l.title === 'Demanding for your energy' ? 'Demanding' : 'Energy fits';
      case 'time_fit': return item.fits ? 'Fits the gap' : 'First block fits';
      case 'urgency': {
        const d = item.task.deadline;
        if (d == null) return 'Urgent';
        if (d < now) return 'Past due';
        return dayDiff(now, d, tz) === 0 ? `Due ${formatHM(d, tz)}` : `Due ${formatDeadline(d, now, tz)}`;
      }
      case 'strategic': return 'Matters';
      case 'unblocks': return item.unblocks.length === 1 ? 'Unblocks 1' : `Unblocks ${item.unblocks.length}`;
      case 'completion': return 'Started';
      case 'switching': return 'Same project';
    }
  };
  return lines.slice(0, 3).map(l => ({ key: l.key, label: label(l) }));
}

/** Each reason's share of the strongest, 0..1, for the bars under "Why first". */
export function reasonWeights(lines: WhyLine[]): number[] {
  const max = Math.max(0, ...lines.map(l => l.points));
  return lines.map(l => (max > 0 ? Math.max(0.08, Math.max(0, l.points) / max) : 0));
}

/* ---------- Then, in the gaps ---------- */

export type GapRow =
  | { kind: 'task'; id: string; item: RankedTask; rank: number; at?: Instant; label: string; note?: string }
  | { kind: 'event'; id: string; event: FixedEvent; at: Instant; label: string }
  | { kind: 'approval'; id: string; rec: TaskRecommendation; at: Instant; label: string };

/** When the plan puts a task, searching today first. */
export function plannedStart(taskId: string, plans: PlanBlock[][]): Instant | undefined {
  for (const day of plans) for (const b of day) if (b.type === 'task' && b.taskId === taskId) return b.start;
  return undefined;
}

/** "09:45" today, "Tmrw" tomorrow, "Thu" later this week. */
export function gutterLabel(t: Instant, now: Instant, tz: string): string {
  const d = dayDiff(now, t, tz);
  if (d <= 0) return formatHM(t, tz);
  if (d === 1) return 'Tmrw';
  return WEEKDAY_SHORT[toWall(t, tz).weekday] ?? '';
}

/**
 * The shortlist after the top task, in time order. Today's fixed events between now and the last task placed today
 * are shown for context; approvals sit at the time they would change. A task the plan has not placed today says so.
 */
export function gapRows(a: {
  now: Instant; tz: string; shown: RankedTask[]; plans: PlanBlock[][]; events: FixedEvent[]; pending: Recommendation[]; tasks: Task[];
}): GapRow[] {
  const { now, tz } = a;
  const timed: GapRow[] = [];
  const later: GapRow[] = [];
  a.shown.forEach((item, i) => {
    const at = plannedStart(item.task.id, a.plans);
    const rank = i + 2;
    if (at == null) {
      later.push({ kind: 'task', id: item.task.id, item, rank, label: 'Later', note: 'Not in the plan this week' });
      return;
    }
    const d = dayDiff(now, at, tz);
    const note = d > 0 ? `Not planned today · ${d === 1 ? 'tomorrow' : WEEKDAY_SHORT[toWall(at, tz).weekday]} ${formatHM(at, tz)}` : undefined;
    timed.push({ kind: 'task', id: item.task.id, item, rank, at, label: gutterLabel(at, now, tz), note });
  });

  const byId = new Map(a.tasks.map(t => [t.id, t]));
  for (const r of a.pending) {
    if (!isTaskRecommendation(r)) continue;
    const t = byId.get(r.taskId);
    const at = t?.scheduledAt != null && t.scheduledAt > now ? t.scheduledAt : r.proposedStart;
    if (at == null) continue;
    timed.push({ kind: 'approval', id: `a:${r.id}`, rec: r, at, label: gutterLabel(at, now, tz) });
  }

  const todayRows = timed.filter(r => dayDiff(now, r.at!, tz) === 0);
  const horizon = todayRows.length ? Math.max(...todayRows.map(r => r.at!)) : null;
  const upcoming = a.events.filter(e => !e.allDay && e.start > now && dayDiff(now, e.start, tz) === 0).sort((x, y) => x.start - y.start);
  const context = horizon == null ? upcoming.slice(0, 1) : upcoming.filter(e => e.start <= horizon);
  for (const e of context) timed.push({ kind: 'event', id: `e:${e.id}`, event: e, at: e.start, label: formatHM(e.start, tz) });

  const order = { event: 0, approval: 1, task: 2 } as const;
  timed.sort((x, y) => x.at! - y.at! || order[x.kind] - order[y.kind]);
  return [...timed, ...later];
}

/* ---------- Header and empty state ---------- */

const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

/** "Tuesday 20 October". */
export function dayTitle(now: Instant, tz: string): string {
  const w = toWall(now, tz);
  return `${WEEKDAY_LONG[w.weekday]} ${w.day} ${MONTH_NAMES[w.month - 1]}`;
}

/** "4h 10m free left", from the minutes still free today inside working hours. */
export function freeLeftLine(freeMin: number): string {
  return freeMin >= 5 ? `${formatDuration(freeMin)} free left` : 'No free time left today';
}

/** The first planned task that starts after now, for the "nothing fits" card. */
export function nextPlanned(plans: PlanBlock[][], now: Instant): PlanBlock | undefined {
  for (const day of plans) for (const b of day) if (b.type === 'task' && b.start > now) return b;
  return undefined;
}
