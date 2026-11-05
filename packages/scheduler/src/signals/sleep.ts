/** Sleep timing from the primary source's sessions. All day boundaries go through zone helpers (rule 2). */
import { dayDiff, minuteOfDay, type HealthSample, type Instant } from '@parabolic/shared';
import { gatedDaily, primarySource } from './quality';

/** Regularity compares sleep state at this step. research: sleep.sri */
export const REGULARITY_STEP_MIN = 5;
/** Nights regularity needs. research: sleep.sri */
export const REGULARITY_MIN_NIGHTS = 5;

const DAY_MIN = 24 * 60;

export interface SleepNight { day: number; asleepMin: number; onset: Instant; wake: Instant; midpoint: Instant }

export function sleepNights(samples: HealthSample[], now: Instant, timeZone: string, days = 60): SleepNight[] {
  const primary = primarySource(samples, 'sleep_duration', now, timeZone);
  const gated = gatedDaily(samples, 'sleep_duration', now, timeZone);
  const byDay = new Map<number, HealthSample>();
  for (const s of samples) {
    if (s.metric !== 'sleep_duration' || s.source !== primary || s.end > now || !Number.isFinite(s.value)) continue;
    const day = dayDiff(now, s.end, timeZone);
    const prev = byDay.get(day);
    if (gated.get(day)?.quality === 'ok' && gated.get(day)?.value === s.value && (!prev || s.end > prev.end)) byDay.set(day, s);
  }
  return [...byDay]
    .filter(([day]) => day >= -days)
    .sort(([a], [b]) => a - b)
    .map(([day, s]) => ({ day, asleepMin: s.value, onset: s.start, wake: s.end, midpoint: (s.start + s.end) / 2 }));
}

/**
 * An estimate of the Sleep Regularity Index on a 0–100 scale: the share of steps where the person is in the same state
 * (asleep or awake) as at the same clock time the day before, over the 24 hours ending at each wake-up. True SRI uses
 * minute-level epochs; this uses session intervals (see `sleep.sri`). Undefined under 5 nights or with no consecutive pair.
 * Works in wall-clock minutes, so the same bedtime across a clock change compares as the same, and each night needs only
 * one time-zone conversion for each end rather than one per step.
 */
export function regularity(nights: SleepNight[], timeZone: string): number | undefined {
  if (nights.length < REGULARITY_MIN_NIGHTS) return undefined;
  const ref = nights[0]?.wake ?? 0;
  const wall = (t: Instant) => dayDiff(ref, t, timeZone) * DAY_MIN + minuteOfDay(t, timeZone);
  const spans = nights.map(n => ({ day: n.day, from: wall(n.onset), to: wall(n.wake) }));
  const steps = DAY_MIN / REGULARITY_STEP_MIN;
  let matches = 0;
  let total = 0;
  for (let i = 1; i < spans.length; i++) {
    const cur = spans[i], prev = spans[i - 1];
    if (!cur || !prev || cur.day !== prev.day + 1) continue;
    const near = spans.filter(s => s.to > cur.to - 3 * DAY_MIN && s.from <= cur.to);
    const asleep = (w: number) => near.some(s => s.from <= w && w < s.to);
    for (let k = 1; k <= steps; k++) {
      const w = cur.to - k * REGULARITY_STEP_MIN;
      if (asleep(w) === asleep(w - DAY_MIN)) matches++;
      total++;
    }
  }
  return total ? Math.round((1000 * matches) / total) / 10 : undefined;
}
