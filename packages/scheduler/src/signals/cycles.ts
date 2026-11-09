/**
 * Sleep cycles from a night's phases. An approximation from a consumer band's stages (see `heur.sleep_cycles`), and
 * never part of capacity. Works in absolute time, so a night that crosses a clock change counts the same.
 */
import { MINUTE, type Instant, type SleepSegment } from '@parabolic/shared';

/** A REM block shorter than this does not end a cycle. research: heur.sleep_cycles */
export const MIN_REM_FOR_CYCLE_MIN = 5;

/**
 * The night's cycles, end to end from its first segment to its last. A cycle ends at the end of a REM block; sleep
 * after the last block belongs to the last cycle. A night with no REM is one cycle; a night with no sleep has none.
 */
export function sleepCycles(segments: SleepSegment[]): { start: Instant; end: Instant }[] {
  const night = sleepNight(segments);
  const first = night[0];
  if (!first || night.every(s => s.stage === 'awake')) return [];
  const last = night.reduce((end, s) => Math.max(end, s.end), first.end);
  const ends = remEnds(night);
  if (ends.length === 0) return [{ start: first.start, end: last }];
  return ends.map((end, i) => ({ start: i === 0 ? first.start : ends[i - 1] as Instant, end: i === ends.length - 1 ? last : end }));
}

/**
 * The mean length of one complete cycle, in minutes: each cycle is measured from the end of the one before to the end of
 * its own closing REM block, so sleep trailing the last REM does not stretch it, and awake time inside it is left out.
 * Null when no REM block closes a cycle, or there is no sleep.
 */
export function averageCycleMin(segments: SleepSegment[]): number | null {
  const night = sleepNight(segments);
  const first = night[0];
  if (!first || night.every(s => s.stage === 'awake')) return null;
  const ends = remEnds(night);
  if (ends.length === 0) return null;
  const awake = night.filter(s => s.stage === 'awake');
  let total = 0;
  ends.forEach((end, i) => {
    const start = i === 0 ? first.start : ends[i - 1] as Instant;
    const woken = awake.reduce((sum, s) => sum + Math.max(0, Math.min(s.end, end) - Math.max(s.start, start)), 0);
    total += end - start - woken;
  });
  return total / ends.length / MINUTE;
}

function sleepNight(segments: SleepSegment[]): SleepSegment[] {
  return segments.filter(s => s.end > s.start).sort((a, b) => a.start - b.start);
}

/** The end of every REM block long enough to close a cycle. */
function remEnds(night: SleepSegment[]): Instant[] {
  const ends: Instant[] = [];
  let rem = 0;
  night.forEach((s, i) => {
    if (s.stage !== 'rem') return;
    rem += s.end - s.start;
    if (night[i + 1]?.stage === 'rem') return;
    if (rem >= MIN_REM_FOR_CYCLE_MIN * MINUTE) ends.push(s.end);
    rem = 0;
  });
  return ends;
}
