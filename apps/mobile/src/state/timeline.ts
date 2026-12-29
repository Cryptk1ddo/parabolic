/**
 * Timeline views: which days each view shows, how the arrows move, and the per-day
 * items and load the views draw. Pure, so the rules are testable and the views stay thin.
 */
import {
  MINUTE, MONTH_NAMES, addDays, addMonths, fromWall, minuteOfDay, mondayColumn, startOfDay, toWall,
  type FixedEvent, type FocusSession, type Instant, type Task,
} from '@parabolic/shared';
import type { PlanBlock } from '@parabolic/scheduler';
import { pastTasks, snoozed } from './day-review';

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

/**
 * Where the arrows and swipes go: a day, a week, a month or a quarter at a time. The 3-day view moves a day at a
 * time, so any three days in a row can sit side by side (yesterday, today and tomorrow, say).
 */
export function shiftSelected(mode: TimelineView, selected: Instant, dir: -1 | 1, tz: string): Instant {
  if (mode === 'month') return addMonths(selected, dir, tz);
  if (mode === 'quarter') return addMonths(selected, dir * 3, tz);
  const step = mode === 'week' ? 7 : 1;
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
/**
 * How a block is drawn on the Day view (Paper: "Timeline / Today"): a fixed event, a meal, a training session,
 * flexible work, or a finished focus session.
 */
export type DayLook = 'event' | 'meal' | 'training' | 'task' | 'focus';

export interface DayItem {
  id: string; start: Instant; end: Instant; title: string; tone: Tone;
  icon: 'bolt' | 'ring' | 'walk' | 'check'; taskId?: string; fixed: boolean; past: boolean;
  look: DayLook;
  /** What follows the times on the block's second line: "calendar", "55 min focused". */
  note?: string;
  /** Read-only here because it comes from the phone's calendar. */
  fromCalendar?: boolean;
  /** A task whose planned time passed without it being done. Fixed only so it cannot be dragged or counted as load. */
  missed?: boolean;
  /** Set on fixed events. `editable` is true for the ones made in Parabolic; calendar events are read-only here. */
  eventId?: string; editable?: boolean;
}

const toneForTask = (t: Task): Tone => (t.kind === 'physical' ? 'physical' : t.demand === 'high' ? 'high' : t.demand === 'medium' ? 'medium' : 'low');
const toneForEvent = (e: FixedEvent): Tone => (e.kind === 'meeting' ? 'high' : e.kind === 'training' ? 'physical' : 'low');
/** Events are only told apart by title for meals: there is no meal kind in the calendar data. */
const MEAL = /\b(breakfast|brunch|lunch|dinner|supper)\b/i;
export function eventLook(e: Pick<FixedEvent, 'kind' | 'title'>): DayLook {
  return e.kind === 'training' ? 'training' : MEAL.test(e.title) ? 'meal' : 'event';
}
const iconFor = (tone: Tone): DayItem['icon'] => (tone === 'physical' ? 'walk' : tone === 'low' ? 'ring' : tone === 'done' ? 'check' : 'bolt');

/** All-day events covering any part of the day, for the line above the Day grid. */
export function allDayOn(events: FixedEvent[], d0: Instant, d1: Instant): FixedEvent[] {
  return events.filter(e => e.allDay && e.start < d1 && e.end > d0);
}

/** Minutes the planner rounds "now" up to: a planned task ending inside that step is no longer in the plan. */
const PLAN_STEP = 5 * MINUTE;

/** Everything drawn for one day: planned blocks, missed tasks, fixed events, and finished focus sessions. */
export function buildDayItems(a: {
  plan: PlanBlock[] | null; tasks: Task[]; events: FixedEvent[]; sessions: FocusSession[]; now: Instant; d0: Instant; d1: Instant;
  /** The real time, when `now` is only a stand-in for "this whole day is past (or ahead)". */
  clock?: Instant;
  /** The task with an open focus session (PAR-164): drawn at its planned time, never as missed. */
  focusing?: string;
}): DayItem[] {
  const { plan, tasks, events, sessions, now, d0, d1, clock = now, focusing } = a;
  const out: DayItem[] = [];
  const byId = new Map(tasks.map(t => [t.id, t]));
  const missed = pastTasks(tasks, clock, focusing);
  // A plan worked out a moment ago may still hold a task that has been missed since; it is drawn once, below.
  const missedIds = new Set(missed.map(t => t.id));
  if (plan) {
    for (const b of plan) {
      if (b.type === 'open' || b.type === 'break' || (b.taskId != null && missedIds.has(b.taskId))) continue;
      if (b.type === 'event') {
        const e = events.find(x => x.id === b.eventId);
        // An all-day event is a line above the grid (`allDayOn`), not a block that fills it.
        if (e?.allDay) continue;
        const tone = e ? toneForEvent(e) : 'low';
        const cal = e != null && e.source !== 'parabolic';
        out.push({
          id: b.id, start: b.start, end: b.end, title: b.title, tone, icon: iconFor(tone), fixed: true, past: b.end <= now, eventId: e?.id, editable: e?.source === 'parabolic',
          look: e ? eventLook(e) : 'event', note: cal ? 'calendar' : undefined, fromCalendar: cal,
        });
      } else {
        const t = byId.get(b.taskId ?? '');
        const tone = t ? toneForTask(t) : 'medium';
        out.push({ id: b.id, start: b.start, end: b.end, title: b.title, tone, icon: iconFor(tone), taskId: b.taskId, fixed: false, past: false, look: t?.kind === 'physical' ? 'training' : 'task' });
      }
    }
  } else {
    for (const e of events.filter(x => !x.allDay && x.start >= d0 && x.start < d1)) {
      const tone = toneForEvent(e);
      const cal = e.source !== 'parabolic';
      out.push({ id: `ev:${e.id}`, start: e.start, end: e.end, title: e.title, tone, icon: iconFor(tone), fixed: true, past: true, eventId: e.id, editable: !cal, look: eventLook(e), note: cal ? 'calendar' : undefined, fromCalendar: cal });
    }
  }
  const onDay = (t: Instant) => t >= d0 && t < d1;
  const planned = (t: Task, start: Instant, extra: Pick<DayItem, 'id' | 'fixed' | 'past' | 'missed' | 'note'>): DayItem => {
    const tone = toneForTask(t);
    return { start, end: start + t.estimateMin * MINUTE, title: t.title, tone, icon: iconFor(tone), taskId: t.id, look: t.kind === 'physical' ? 'training' : 'task', ...extra };
  };
  for (const t of missed.filter(x => onDay(x.scheduledAt))) {
    out.push(planned(t, t.scheduledAt, { id: `missed:${t.id}`, fixed: true, past: true, missed: true, note: snoozed(t, clock) ? 'Snoozed' : 'Not done' }));
  }
  // The other side of the same moment: a task still running (or about to end) that the plan has already stepped past.
  const drawn = new Set(out.map(i => i.taskId));
  for (const t of tasks) {
    const at = t.scheduledAt;
    if ((t.status !== 'todo' && t.status !== 'in_progress') || at == null || !onDay(at) || drawn.has(t.id)) continue;
    const over = at + t.estimateMin * MINUTE <= clock;
    // Focus running past the planned time keeps the block, fixed so that it cannot be dragged and adds no load.
    if (at <= clock + PLAN_STEP && (!over || t.id === focusing)) out.push(planned(t, at, { id: `task:${t.id}`, fixed: over, past: false }));
  }
  for (const s of sessions.filter(x => x.startedAt >= d0 && x.startedAt < d1 && x.endedAt <= now)) {
    out.push({ id: `se:${s.id}`, start: s.startedAt, end: s.endedAt, title: byId.get(s.taskId)?.title ?? 'Focus session', tone: 'done', icon: 'check', taskId: s.taskId, fixed: true, past: true, look: 'focus', note: `${s.activeMin} min focused` });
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

/**
 * The 3-day and week grids are strips of day columns. `columns` are on screen at once; a gesture lands on a
 * multiple of `step` columns and travels at most `reach` columns, the strip drawn beyond each edge.
 */
export function stripSpec(view: 'three' | 'week'): { columns: number; step: number; reach: number } {
  return view === 'week' ? { columns: 7, step: 7, reach: 7 } : { columns: 3, step: 1, reach: 3 };
}

/** A sideways swipe of a page-stepping strip turns the page past this share of it, or when flicked this fast (pt/s). */
const STRIP_COMMIT_SHARE = 0.22;
const STRIP_COMMIT_VELOCITY = 450;
/** A column-stepping strip lands where its momentum would carry it after this many seconds, as Google Calendar's 3-day view does. */
const STRIP_GLIDE_S = 0.2;

/**
 * Where a released strip settles, in columns. `base` is the slot drawn as current, `start` where the swipe began
 * (mid-settle it can be between columns), `pos` where the finger left it (positive is later), `vx` the finger's
 * speed in pt/s (negative moves to later days). A page-stepping strip always lands a whole number of pages from
 * `base`, so the week never starts mid-week. Runs on the UI thread.
 */
export function stripTarget(a: { base: number; start: number; pos: number; vx: number; colW: number; step: number; reach: number }): number {
  'worklet';
  const from = a.step > 1 ? a.base + Math.round((a.start - a.base) / a.step) * a.step : Math.round(a.start);
  if (a.step > 1) {
    const moved = (a.pos - a.start) / a.step;
    const dir = moved > STRIP_COMMIT_SHARE || a.vx < -STRIP_COMMIT_VELOCITY ? 1 : moved < -STRIP_COMMIT_SHARE || a.vx > STRIP_COMMIT_VELOCITY ? -1 : 0;
    return from + dir * a.step;
  }
  const projected = Math.round(a.pos - (a.vx / a.colW) * STRIP_GLIDE_S);
  return Math.max(from - a.reach, Math.min(from + a.reach, projected)) || 0; // never -0
}

/**
 * Where the day carousel sits under a finger, in slots. `joinedAt` is how far the finger had already travelled when
 * the neighbouring days appeared: the page moves from there, so it never jumps to catch up. Runs on the UI thread.
 */
export function dragPosition(a: { base: number; joinedAt: number; translation: number; width: number }): number {
  'worklet';
  return a.base - (a.translation - a.joinedAt) / a.width;
}

/** The first day a 3-day or week grid shows for the selected day: the day itself, or its Monday. */
export function stripStart(view: 'three' | 'week', selected: Instant, tz: string): Instant {
  return viewDays(view, selected, tz)[0]!;
}

/**
 * Where an instant sits on a day column of a multi-day grid, in wall-clock minutes from the column's midnight.
 * Columns share one hour rail, so a block at 10:00 lines up with 10:00 even on the day the clocks change.
 * Anything from the next midnight on sits at the bottom (24:00), anything before the column's day at the top.
 */
export function wallMinute(t: Instant, d0: Instant, tz: string): number {
  if (t <= d0) return 0;
  if (t >= addDays(d0, 1, tz)) return 24 * 60;
  return minuteOfDay(t, tz);
}
