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

/**
 * The line beside a chart's title. A held mark's readout wins. Otherwise `lead` (what the chart is about, such as
 * "Last 14 nights") always stays, and "hold to read" is added only until a chart has been held once and only on the chart.
 * With a readout prop given (even empty) the slot always exists, so holding never changes the height; without one it is
 * the hint alone, or null when there is none to show.
 */
export function hintSlot(a: { hint?: string; lead?: string; readout?: string; seen: boolean; mode: ChartMode | null }): string | null {
  const hinted = a.hint && !a.seen && a.mode === 'chart' ? a.hint : '';
  if (a.readout === undefined) return hinted || null;
  return a.readout || (a.lead ? (hinted ? `${a.lead} · ${hinted}` : a.lead) : hinted);
}

/**
 * Calls `apply` at most once per scheduled tick, with the newest value, so a fast slide never queues up work behind the
 * finger. `schedule` is `requestAnimationFrame` in the app.
 */
export function latestOnly<T>(apply: (v: T) => void, schedule: (run: () => void) => unknown): (v: T) => void {
  let queued = false;
  let latest: T;
  return v => {
    latest = v;
    if (queued) return;
    queued = true;
    schedule(() => { queued = false; apply(latest); });
  };
}
