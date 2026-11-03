/**
 * Timeline views: which days each view shows, how the arrows move, and the per-day
 * items and load the views draw. Pure, so the rules are testable and the views stay thin.
 */
import {
  MINUTE, MONTH_NAMES, addDays, addMonths, fromWall, mondayColumn, startOfDay, toWall,
  type FixedEvent, type FocusSession, type Instant, type Task,
} from '@parabolic/shared';
import type { PlanBlock } from '@parabolic/scheduler';

export type TimelineView = 'day' | 'three' | 'week' | 'month' | 'quarter';

export const VIEW_OPTIONS: { value: TimelineView; label: string }[] = [
  { value: 'day', label: 'Today' },
  { value: 'three', label: '3 days' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'quarter', label: 'Quarter' },
];

/** The days a view shows, as local midnights. Month and Quarter are drawn from `monthGrid`, so they return just the day. */
export function viewDays(mode: TimelineView, selected: Instant, tz: string): Instant[] {
  const d = startOfDay(selected, tz);
  if (mode === 'three') return [0, 1, 2].map(i => addDays(d, i, tz));
  if (mode === 'week') {
    const monday = addDays(d, -mondayColumn(d, tz), tz);
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i, tz));
  }
  return [d];
}

/** The calendar quarter holding the day: its three months, each as the local midnight of its first day. */
export function quarterMonths(selected: Instant, tz: string): Instant[] {
  const w = toWall(selected, tz);
  const first = fromWall(w.year, w.month - ((w.month - 1) % 3), 1, 0, 0, tz);
  return [0, 1, 2].map(i => addMonths(first, i, tz));
}

/** Where the arrows and swipes go: one day, three days, a week, a month or a quarter at a time. */
export function shiftSelected(mode: TimelineView, selected: Instant, dir: -1 | 1, tz: string): Instant {
  if (mode === 'month') return addMonths(selected, dir, tz);
  if (mode === 'quarter') return addMonths(selected, dir * 3, tz);
  const step = mode === 'day' ? 1 : mode === 'three' ? 3 : 7;
  return addDays(startOfDay(selected, tz), dir * step, tz);
}

const MON = (m: number) => MONTH_NAMES[m - 1]!;

/** Big and small header text: "20 October", "20–22 October", "Oct 2026". */
export function viewTitle(mode: TimelineView, selected: Instant, tz: string): { big: string; small: string } {
  const days = viewDays(mode, selected, tz);
  const first = toWall(days[0]!, tz);
  if (mode === 'month') return { big: MON(first.month).slice(0, 3), small: String(first.year) };
  if (mode === 'quarter') return { big: `Q${Math.floor((first.month - 1) / 3) + 1}`, small: String(first.year) };
  if (days.length === 1) return { big: String(first.day), small: MON(first.month) };
  const last = toWall(days[days.length - 1]!, tz);
  if (last.month === first.month) return { big: `${first.day}–${last.day}`, small: MON(first.month) };
  return { big: `${first.day}–${last.day}`, small: `${MON(first.month).slice(0, 3)}–${MON(last.month).slice(0, 3)}` };
}

export type Tone = 'high' | 'medium' | 'low' | 'physical' | 'done';
export interface DayItem {
  id: string; start: Instant; end: Instant; title: string; tone: Tone;
  icon: 'bolt' | 'ring' | 'walk' | 'check'; taskId?: string; fixed: boolean; past: boolean;
  /** Set on fixed events. `editable` is true for the ones made in Parabolic; calendar events are read-only here. */
  eventId?: string; editable?: boolean;
}

const toneForTask = (t: Task): Tone => (t.kind === 'physical' ? 'physical' : t.demand === 'high' ? 'high' : t.demand === 'medium' ? 'medium' : 'low');
const toneForEvent = (e: FixedEvent): Tone => (e.kind === 'meeting' ? 'high' : e.kind === 'training' ? 'physical' : 'low');
const iconFor = (tone: Tone): DayItem['icon'] => (tone === 'physical' ? 'walk' : tone === 'low' ? 'ring' : tone === 'done' ? 'check' : 'bolt');

/** Everything drawn for one day: planned blocks, fixed events, and finished focus sessions. */
/** All-day events covering any part of the day, for the line above the Day grid. */
export function allDayOn(events: FixedEvent[], d0: Instant, d1: Instant): FixedEvent[] {
  return events.filter(e => e.allDay && e.start < d1 && e.end > d0);
}

