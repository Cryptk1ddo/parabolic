/**
 * The Today page of Insights: how capacity was built, in sentences and rows. Pure; time and zone come in as arguments.
 * Every number is read from `CapacityBreakdown`, the same parts the model's own value is made of.
 */
import { formatDuration, formatHM, fromWall, minuteOfDay, toWall, type Instant } from '@parabolic/shared';
import { MIN_BASELINE_DAYS, type CapacityBreakdown, type CapacityPart, type CapacityPartKey } from '@parabolic/scheduler';
import type { ReasonPart } from './insights';

export interface BestStretch { start: Instant; end: Instant; value: number }

/** Within this many points of the top counts as the same stretch; a rest of day flatter than this has no best stretch. */
const FLAT = 2;

/**
 * The highest stretch of what is left of the day: the run of points around the peak that stay within 2 points of it.
 * Null when nothing is left, or the rest of the day varies by 2 points or less.
 */
export function bestStretch(curve: { t: Instant; value: number }[], now: Instant): BestStretch | null {
  const rest = curve.filter(p => p.t >= now);
  if (!rest.length) return null;
  const top = Math.max(...rest.map(p => p.value));
  if (top - Math.min(...rest.map(p => p.value)) <= FLAT) return null;
  const i = rest.findIndex(p => p.value === top);
  let lo = i, hi = i;
  while (lo > 0 && rest[lo - 1]!.value >= top - FLAT) lo--;
  while (hi < rest.length - 1 && rest[hi + 1]!.value >= top - FLAT) hi++;
  return { start: rest[lo]!.t, end: rest[hi]!.t, value: top };
}

const MINUS = '−';
/** A signed whole number with a true minus sign: "+14", "−2", "0". */
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `${MINUS}${-n}` : '0');
/** "by 14" in a sentence: no plus sign. */
const moved = (n: number) => (n < 0 ? `${MINUS}${-n}` : String(n));

const NAME: Record<CapacityPartKey | 'body', string> = {
  body: 'Your body', sleep: 'Sleep', hrv: 'HRV', resting_hr: 'Resting heart rate', sleep_consistency: 'Sleep consistency',
  movement: 'Movement', check_in: 'Your check-in', time_of_day: 'Time of day', meetings: 'Meetings', limit: 'Limit',
};

/** What the verdict sentence calls a step. */
const LEAD: Record<string, string> = { body: 'Your body', check_in: 'Your check-in', time_of_day: 'The time of day', meetings: 'Your meetings', limit: 'The limit' };

/** One sentence on what moved today the most, then the best stretch left. With nothing read, unknown is said as unknown. */
export function todayVerdict(b: CapacityBreakdown, stretch: BestStretch | null, tz: string, signalsOff = false): ReasonPart[] {
  if (signalsOff) {
    const out: ReasonPart[] = [{ text: 'Health signals are off in Settings, so this comes from your check-in, the time of day and your meetings.' }];
    if (stretch) out.push({ text: ' Your best stretch left is ' }, { text: `${formatHM(stretch.start, tz)} to ${formatHM(stretch.end, tz)}`, strong: true }, { text: '.' });
    return out;
  }
  if (b.usedSignals === 0 && !b.hasCheckIn) {
    return [
      { text: 'Not poor, just unknown', strong: true },
      { text: `. No readings have arrived, so today starts from a neutral ${b.start}. Check in to sharpen it.` },
    ];
  }
  const movers: { key: string; shown: number }[] = [{ key: 'body', shown: b.bodyShown }, ...b.parts.filter(p => LEAD[p.key]).map(p => ({ key: p.key, shown: p.shown }))];
  const top = movers.reduce((best, m) => (Math.abs(m.shown) > Math.abs(best.shown) ? m : best), { key: '', shown: 0 });
  const out: ReasonPart[] = top.shown === 0
    ? [{ text: `Everything balances out near your start of ${b.start}.` }]
    : [{ text: LEAD[top.key] ?? '', strong: true }, { text: ` ${top.shown > 0 ? 'raised' : 'lowered'} today by ${moved(Math.abs(top.shown))}, more than anything else.` }];
  if (stretch) {
    out.push({ text: ' Your best stretch left is ' }, { text: `${formatHM(stretch.start, tz)} to ${formatHM(stretch.end, tz)}`, strong: true }, { text: '.' });
  }
  return out;
}

function over(diff: number, unit: string, usual: string): string {
  const d = Math.round(diff);
  return d === 0 ? `the same as your usual ${usual}` : `${Math.abs(d)} ${unit} ${d > 0 ? 'over' : 'under'} your usual ${usual}`;
}

