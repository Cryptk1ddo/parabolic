/**
 * The Focus timer's rules (PAR-072). Pure: the screen passes the clock in.
 * Minutes on the dial are minutes from now, so the next fixed event drifts toward 12 as time passes.
 */
import { MINUTE, formatDuration, formatHM, type FixedEvent, type Instant } from '@parabolic/shared';

export const MIN_LENGTH = 5;
export const MAX_LENGTH = 120;
/** How close (minutes) a drag has to come to a snap point to land on it. */
export const SNAP_PULL = 2;

/** The dial's full turn in minutes: 60 like a kitchen timer, 120 for longer blocks. */
export function faceMinutes(planned: number, estimate: number): 60 | 120 {
  return Math.max(planned, estimate) > 60 ? 120 : 60;
}

/** The next fixed event that starts after `now` (all-day labels don't count). */
export function nextEvent(events: FixedEvent[], now: Instant): FixedEvent | undefined {
  let best: FixedEvent | undefined;
  for (const e of events) if (!e.allDay && e.start > now && (!best || e.start < best.start)) best = e;
  return best;
}

const clamp = (v: number) => Math.max(MIN_LENGTH, Math.min(MAX_LENGTH, Math.round(v)));

/**
 * The length the session opens with: the estimate, capped at 25 on a low-capacity day (90 otherwise), and ending
 * before the next fixed event when there are at least 10 minutes before it.
 */
export function defaultLength(a: { estimate: number; low: boolean; untilMin?: number }): number {
  let m = Math.min(a.estimate, a.low ? 25 : 90);
  if (a.untilMin != null && a.untilMin >= 10) m = Math.min(m, a.untilMin);
  return clamp(Math.max(10, m));
}

export interface Snap { min: number; label: string; kind: 'preset' | 'estimate' | 'until' }

/** The chips under the dial, shortest first, without duplicates. */
export function snapPoints(a: { estimate: number; untilMin?: number; untilTitle?: string }): Snap[] {
  const out: Snap[] = [];
  const add = (s: Snap) => { if (s.min >= MIN_LENGTH && s.min <= MAX_LENGTH && !out.some(x => x.min === s.min)) out.push(s); };
  add({ min: clamp(a.estimate), label: `Estimate · ${clamp(a.estimate)}`, kind: 'estimate' });
  if (a.untilMin != null && a.untilMin >= 10) {
    const m = Math.floor(a.untilMin);
    add({ min: clamp(m), label: `Until ${(a.untilTitle ?? 'next event').toLowerCase()} · ${clamp(m)}`, kind: 'until' });
  }
  add({ min: 25, label: '25 min', kind: 'preset' });
  return out.sort((x, y) => x.min - y.min);
}

/**
 * A drag on the dial, as a clockwise angle from 12 in turns (0..1), to minutes: 5-minute steps, pulled onto a snap
 * point within `SNAP_PULL` minutes.
 */
export function dragToMinutes(turns: number, face: number, snaps: Snap[]): number {
  'worklet';
  const raw = (((turns % 1) + 1) % 1) * face || face;
  const near = snaps.find(s => Math.abs(s.min - raw) <= SNAP_PULL);
  if (near) return near.min;
  return Math.max(MIN_LENGTH, Math.min(face, Math.round(raw / 5) * 5));
}

/** Angle of a point relative to the dial's centre, clockwise from 12, in turns (0..1). */
export function turnsAt(dx: number, dy: number): number {
  'worklet';
  const a = Math.atan2(dx, -dy) / (2 * Math.PI);
  return a < 0 ? a + 1 : a;
}

export interface DialLine { text: string; tone: 'calm' | 'warn' }

/**
 * The line under the dial. `endsAt` is when the session ends at the current pace (or would, resumed now).
 * Starting: "10 min to spare before Standup 09:35". Running: "Standup in 42 min · 10 min to spare".
 * Over: "Runs 15 min into Standup".
 */
export function dialLine(a: { now: Instant; endsAt: Instant; event?: FixedEvent; tz: string; running: boolean }): DialLine | null {
  const e = a.event;
  if (!e) return null;
  const spare = Math.round((e.start - a.endsAt) / MINUTE);
  if (spare < 0) return { text: `Runs ${formatDuration(-spare)} into ${e.title}`, tone: 'warn' };
  const left = spare === 0 ? 'no time to spare' : `${formatDuration(spare)} to spare`;
  if (a.running) return { text: `${e.title} in ${formatDuration(Math.max(1, Math.round((e.start - a.now) / MINUTE)))} · ${left}`, tone: 'calm' };
  return { text: `${left.charAt(0).toUpperCase()}${left.slice(1)} before ${e.title} ${formatHM(e.start, a.tz)}`, tone: 'calm' };
}

/** Where the event mark sits on the face, in turns, or null when it is beyond the face or already started. */
export function eventTurns(now: Instant, event: FixedEvent | undefined, face: number): number | null {
  if (!event) return null;
  const m = (event.start - now) / MINUTE;
  return m > 0 && m < face ? m / face : null;
}

/** "mm:ss" for seconds left; whole minutes past an hour stay in the minutes ("75:00"). */
export function clock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec - 0.001));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
