/**
 * The focus session that is still open (PAR-164). Pure. It is saved on start, pause, resume, a longer length and
 * finish, not on every tick: while it runs, the minutes come from the time it last started, so closing the app loses none.
 */
import { MINUTE, type Id, type Instant, type Task } from '@parabolic/shared';

export interface ActiveFocus {
  taskId: Id;
  startedAt: Instant;
  plannedMin: number;
  /** Focused time counted before `runningSince`. */
  activeMs: number;
  /** When it last started running; null while paused or finished. */
  runningSince: Instant | null;
  interruptions: number;
  capacityAtStart: number;
  plannedStart?: Instant;
  /** Finished and waiting for its review, so it reopens there rather than paused. */
  ended?: boolean;
}

/** Focused time so far: never less than what was counted (the clock can move back), never more than planned. */
export function focusElapsedMs(a: ActiveFocus, now: Instant): number {
  const running = a.runningSince == null ? 0 : Math.max(0, now - a.runningSince);
  return Math.max(a.activeMs, Math.min(a.plannedMin * MINUTE, a.activeMs + running));
}

export function pauseFocus(a: ActiveFocus, now: Instant): ActiveFocus {
  return { ...a, activeMs: focusElapsedMs(a, now), runningSince: null };
}

export function resumeFocus(a: ActiveFocus, now: Instant): ActiveFocus {
  if (a.runningSince != null) return a;
  const { ended: _, ...rest } = a;
  return { ...rest, runningSince: now };
}

/** The open session, or null once its task is done or gone. */
export function liveFocus(a: ActiveFocus | null, tasks: Task[]): ActiveFocus | null {
  if (!a) return null;
  const t = tasks.find(x => x.id === a.taskId);
  return t && (t.status === 'todo' || t.status === 'in_progress') ? a : null;
}

/** Which task Focus opens when `id` is asked for: one session at a time, so another open one wins. */
export function focusTarget(a: ActiveFocus | null, tasks: Task[], id: Id): { id: Id; blocked: boolean } {
  const open = liveFocus(a, tasks);
  return open && open.taskId !== id ? { id: open.taskId, blocked: true } : { id, blocked: false };
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** A saved value as a session, or null when it is not one (broken, or from another version). */
export function readActiveFocus(v: unknown): ActiveFocus | null {
  if (typeof v !== 'object' || v === null) return null;
  const a = v as Partial<Record<keyof ActiveFocus, unknown>>;
  const ok = typeof a.taskId === 'string' && finite(a.startedAt) && finite(a.plannedMin) && a.plannedMin > 0
    && finite(a.activeMs) && a.activeMs >= 0 && (a.runningSince === null || finite(a.runningSince))
    && finite(a.interruptions) && finite(a.capacityAtStart)
    && (a.plannedStart === undefined || finite(a.plannedStart)) && (a.ended === undefined || typeof a.ended === 'boolean');
  return ok ? (v as ActiveFocus) : null;
}