/** One sentence saying what a step is against, from `facts` only. Signals are compared only with the person's own usual. */
export function partExplanation(p: CapacityPart): string {
  const f = p.facts;
  const by = `so it moved today by ${moved(p.shown)}.`;
  if (p.missing && f.learning && f.value != null) {
    const [name, unit] = p.key === 'hrv' ? ['Your HRV', 'ms'] : ['Your resting heart rate', 'bpm'];
    return `${name} was ${Math.round(f.value)} ${unit}. It is still learning what's usual for you, ${f.daysSoFar ?? 0} of ${MIN_BASELINE_DAYS} days so far, so it counts as neutral and does not change your capacity.`;
  }
  if (p.missing) {
    return p.key === 'check_in'
      ? 'You have not checked in yet. That counts as neutral, so it never lowers your capacity.'
      : 'There is no reading yet. A missing reading counts as neutral, so it never lowers your capacity.';
  }
  switch (p.key) {
    case 'sleep': {
      if (f.value == null) return `Sleep ${by}`;
      if (f.baseline == null) return `You slept ${formatDuration(f.value)}, ${by}`;
      if (f.baselineIsDefault) return `You slept ${formatDuration(f.value)}. Sleep counts against 7 hours until it learns yours, ${by}`;
      const d = Math.round(f.value - f.baseline);
      const rel = d === 0 ? `the same as your usual ${formatDuration(f.baseline)}` : `${formatDuration(Math.abs(d))} ${d < 0 ? 'short of' : 'over'} your usual ${formatDuration(f.baseline)}`;
      return `You slept ${formatDuration(f.value)}, ${rel}, ${by}`;
    }
    case 'hrv':
      return f.value == null || f.baseline == null ? `Your HRV ${by}` : `Your HRV was ${Math.round(f.value)} ms, ${over(f.value - f.baseline, 'ms', `${Math.round(f.baseline)} ms`)}, ${by}`;
    case 'resting_hr':
      return f.value == null || f.baseline == null ? `Your resting heart rate ${by}` : `Your resting heart rate was ${Math.round(f.value)} bpm, ${over(f.value - f.baseline, 'bpm', `${Math.round(f.baseline)} bpm`)}, ${by}`;
    case 'sleep_consistency': {
      if (f.value == null) return `Sleep consistency ${by}`;
      const score = `Your sleep times scored ${Math.round(f.value)} out of 100 for consistency`;
      if (f.baseline == null) return `${score}, ${by}`;
      const d = Math.round(f.value - f.baseline);
      const rel = d === 0 ? `the same as the typical ${Math.round(f.baseline)}` : `${Math.abs(d)} points ${d > 0 ? 'over' : 'under'} the typical ${Math.round(f.baseline)}`;
      return `${score}, ${rel}, ${by}`;
    }
    case 'movement':
      return f.value == null ? `Movement ${by}` : `You have taken ${Math.round(f.value)} steps today, ${by}`;
    case 'check_in': {
      const said = [f.energy != null ? `energy ${f.energy}` : null, f.fatigue != null ? `tiredness ${f.fatigue}` : null].filter(Boolean).join(' and ');
      const head = `You said ${said}${f.score != null ? `, which scores ${f.score}` : ''}.`;
      const w = f.weight;
      if (w != null && w >= 1) return `${head} It is the only reading today, so it sets where you start.`;
      if (w == null) return `${head} It ${by.replace('so it ', '')}`;
      return `${head} It counts for ${w === 0.5 ? 'half' : `${Math.round(w * 100)}%`}, ${by}`;
    }
    case 'time_of_day':
      return f.value == null ? `The hour ${by}` : `At this hour your usual daily rhythm runs at ${Math.round(f.value * 100)}% of your baseline, ${by}`;
    case 'meetings':
      return f.minutesLeft ? `You have ${formatDuration(f.minutesLeft)} of meetings left today, ${by}` : `You have no meetings left today, ${by}`;
    case 'limit':
      return `The estimate is kept within its limits, which moved today by ${moved(p.shown)}.`;
  }
}

