import { HOUR, addDays, formatHM, minuteOfDay, startOfDay, type Instant } from '@parabolic/shared';
import type { HourForecast } from './types';

export type Condition = 'clear' | 'cloud' | 'rain';

/** WMO weather code to the three pictures Home has. Snow, fog and storms draw as cloud or rain, never as clear. */
export function conditionOf(code: number): Condition {
  if (code <= 1) return 'clear';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) return 'rain';
  return 'cloud';
}

export interface RainWindow { start: Instant; end: Instant }

/** Hours that count as rain, merged into runs. An hour covers [at, at + 1 h). */
export function rainWindows(hours: HourForecast[], opts: { minMm?: number; minProbability?: number } = {}): RainWindow[] {
  const minMm = opts.minMm ?? 0.3;
  const minProb = opts.minProbability ?? 50;
  const wet = hours.filter(h => h.precipMm >= minMm && (h.probability == null || h.probability >= minProb)).sort((a, b) => a.at - b.at);
  const out: RainWindow[] = [];
  for (const h of wet) {
    const last = out[out.length - 1];
    if (last && h.at <= last.end) last.end = h.at + HOUR;
    else out.push({ start: h.at, end: h.at + HOUR });
  }
  return out;
}

const rainWindowsCache = new WeakMap<HourForecast[], RainWindow[]>();

export function cachedRainWindows(hours: HourForecast[]): RainWindow[] {
  const cached = rainWindowsCache.get(hours);
  if (cached) return cached;
  const windows = rainWindows(hours);
  rainWindowsCache.set(hours, windows);
  return windows;
}

/** The first rain still to come (or under way) before the local day ends. */
export function rainToday(windows: RainWindow[], now: Instant, tz: string): { start: Instant; end: Instant; raining: boolean } | null {
  const dayEnd = addDays(startOfDay(now, tz), 1, tz);
  const w = windows.find(x => x.end > now && x.start < dayEnd);
  return w ? { start: Math.max(w.start, now), end: Math.min(w.end, dayEnd), raining: w.start <= now } : null;
}

/** The umbrella line for Home and the activity stack. */
export function umbrellaText(r: { start: Instant; end: Instant; raining: boolean }, tz: string): { title: string; detail: string } {
  return r.raining
    ? { title: 'Take an umbrella', detail: `it is raining until ${formatHM(r.end, tz)}` }
    : { title: 'Take an umbrella', detail: `rain is forecast from ${formatHM(r.start, tz)} to ${formatHM(r.end, tz)}` };
}

/** The rain windows that fall on one local day, clipped to it and (for today) to what is still to come. */
export function rainOnDay(windows: RainWindow[], d0: Instant, d1: Instant, from: Instant = d0): RainWindow[] {
  const lo = Math.max(d0, from);
  return windows.filter(w => w.end > lo && w.start < d1).map(w => ({ start: Math.max(w.start, lo), end: Math.min(w.end, d1) }));
}

/** The earliest start and latest end of any rain remaining in the given day. */
export function rainSpanOnDay(windows: RainWindow[], d0: Instant, d1: Instant, from: Instant = d0): RainWindow | null {
  const clipped = rainOnDay(windows, d0, d1, from);
  if (clipped.length === 0) return null;
  return {
    start: Math.min(...clipped.map(w => w.start)),
    end: Math.max(...clipped.map(w => w.end)),
  };
}

/** Whether any rain window falls on [d0, d1). */
export function hasRainOnDay(windows: RainWindow[], d0: Instant, d1: Instant): boolean {
  return windows.some(w => w.end > d0 && w.start < d1);
}

/**
 * Wall-clock start and duration (minutes from midnight) of a rain window on a 24-hour multi-day column.
 * Uses the same wall-minute arithmetic as the column's blocks (`wallMinute` in state/timeline), so a band and a
 * block over the same instants line up on DST days too. A window that ends inside a fall-back fold at or before
 * its own wall start gets 0, like a block would; the caller skips it.
 */
export function columnRainSpan(w: RainWindow, d0: Instant, d1: Instant, tz: string): { startMin: number; durMin: number } {
  const toMin = (t: Instant) => (t <= d0 ? 0 : t >= d1 ? 24 * 60 : minuteOfDay(t, tz));
  const startMin = toMin(w.start);
  const endMin = toMin(w.end);
  const durMin = Math.max(0, endMin - startMin);
  return { startMin, durMin };
}

/**
 * Earliest instant needed to clip `windows` identically to `rainOnDay(windows, d0, d1, isToday ? now : d0)`,
 * while staying constant across clock ticks outside active rain so Timeline rain bands do not re-render.
 */
export function rainClipStart(windows: RainWindow[], d0: Instant, now: Instant, isToday: boolean): Instant {
  if (!isToday) return d0;
  if (windows.some(w => now > w.start && now < w.end)) return now;
  let finishedEnd = d0;
  for (const w of windows) if (w.end <= now && w.end > finishedEnd) finishedEnd = w.end;
  return finishedEnd;
}
