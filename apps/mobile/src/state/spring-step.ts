/** One spring step (mass 1), shared by the waveform and `withMomentum`. No react-native imports: tests run it in Node. */

/**
 * Advances position `x` and velocity `v` (per second) towards `to` by `dtMs`. Semi-implicit steps of at most 4 ms
 * stay stable for every FAB spring; a long frame gap counts as 64 ms, so a stall cannot throw the value away.
 */
export function stepSpring(x: number, v: number, to: number, k: number, c: number, dtMs: number): [number, number] {
  'worklet';
  const ms = dtMs > 0 ? Math.min(dtMs, 64) : 0;
  const n = Math.ceil(ms / 4);
  const h = n > 0 ? ms / n / 1000 : 0;
  for (let i = 0; i < n; i++) {
    v += (-k * (x - to) - c * v) * h;
    x += v * h;
  }
  return [x, v];
}
