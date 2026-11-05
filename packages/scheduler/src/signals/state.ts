/**
 * Where one metric stands today against the person's own range, from readings that passed the quality gates.
 * HRV is compared on ln(RMSSD) throughout; `today`, `rolling7` and `baseline.centre` are given back in ms for display,
 * while `baseline.spread` and `z` stay on the ln scale. No scoring formula reads this yet (spec work item 6).
 */
import type { HealthMetric, HealthSample, Instant } from '@parabolic/shared';
import { MIN_BASELINE_DAYS } from './daily';
import { BASELINE_DAYS, SPREAD_MIN_DAYS, gatedDaily, primarySource } from './quality';
import { MAD_TO_SD, mad, median } from './stats';

/** Days in the short-term mean, today included. research: hrv.rolling7 */
export const ROLLING_DAYS = 7;
/** Values the short-term mean needs. research: hrv.rolling7 */
export const ROLLING_MIN_VALUES = 3;
/** Smallest worthwhile change, as a share of the person's own spread. research: hrv.swc */
export const SWC_FACTOR = 0.5;

export interface SignalState {
  metric: HealthMetric;
  today?: number;
  rolling7?: number;
  baseline: { centre?: number; spread?: number; days: number };
  z?: number;
  band: 'below' | 'normal' | 'above';
  quality: 'ok' | 'rejected' | 'missing';
  source?: string;
}

const ROLLING_METRICS: readonly HealthMetric[] = ['hrv_rmssd', 'resting_hr'];

export function signalState(samples: HealthSample[], metric: HealthMetric, now: Instant, timeZone: string): SignalState {
  const days = gatedDaily(samples, metric, now, timeZone);
  const log = metric === 'hrv_rmssd';
  const toScale = log ? Math.log : (x: number) => x;
  const fromScale = log ? Math.exp : (x: number) => x;
  const ok = [...days].filter(([, d]) => d.quality === 'ok');

  const today0 = days.get(0);
  const today = today0?.quality === 'ok' ? today0.value : undefined;
  const recent = ok.filter(([d]) => d > -ROLLING_DAYS).map(([, d]) => toScale(d.value));
  const rollingScaled = ROLLING_METRICS.includes(metric) && recent.length >= ROLLING_MIN_VALUES
    ? recent.reduce((a, b) => a + b, 0) / recent.length
    : undefined;

  const history = ok.filter(([d, g]) => g.inBaseline && d < 0 && d >= -BASELINE_DAYS).map(([, d]) => toScale(d.value));
  const centreScaled = history.length >= MIN_BASELINE_DAYS ? median(history) : undefined;
  const deviation = history.length >= SPREAD_MIN_DAYS ? mad(history) : undefined;
  const spread = deviation ? MAD_TO_SD * deviation : undefined;

  const x = rollingScaled ?? (today != null ? toScale(today) : undefined);
  const z = x != null && centreScaled != null && spread != null ? (x - centreScaled) / spread : undefined;

  return {
    metric,
    today,
    rolling7: rollingScaled != null ? fromScale(rollingScaled) : undefined,
    baseline: { centre: centreScaled != null ? fromScale(centreScaled) : undefined, spread, days: history.length },
    z,
    band: z == null || Math.abs(z) < SWC_FACTOR ? 'normal' : z < 0 ? 'below' : 'above',
    quality: today != null ? 'ok' : today0 ? 'rejected' : 'missing',
    source: primarySource(samples, metric, now, timeZone),
  };
}
