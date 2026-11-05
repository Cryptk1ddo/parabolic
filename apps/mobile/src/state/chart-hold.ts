export type ChartMode = 'chart' | 'list';

/**
 * Which pane a Chart and List control starts on. `null` means the screen reader check has not resolved yet, so
 * neither pane is drawn. A screen reader starts on the list; anything else (including a failed check, passed as false) on the chart.
 */
export function initialChartMode(screenReaderOn: boolean | null): ChartMode | null {
  if (screenReaderOn === null) return null;
  return screenReaderOn ? 'list' : 'chart';
}

/**
 * The index of the item whose position is closest to `x`, for holding a finger on a chart.
 * `xs` runs in ascending order along the chart's axis. A position before the first item gives 0 and one after the
 * last gives the last index. Halfway between two items picks the earlier one. An empty list gives -1 (nothing to hold).
 * A worklet, so the gesture can call it on the UI thread.
 */
export function nearestIndex(x: number, xs: number[]): number {
  'worklet';
  let best = -1;
  let bestDistance = Infinity;
  for (let i = 0; i < xs.length; i++) {
    const d = Math.abs((xs[i] ?? 0) - x);
    if (d < bestDistance) { bestDistance = d; best = i; }
  }
  return best;
}
