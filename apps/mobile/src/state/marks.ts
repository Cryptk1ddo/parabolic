/**
 * Timing marks for the device baseline (PAR-143).
 * A mark is a name and how long something took. It holds durations and counts only: never a task, a reading,
 * a sample count or anything else that came from the person's data (rule 7). Marks live in memory, are never
 * saved or sent, and are gone when the app closes.
 *
 * Start-up marks are always taken, because the switch cannot be turned on before the app has started. After
 * start-up, nothing is recorded unless the developer switch is on.
 */

export type MarkName =
  | 'start.native' | 'start.storage' | 'start.first_screen'
  | 'db.open' | 'db.transaction'
  | 'health.read'
  | 'engine.model' | 'engine.plan' | 'engine.plan_unbudgeted' | 'engine.rank' | 'engine.recommend' | 'engine.adjustments' | 'engine.curve' | 'engine.deadlines';

export interface MarkSummary { name: string; count: number; last: number; median: number; p95: number; max: number }

/** Durations kept per mark; older ones are dropped, the count keeps growing. */
const KEEP = 200;

interface Entry { count: number; last: number; times: number[] }
const entries = new Map<string, Entry>();
let on = false;
let starting = true;

/** Milliseconds from a monotonic clock. Only this file and its callers in the app read it; the engine never does. */
export const clockMs = (): number => performance.now();

export const marksOn = (): boolean => on;
export function setMarksOn(value: boolean): void { on = value; }
/** Called once the first screen is up: from here on the switch decides. */
export function endStartup(): void { starting = false; }
export function clearMarks(): void { entries.clear(); }

const recording = () => on || starting;

export function record(name: MarkName, ms: number): void {
  if (!recording() || !Number.isFinite(ms) || ms < 0) return;
  let e = entries.get(name);
  if (!e) { e = { count: 0, last: 0, times: [] }; entries.set(name, e); }
  e.count += 1;
  e.last = ms;
  e.times.push(ms);
  if (e.times.length > KEEP) e.times.shift();
}

/** Runs `fn` and records how long it took. With marks off this is one check and the call. */
export function timed<T>(name: MarkName, fn: () => T): T {
  if (!recording()) return fn();
  const t0 = clockMs();
  try { return fn(); } finally { record(name, clockMs() - t0); }
}

export async function timedAsync<T>(name: MarkName, fn: () => Promise<T>): Promise<T> {
  if (!recording()) return fn();
  const t0 = clockMs();
  try { return await fn(); } finally { record(name, clockMs() - t0); }
}

/** Sorted-sample quantile, nearest rank: the same rule as `npm run bench`. */
export function quantile(sorted: number[], q: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))] ?? NaN;
}

export function summarise(name: string, times: number[], count = times.length): MarkSummary {
  const sorted = [...times].sort((a, b) => a - b);
  return { name, count, last: times[times.length - 1] ?? NaN, median: quantile(sorted, 0.5), p95: quantile(sorted, 0.95), max: sorted[sorted.length - 1] ?? NaN };
}

/** Every mark taken so far, by name. */
export function markSummaries(): MarkSummary[] {
  return [...entries.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([name, e]) => summarise(name, e.times, e.count));
}

const ms = (v: number) => (Number.isNaN(v) ? '-' : v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));

/** A plain-text table to copy into the PAR-143 record. Names and milliseconds only. */
export function formatMarks(title: string, rows: MarkSummary[]): string {
  const head = `${'mark'.padEnd(34)}${'count'.padStart(6)}${'median'.padStart(9)}${'p95'.padStart(9)}${'max'.padStart(9)}`;
  return [title, head, ...rows.map(r => `${r.name.padEnd(34)}${String(r.count).padStart(6)}${ms(r.median).padStart(9)}${ms(r.p95).padStart(9)}${ms(r.max).padStart(9)}`)].join('\n');
}

export const formatMs = ms;