export function buildDayItems(a: {
  plan: PlanBlock[] | null; tasks: Task[]; events: FixedEvent[]; sessions: FocusSession[]; now: Instant; d0: Instant; d1: Instant;
}): DayItem[] {
  const { plan, tasks, events, sessions, now, d0, d1 } = a;
  const out: DayItem[] = [];
  const byId = new Map(tasks.map(t => [t.id, t]));
  if (plan) {
    for (const b of plan) {
      if (b.type === 'open' || b.type === 'break') continue;
      if (b.type === 'event') {
        const e = events.find(x => x.id === b.eventId);
        // An all-day event is a line above the grid (`allDayOn`), not a block that fills it.
        if (e?.allDay) continue;
        const tone = e ? toneForEvent(e) : 'low';
        out.push({ id: b.id, start: b.start, end: b.end, title: b.title, tone, icon: iconFor(tone), fixed: true, past: b.end <= now, eventId: e?.id, editable: e?.source === 'parabolic' });
      } else {
        const t = byId.get(b.taskId ?? '');
        const tone = t ? toneForTask(t) : 'medium';
        out.push({ id: b.id, start: b.start, end: b.end, title: b.title, tone, icon: iconFor(tone), taskId: b.taskId, fixed: false, past: false });
      }
    }
  } else {
    for (const e of events.filter(x => !x.allDay && x.start >= d0 && x.start < d1)) {
      const tone = toneForEvent(e);
      out.push({ id: `ev:${e.id}`, start: e.start, end: e.end, title: e.title, tone, icon: iconFor(tone), fixed: true, past: true, eventId: e.id, editable: e.source === 'parabolic' });
    }
  }
  for (const s of sessions.filter(x => x.startedAt >= d0 && x.startedAt < d1 && x.endedAt <= now)) {
    out.push({ id: `se:${s.id}`, start: s.startedAt, end: s.endedAt, title: byId.get(s.taskId)?.title ?? 'Focus session', tone: 'done', icon: 'check', taskId: s.taskId, fixed: true, past: true });
  }
  return out.sort((x, y) => x.start - y.start);
}

/** Minutes of open time in a day's plan. */
export function openMinutes(plan: PlanBlock[] | null): number {
  return (plan ?? []).filter(b => b.type === 'open').reduce((sum, b) => sum + (b.end - b.start) / MINUTE, 0);
}

/** Flexible work planned in a day against the day's budget. ratio > 1 means over capacity. */
export function dayLoad(items: DayItem[], budgetMin: number): { taskMin: number; ratio: number } {
  const taskMin = items.filter(i => !i.fixed).reduce((sum, i) => sum + (i.end - i.start) / MINUTE, 0);
  return { taskMin: Math.round(taskMin), ratio: budgetMin > 0 ? taskMin / budgetMin : 0 };
}

export const BUSY_RATIO = 0.85;

/**
 * Side-by-side columns for items that overlap in time, as calendar apps do, so nothing is drawn on top of
 * anything else. Items that chain together form one cluster; inside it each item takes the first free
 * lane and the cluster's width is split by its busiest moment. `minMin` is the shortest an item is
 * drawn (a short block still takes room), so very short items do not hide behind their neighbours.
 */
export function layoutLanes(items: DayItem[], minMin = 0): Map<string, { lane: number; lanes: number }> {
  const end = (i: DayItem) => Math.max(i.end, i.start + minMin * MINUTE);
  const sorted = [...items].sort((a, b) => a.start - b.start || end(b) - end(a));
  const out = new Map<string, { lane: number; lanes: number }>();
  let cluster: { item: DayItem; lane: number }[] = [];
  let clusterEnd = -Infinity;
  const flush = () => {
    const lanes = cluster.reduce((m, c) => Math.max(m, c.lane + 1), 1);
    for (const c of cluster) out.set(c.item.id, { lane: c.lane, lanes });
    cluster = [];
  };
  const laneEnds: number[] = [];
  for (const it of sorted) {
    if (cluster.length && it.start >= clusterEnd) { flush(); laneEnds.length = 0; clusterEnd = -Infinity; }
    let lane = laneEnds.findIndex(e => e <= it.start);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = end(it);
    cluster.push({ item: it, lane });
    clusterEnd = Math.max(clusterEnd, end(it));
  }
  flush();
  return out;
}

/**
 * The earliest start inside [from, to] where something `durationMin` long fits without touching any item, or null.
 * Used to put a label inside a band without covering a block.
 */
export function freeSpot(items: { start: Instant; end: Instant }[], from: Instant, to: Instant, durationMin: number): Instant | null {
  const dur = durationMin * MINUTE;
  const starts = [from, ...items.map(i => i.end).filter(e => e > from && e < to)].sort((a, b) => a - b);
  return starts.find(c => c + dur <= to && !items.some(i => i.start < c + dur && i.end > c)) ?? null;
}
