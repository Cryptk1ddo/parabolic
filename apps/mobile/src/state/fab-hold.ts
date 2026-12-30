/**
 * Press-and-hold on the quick-actions button: slide to an action and let go, or keep still to talk.
 * Pure geometry and text helpers, shared by the gesture worklets and the tests.
 */

/** Where the finger is during a hold. Rows are indexed top to bottom. */
export const HOLD_NONE = -1;
export const HOLD_FAB = -2;
export const HOLD_PILL = -3;

export interface HoldLayout {
  fabLeft: number;
  fabTop: number;
  fab: number;
  rows: number;
  rowH: number;
  rowGap: number;
  /** Between the lowest row and the button. */
  listGap: number;
  /** The rows never run closer than this to the left edge. */
  side: number;
  /** The primary pill's width once open, and the gap between it and the button. */
  pillW: number;
  pillGap: number;
}

/** Top edge of row `i` (0 is the top row). */
export function holdRowTop(l: HoldLayout, i: number): number {
  'worklet';
  const listH = l.rows * l.rowH + Math.max(0, l.rows - 1) * l.rowGap;
  return l.fabTop - l.listGap - listH + i * (l.rowH + l.rowGap);
}

/**
 * The target under (x, y), in the same coordinates as `fabLeft` and `fabTop`.
 * The button wins over everything near it, so letting go where the hold began never runs an action.
 */
export function holdTarget(x: number, y: number, l: HoldLayout): number {
  'worklet';
  const cx = l.fabLeft + l.fab / 2;
  const cy = l.fabTop + l.fab / 2;
  if (Math.hypot(x - cx, y - cy) < l.fab * 0.75) return HOLD_FAB;
  const pillRight = l.fabLeft - l.pillGap;
  if (y >= l.fabTop - 8 && y < l.fabTop + l.fab + 8 && x < pillRight + l.pillGap / 2 && x >= pillRight - l.pillW - 24) return HOLD_PILL;
  if (x < l.side - 12 || x > l.fabLeft + l.fab + 16) return HOLD_NONE;
  for (let i = 0; i < l.rows; i++) {
    const top = holdRowTop(l, i);
    if (y >= top - l.rowGap / 2 && y < top + l.rowH + l.rowGap / 2) return i;
  }
  return HOLD_NONE;
}

/** Spoken words as a task title: single spaces, a capital first letter, no closing full stop. */
export function dictatedTitle(said: string): string {
  const t = said.replace(/\s+/g, ' ').trim().replace(/[.。]+$/, '');
  return t ? t.charAt(0).toLocaleUpperCase() + t.slice(1) : '';
}

/* Hold to talk (docs/PLAN_FAB.md). One shared value holds the phase; the gesture and JS both move it through `nextPhase`. */

export const PHASE = { idle: 0, arm: 1, live: 2, lock: 3, think: 4, reply: 5 } as const;
export type Phase = (typeof PHASE)[keyof typeof PHASE];
export type FabEvent = 'down' | 'move' | 'hold' | 'up' | 'lock' | 'send' | 'ready' | 'close' | 'abort';

/** An event that means nothing in a phase leaves it unchanged, so a late or repeated callback cannot move it. */
export function nextPhase(phase: Phase, event: FabEvent, armed = false): Phase {
  'worklet';
  if (event === 'abort') return PHASE.idle;
  switch (phase) {
    case PHASE.idle:
      return event === 'down' ? PHASE.arm : phase;
    case PHASE.arm:
      if (event === 'hold') return PHASE.live;
      return event === 'up' || event === 'move' ? PHASE.idle : phase;
    case PHASE.live:
      if (event === 'up') return armed ? PHASE.idle : PHASE.think;
      return event === 'lock' && !armed ? PHASE.lock : phase;
    case PHASE.lock:
      // The finger lifting does nothing here: Send and × are buttons.
      return event === 'send' ? PHASE.think : phase;
    case PHASE.think:
    case PHASE.reply:
      // A new hold replaces the card; nothing was saved.
      if (event === 'hold') return PHASE.live;
      if (event === 'close') return PHASE.idle;
      return event === 'ready' && phase === PHASE.think ? PHASE.reply : phase;
  }
}

export const WALKIE = {
  holdMs: 260,
  mountMs: 100,
  dragMax: 130,
  cancelAt: 100,
  cancelOff: 88,
  lockAt: 70,
  collapseMs: 40,
  rowsMs: 260,
  staggerMs: 80,
  minSkeletonMs: 200,
  dockW: 332,
  dockH: 64,
  transcriptBottom: 212,
  cardBottom: 104,
  liveFont: 25,
  cardFont: 15,
} as const;

/** Where the orb goes for a finger moved by (dx, dy), and what that means. Armed and disarmed at different distances. */
export function dragAt(dx: number, dy: number, wasArmed: boolean): { x: number; y: number; armed: boolean; lock: boolean } {
  'worklet';
  const armed = wasArmed ? dx < -WALKIE.cancelOff : dx <= -WALKIE.cancelAt;
  return {
    x: Math.min(0, Math.max(dx, -WALKIE.dragMax)),
    y: Math.min(0, Math.max(dy, -WALKIE.lockAt)),
    armed,
    lock: !armed && dy <= -WALKIE.lockAt && -dy > -dx,
  };
}

/**
 * How long to wait before showing a result that arrived `elapsedMs` after release: until the rows open, or, once the
 * skeleton is up, until it has been seen for a moment, so it never just flashes.
 */
export function resolveWaitMs(elapsedMs: number): number {
  'worklet';
  if (elapsedMs <= WALKIE.rowsMs) return WALKIE.rowsMs - elapsedMs;
  return Math.max(0, WALKIE.rowsMs + WALKIE.minSkeletonMs - elapsedMs);
}

/** The first `n` words with single spaces, for typing a transcript word by word. */
export function firstWords(text: string, n: number): string {
  'worklet';
  return text.split(/\s+/).filter(Boolean).slice(0, Math.max(0, n)).join(' ');
}

export function wordCount(text: string): number {
  'worklet';
  return text.split(/\s+/).filter(Boolean).length;
}
