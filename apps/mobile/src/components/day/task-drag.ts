/** Body or edge of a flexible task being dragged on the day grid. */
export type TaskDragKind = 'move' | 'start' | 'end';

export const TASK_SNAP_MIN = 15;

export interface LiveBounds {
  startMin: number;
  endMin: number;
  /** Snapped delta actually applied, in minutes (start shift for move/start, end shift for end). */
  delta: number;
}

export function kindFromMode(mode: number): TaskDragKind {
  'worklet';
  return mode === 1 ? 'start' : mode === 2 ? 'end' : 'move';
}

/**
 * Where a dragged flexible task sits, snapped to 15 minutes and clamped to the day.
 * Move keeps the length; start/end resize that edge. Never crosses midnight.
 */
export function liveBounds(startMin: number, durMin: number, dayMin: number, kind: TaskDragKind, rawDeltaMin: number): LiveBounds {
  'worklet';
  const d = Math.round(rawDeltaMin / TASK_SNAP_MIN) * TASK_SNAP_MIN;
  const dur = Math.max(TASK_SNAP_MIN, durMin);
  if (kind === 'move') {
    const start = Math.max(0, Math.min(startMin + d, Math.max(0, dayMin - dur)));
    return { startMin: start, endMin: start + dur, delta: start - startMin };
  }
  if (kind === 'start') {
    const start = Math.max(0, Math.min(startMin + d, startMin + dur - TASK_SNAP_MIN));
    return { startMin: start, endMin: startMin + dur, delta: start - startMin };
  }
  const end = Math.max(startMin + TASK_SNAP_MIN, Math.min(startMin + dur + d, dayMin));
  return { startMin, endMin: end, delta: end - (startMin + dur) };
}

/**
 * Start instant to hand to the existing move sheet (`/task/[id]?later=1&at=`).
 * The sheet always applies the task's estimate, so an end-edge drop is a same-length
 * placement that ends where the handle was released.
 */
export function proposedStartMs(itemStart: number, _itemEnd: number, _kind: TaskDragKind, deltaMin: number): number {
  return itemStart + deltaMin * 60_000;
}
