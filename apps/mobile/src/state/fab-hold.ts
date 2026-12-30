/**
 * The pure rules of the quick-actions button's hold to talk (docs/PLAN_FAB.md), shared by the gesture worklets,
 * the card and the tests.
 */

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
