/** Robust statistics for health signals. Pure. */

/** Converts a median absolute deviation to the scale of a standard deviation. research: stats.mad */
export const MAD_TO_SD = 1.4826;
/** A reading further than this modified z-score from the person's own history is an outlier. research: stats.mad */
export const OUTLIER_Z = 3.5;

export function median(xs: number[]): number | undefined {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
}

/** Median absolute deviation, raw (not scaled to an SD). */
export function mad(xs: number[]): number | undefined {
  const c = median(xs);
  return c == null ? undefined : median(xs.map(x => Math.abs(x - c)));
}

/**
 * Iglewicz and Hoaglin's modified z-score. `floor` is the smallest deviation to divide by, so a very tight history does
 * not make ordinary movement look extreme. Undefined with no history, or with no spread to judge by and no floor.
 */
export function modifiedZ(x: number, xs: number[], floor = 0): number | undefined {
  const c = median(xs);
  const d = Math.max(mad(xs) ?? 0, floor);
  return c == null || !d ? undefined : (0.6745 * (x - c)) / d;
}
