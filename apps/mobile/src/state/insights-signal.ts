/**
 * The HRV and Resting heart rate pages of Insights: the last 14 days against the person's own usual range, and one
 * sentence that says where today sits and what it did to today's capacity. Pure; time and zone come in as arguments.
 * The range, the usual value, the run of days and the sentence all read the same series the chart draws. Both signals
 * are only ever compared with the person's own history (AGENTS.md rule 6).
 */
import { MIN_BASELINE_DAYS, dailySeries, signalState, type CapacityBreakdown } from '@parabolic/scheduler';
import type { HealthSample, Instant } from '@parabolic/shared';
import { usualRange, type ReasonPart } from './insights';
import { points } from './insights-sleep';

/** Earlier readings needed before the usual range is shown. */
export const MIN_NIGHTS = MIN_BASELINE_DAYS;
export type SignalMetric = 'hrv_rmssd' | 'resting_hr';
/** Days drawn on the chart. */
export const SIGNAL_DAYS = 14;

export interface SignalPage {
  /** `none` when there is no reading at all, `learning` under `MIN_BASELINE_DAYS` earlier readings. */
  state: 'ok' | 'learning' | 'none';
  /** The last 14 days, oldest first; `undefined` where there is no reading. The last entry is today. */
  series: (number | undefined)[];
  /** The span the readings usually fall in; null while learning. */
  range: { lo: number; hi: number } | null;
  /** The middle of the earlier readings; null while learning. */
  usual: number | null;
  /** Each reading minus `usual`; 0 for a day at exactly your usual, `undefined` for a day with no reading. */
  diffs: (number | undefined)[];
  verdict: ReasonPart[];
  /** Points today's reading adds to capacity (negative when it cost points); 0 while learning or with no reading. */
  points: number;
  /** Earlier readings in the 14 days, for "3 of 5 nights". */
  nightsSoFar: number;
  /** Days of the 14 above the usual range. */
  daysOver: number;
  /** Days in a row above the usual range, ending today. */
  run: number;
}

export const UNIT: Record<SignalMetric, string> = { hrv_rmssd: 'ms', resting_hr: 'bpm' };

/** "the second day in a row", "the third day in a row", then "7 days in a row". */
export function dayWord(run: number): string {
  if (run === 2) return 'the second day in a row';
  if (run === 3) return 'the third day in a row';
  return `${run} days in a row`;
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

function tail(pts: number): ReasonPart[] {
  return pts < 0 ? [{ text: ' That took ' }, { text: points(pts), strong: true }, { text: ' off today.' }]
    : pts > 0 ? [{ text: ' That added ' }, { text: points(pts), strong: true }, { text: ' to today.' }]
      : [{ text: ' That did not change today.' }];
}

export function signalPage(a: { metric: SignalMetric; samples: HealthSample[]; now: Instant; tz: string; breakdown: CapacityBreakdown }): SignalPage {
  const { metric, samples, now, tz, breakdown } = a;
  const unit = UNIT[metric];
  const series = dailySeries(samples, metric, tz, now, SIGNAL_DAYS);
  const range = usualRange(series, MIN_BASELINE_DAYS);
  const prior = series.slice(0, -1).filter((v): v is number => v != null);
  const usual = range ? median(prior) : null;
  const latest = series[SIGNAL_DAYS - 1];
  const diffs = series.map(v => (v == null || usual == null ? undefined : v - usual));
  const nightsSoFar = prior.length;
  const hasAny = series.some(v => v != null);
  const state: SignalPage['state'] = !hasAny ? 'none' : range ? 'ok' : 'learning';
  let run = 0;
  let daysOver = 0;
  if (range) {
    for (let i = SIGNAL_DAYS - 1; i >= 0 && series[i] != null && series[i]! > range.hi; i--) run++;
    daysOver = series.filter(v => v != null && v > range.hi).length;
  }
  const part = breakdown.parts.find(p => p.key === (metric === 'hrv_rmssd' ? 'hrv' : 'resting_hr'));
  const pts = state === 'ok' && latest != null && part && !part.missing ? part.shown : 0;

  let verdict: ReasonPart[];
  if (state === 'none') {
    verdict = [{ text: 'Not poor, just unknown', strong: true }, { text: '. There is no reading yet, so it counts as neutral and did not lower today.' }];
  } else if (state === 'learning') {
    verdict = [{ text: `Learning your usual range: ${nightsSoFar} of ${MIN_BASELINE_DAYS} nights. Until then it counts for 0 points, and a missing reading never lowers today.` }];
  } else if (latest == null) {
    const set = signalState(samples, metric, now, tz).quality === 'rejected';
    verdict = [{ text: 'Not poor, just unknown', strong: true }, { text: set ? '. Today’s reading looked unbelievable, so it was set aside and counts as neutral.' : '. There is no reading today, so it counts as neutral and did not lower today.' }];
  } else {
    const span = `${Math.round(range!.lo)} to ${Math.round(range!.hi)} ${unit}`;
    const where = latest > range!.hi ? 'Above' : latest < range!.lo ? 'Below' : 'Inside';
    verdict = [
      { text: `${where} your usual range of ` }, { text: span, strong: true },
      ...(where === 'Above' && run >= 2 ? [{ text: `, ${dayWord(run)}` }] : []),
      { text: '.' }, ...tail(pts),
    ];
  }
  return { state, series, range, usual, diffs, verdict, points: pts, nightsSoFar, daysOver, run };
}