/** A short second line for a step: what it is against. */
function shortDetail(p: CapacityPart): string {
  const f = p.facts;
  if (p.missing && f.learning && f.value != null) return `Learning, ${f.daysSoFar ?? 0} of ${MIN_BASELINE_DAYS}`;
  if (p.missing) return p.key === 'check_in' ? 'Not done yet' : 'No reading';
  const rel = (d: number, unit: string) => (Math.round(d) === 0 ? 'In line with usual' : `${Math.abs(Math.round(d))} ${unit} ${d > 0 ? 'over' : 'under'} usual`);
  switch (p.key) {
    case 'sleep': return f.value == null || f.baseline == null ? 'Last night' : f.baselineIsDefault ? 'Against 7 hours until it learns yours' : Math.round(f.value - f.baseline) === 0 ? 'In line with usual' : `${formatDuration(Math.abs(f.value - f.baseline))} ${f.value < f.baseline ? 'short' : 'over'}`;
    case 'hrv': return f.value == null || f.baseline == null ? 'Today' : rel(f.value - f.baseline, 'ms');
    case 'resting_hr': return f.value == null || f.baseline == null ? 'Today' : rel(f.value - f.baseline, 'bpm');
    case 'sleep_consistency': return f.value == null ? 'Recent nights' : `${Math.round(f.value)} out of 100`;
    case 'movement': return f.value == null ? 'Today' : `${Math.round(f.value)} steps`;
    case 'check_in': return f.score == null ? 'Today' : f.score >= 70 ? 'You felt good' : f.score >= 40 ? 'You felt steady' : 'You felt low';
    case 'time_of_day': return f.value == null ? 'This hour' : f.value >= 1.03 ? 'A rising hour' : f.value <= 0.97 ? 'A slower hour' : 'Near your baseline';
    case 'meetings': return f.minutesLeft ? `${formatDuration(f.minutesLeft)} left` : 'None left';
    case 'limit': return 'Kept within limits';
  }
}

/** One sample of the capacity curve: `h` is the wall-clock hour in the person's zone, so labels and markers line up on days the clocks change. */
export interface CurvePt { t: Instant; h: number; value: number }

/** Wall-clock hour (with fraction) of an instant in a zone. */
export const wallHour = (t: Instant, tz: string) => minuteOfDay(t, tz) / 60;

/**
 * The curve from 06:00 to 23:00 local, sampled by wall time rather than by elapsed hours, so a 23- or 25-hour day
 * still has a point at every labelled hour. `day` is any instant on that day.
 */
export function daySamples(day: Instant, tz: string, at: (t: Instant) => number, stepMin = 15): CurvePt[] {
  const w = toWall(day, tz);
  const out: CurvePt[] = [];
  for (let m = 6 * 60; m <= 23 * 60; m += stepMin) {
    const t = fromWall(w.year, w.month, w.day, Math.floor(m / 60), m % 60, tz);
    out.push({ t, h: m / 60, value: at(t) });
  }
  return out;
}

/** What tapping `key` does when `opened` is open: close it if it is open (the body also closes while one of its signals is open). */
export function toggleOpen(opened: BridgeKey | null, key: BridgeKey): BridgeKey | null {
  if (opened === key) return null;
  if (key === 'body' && opened != null && (BODY_KEYS as string[]).includes(opened)) return null;
  return key;
}

export type BridgeKey = 'start' | 'body' | 'now' | CapacityPartKey;

export interface BridgeRow {
  key: BridgeKey;
  kind: 'start' | 'step' | 'now';
  label: string;
  detail?: string;
  /** Shown whole points; for Start and Capacity now, the level itself. */
  value: number;
  valueText: string;
  missing: boolean;
  /** Level before and after this step, so each bar starts where the last one ended. */
  from: number;
  to: number;
  open: boolean;
  /** Can be opened to read why. */
  openable: boolean;
  explanation?: string;
  /** Opens a page of its own where one exists. */
  route?: string;
  children?: BridgeRow[];
  /** Body only: the lowest and highest level its signals reach, so the scale is the same folded or open. */
  childSpan?: [number, number];
}

const BODY_KEYS: CapacityPartKey[] = ['sleep', 'hrv', 'resting_hr', 'sleep_consistency', 'movement'];
const ROUTE: Partial<Record<CapacityPartKey, string>> = { sleep: '/insight/sleep', hrv: '/insight/hrv', resting_hr: '/insight/rhr' };

function stepRow(p: CapacityPart, from: number, opened: BridgeKey | null): BridgeRow {
  const route = ROUTE[p.key];
  const open = !route && !p.missing && opened === p.key;
  return {
    key: p.key, kind: 'step', label: NAME[p.key], detail: shortDetail(p), value: p.shown, valueText: signed(p.shown), missing: p.missing,
    from, to: from + p.shown, open, openable: !route && !p.missing, ...(open ? { explanation: partExplanation(p) } : {}), ...(route ? { route } : {}),
  };
}

/**
 * The rows of the capacity bridge, in order: Start, Your body, Your check-in, Time of day, Meetings, (Limit,) Capacity now.
 * One row is open at a time. Your body opens into its signals (and stays open while one of them explains itself); sleep, HRV and resting heart rate lead to their pages.
 * Sleep consistency and movement are left out when there is no reading for them.
 */
