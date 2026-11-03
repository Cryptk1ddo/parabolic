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
