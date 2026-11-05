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

/** Iglewicz and Hoaglin's modified z-score. Undefined with no history, or when the history has no spread to judge by. */
export function modifiedZ(x: number, xs: number[]): number | undefined {
  const c = median(xs);
  const d = mad(xs);
  return c == null || !d ? undefined : (0.6745 * (x - c)) / d;
}