export function bridgeRows(b: CapacityBreakdown, opened: BridgeKey | null, signalsOff = false): BridgeRow[] {
  const rows: BridgeRow[] = [];
  const byKey = (k: CapacityPartKey) => b.parts.find(p => p.key === k);
  rows.push({ key: 'start', kind: 'start', label: 'Start', detail: b.usedSignals === 0 && !b.hasCheckIn ? 'Neutral score' : 'Where today began', value: b.start, valueText: String(b.start), missing: false, from: b.start, to: b.start, open: false, openable: false });

  let level = b.start;
  const kids: BridgeRow[] = [];
  let kidLevel = level;
  let lo = level, hi = level;
  for (const k of BODY_KEYS) {
    const p = byKey(k);
    if (!p || (p.missing && (k === 'sleep_consistency' || k === 'movement'))) continue;
    const row = stepRow(p, kidLevel, opened);
    kids.push(row);
    kidLevel = row.to;
    lo = Math.min(lo, kidLevel); hi = Math.max(hi, kidLevel);
  }
  const bodyOpen = opened === 'body' || (opened != null && (BODY_KEYS as string[]).includes(opened));
  // With signals off there is no body to show: its rows would only read "No reading" for something nobody is reading.
  if (!signalsOff) rows.push({
    key: 'body', kind: 'step', label: NAME.body, detail: b.usedSignals === 1 ? '1 signal' : `${b.usedSignals} signals`, value: b.bodyShown, valueText: signed(b.bodyShown),
    missing: b.usedSignals === 0, from: level, to: level + b.bodyShown, open: bodyOpen, openable: true, childSpan: [lo, hi], ...(bodyOpen ? { children: kids } : {}),
  });
  level += b.bodyShown;

  for (const k of ['check_in', 'time_of_day', 'meetings', 'limit'] as const) {
    const p = byKey(k);
    if (!p) continue;
    const row = stepRow(p, level, opened);
    rows.push(row);
    level = row.to;
  }
  rows.push({ key: 'now', kind: 'now', label: 'Capacity now', value: b.value, valueText: String(b.value), missing: false, from: b.value, to: b.value, open: false, openable: false });
  return rows;
}

export interface BridgeScale { perPoint: number; x(level: number): number }
const SIDE = 16;
/** 8 pt per point when the bridge fits, less when it needs to: the whole bridge, open or folded, always fits in `width`. */
export function bridgeScale(rows: BridgeRow[], width: number): BridgeScale {
  const levels = rows.flatMap(r => [r.from, r.to, ...(r.childSpan ?? [])]);
  const lo = Math.min(...levels), hi = Math.max(...levels);
  const perPoint = Math.min(8, Math.max(0, width - 2 * SIDE) / Math.max(hi - lo, 1));
  return { perPoint, x: level => SIDE + (level - lo) * perPoint };
}

/** The confidence line under "How sure this is". */
export function confidenceRow(b: CapacityBreakdown, signalsOff = false): { value: string; detail: string } {
  const value = b.confidence === 'high' ? 'High' : b.confidence === 'medium' ? 'Medium' : 'Low';
  if (signalsOff) return { value, detail: b.hasCheckIn ? 'Your check-in, the time of day and your meetings' : 'The time of day and your meetings, no check-in yet' };
  const n = b.usedSignals;
  const signals = n === 1 ? '1 signal' : `${n} signals`;
  const detail = n > 0 ? (b.hasCheckIn ? `${signals} and your check-in` : `${signals}, no check-in yet`) : (b.hasCheckIn ? 'No signals, with your check-in' : 'No signals and no check-in yet');
  return { value, detail };
}

/** What a screen reader says about the curve. `nowValue` is the model's exact value now, not the nearest sampled point. */
export function curveSummary(a: { nowValue: number; stretch: BestStretch | null; tz: string }): string {
  const { nowValue, stretch, tz } = a;
  return `Estimated capacity from 06:00 to 23:00. ${nowValue} now.${stretch ? ` Best stretch left ${formatHM(stretch.start, tz)} to ${formatHM(stretch.end, tz)}, around ${stretch.value}.` : ''} Use the list for every hour.`;
}

/** Space kept between two axis labels, in points. */
const LABEL_GAP = 4;

/**
 * The axis labels that fit: given in order of priority (the first is always kept), a label is dropped when it would sit
 * on one already kept. `x` is the centre and `width` the label's width.
 */
export function visibleLabels<T extends { x: number; width: number }>(labels: readonly T[]): T[] {
  const kept: T[] = [];
  for (const l of labels) {
    if (kept.every(k => Math.abs(k.x - l.x) >= (k.width + l.width) / 2 + LABEL_GAP)) kept.push(l);
  }
  return kept;
}
