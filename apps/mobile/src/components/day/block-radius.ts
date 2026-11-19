/** k in r = clamp(2px, min(h, w) * k, 12px). Short or zoomed-out blocks stay tighter; tall ones cap at 12. */
export const BLOCK_RADIUS_K = 0.18;
export const BLOCK_RADIUS_MIN = 2;
export const BLOCK_RADIUS_MAX = 12;

/** Corner radius for a calendar block, from its rendered size. Safe to call from a Reanimated worklet. */
export function blockRadius(width: number, height: number): number {
  'worklet';
  const m = Math.min(Math.max(0, width), Math.max(0, height));
  return Math.max(BLOCK_RADIUS_MIN, Math.min(m * BLOCK_RADIUS_K, BLOCK_RADIUS_MAX));
}
