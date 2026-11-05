/**
 * A detent: something that holds still against a pull until it is pulled hard enough, then gives way.
 * Pure worklets, shared by gestures and tests.
 */

/** Friction ticks felt on the way to the break. */
export const DETENT_STEPS = 6;

/**
 * How far a held thing moves when the finger has pulled `d`. It follows at first, then ever more slowly, and never
 * reaches `max`.
 */
export function give(d: number, max: number): number {
  'worklet';
  if (d <= 0 || max <= 0) return 0;
  return max * (1 - 1 / ((d * 0.55) / max + 1));
}

/** How close a pull of `d` is to breaking at `breakPt`, from 0 to 1. */
export function tensionOf(d: number, breakPt: number): number {
  'worklet';
  return Math.max(0, Math.min(1, d / breakPt));
}

/** Which friction tick a tension sits past (0 is none, `DETENT_STEPS` is broken free). */
export function frictionStep(tension: number): number {
  'worklet';
  return Math.max(0, Math.min(DETENT_STEPS, Math.floor(tension * DETENT_STEPS)));
}
