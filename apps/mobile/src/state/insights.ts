/** Numbers for the Insights screen. Pure; built only from what the app recorded on that day. */
import { addDays, dayDiff, formatDuration, formatHM, startOfDay, type FocusSession, type Instant, type Recommendation, type Task, type WorkKind } from '@parabolic/shared';

export interface DayStats {
  completed: number;
  highValue: number;
  focusMin: number;
  plannedMin: number;
  accepted: number;
  decided: number;
  /** Average of (active - planned) over the day's sessions; null with no sessions. */
  avgOverPlan: number | null;
}

export function dayStats(a: { day: Instant; tz: string; tasks: Task[]; sessions: FocusSession[]; recs: Recommendation[] }): DayStats {
  const { day, tz, tasks, sessions, recs } = a;
  const on = (t: Instant | undefined) => t != null && dayDiff(day, t, tz) === 0;
  const done = tasks.filter(t => t.status === 'done' && on(t.completedAt));
  const ss = sessions.filter(s => on(s.startedAt) && s.id !== 'seed-session');
  const decided = recs.filter(r => (r.decision === 'approved' || r.decision === 'dismissed') && on(r.decidedAt));
  return {
    completed: done.length,
    highValue: done.filter(t => t.importance >= 70).length,
    focusMin: ss.reduce((n, s) => n + s.activeMin, 0),
    plannedMin: ss.reduce((n, s) => n + s.plannedMin, 0),
    accepted: decided.filter(r => r.decision === 'approved').length,
    decided: decided.length,
    avgOverPlan: ss.length ? Math.round(ss.reduce((n, s) => n + (s.activeMin - s.plannedMin), 0) / ss.length) : null,
  };
}

export type RangeWord = 'within' | 'above' | 'below';

/**
 * Where a reading sits against the user's own baseline, as a 0..1 marker position and a neutral word.
 * No baseline (fewer than the needed days) means no judgement at all: `null`.
 */
export function against(value: number | undefined, baseline: number | undefined): { pos: number; word: RangeWord } | null {
  if (value == null || baseline == null || baseline <= 0) return null;
  const ratio = value / baseline;
  return { pos: Math.max(0, Math.min(1, (ratio - 0.7) / 0.6)), word: ratio > 1.1 ? 'above' : ratio < 0.9 ? 'below' : 'within' };
}

/** Sleep that fills the Rest ring. A target, not a verdict: the ring only shows how much of it you got. */
export const SLEEP_RING_MIN = 8 * 60;

export interface RingData {
  key: 'readiness' | 'focus' | 'rest';
  label: string;
  /** Centre text; an en dash while the value is unknown. */
  value: string;
  /** 0..1 arc, or null when unknown (drawn as a dashed empty ring). Unknown is never drawn as low. */
  fraction: number | null;
  caption: string;
}

export interface RingsInput {
  capacity: { value: number; label: string; recovery: number | null };
  sleepMin: number | undefined;
  sleepAgainst: RangeWord | null;
  /** Nights of sleep the baseline has so far, and how many it needs. */
  nights: number;
  needed: number;
  focusMin: number;
  plannedMin: number;
  /** Health signals are used at all (Settings). */
  adapt: boolean;
  /** Readiness and rest are recorded for today only. */
  isToday: boolean;
}

const RANGE_WORD: Record<RangeWord, string> = { within: 'In your range', above: 'Above your usual', below: 'Below your usual' };

/** The three rings on Insights: Readiness, Focus, Rest. Pure. */
export function insightRings(a: RingsInput): RingData[] {
  const known = a.isToday && a.adapt && a.capacity.recovery != null;
  const readiness: RingData = known
    ? { key: 'readiness', label: 'Readiness', value: String(Math.round(a.capacity.value)), fraction: a.capacity.value / 100, caption: a.capacity.label }
    : { key: 'readiness', label: 'Readiness', value: '–', fraction: null, caption: unknownCaption(a) };
  const focus: RingData = {
    key: 'focus', label: 'Focus', value: formatDuration(a.focusMin),
    fraction: a.plannedMin > 0 ? Math.min(1, a.focusMin / a.plannedMin) : 0,
    caption: a.plannedMin > 0 ? `of ${formatDuration(a.plannedMin)} planned` : 'Nothing planned',
  };
  const rest: RingData = a.isToday && a.adapt && a.sleepMin != null
    ? { key: 'rest', label: 'Rest', value: formatDuration(Math.round(a.sleepMin)), fraction: Math.min(1, a.sleepMin / SLEEP_RING_MIN), caption: a.sleepAgainst ? RANGE_WORD[a.sleepAgainst] : 'Learning your range' }
    : { key: 'rest', label: 'Rest', value: '–', fraction: null, caption: !a.isToday ? 'Today only' : !a.adapt ? 'Health signals off' : 'No sleep data yet' };
  return [readiness, focus, rest];
}

function unknownCaption(a: RingsInput): string {
  if (!a.isToday) return 'Today only';
  if (!a.adapt) return 'Health signals off';
  if (a.nights < a.needed) return `Learning, ${a.nights} of ${a.needed} nights`;
  return 'No sleep data yet';
}

export interface ReasonPart { text: string; strong?: boolean }

/**
 * One plain sentence under the rings saying why readiness is what it is, from the user's own baseline.
 * Unknown is said as unknown, never as poor.
 */
export function readinessReason(a: {
  value: number; known: boolean; adapt: boolean; isToday: boolean; nights: number; needed: number;
  sleep: RangeWord | null; hrv: RangeWord | null; rhr: RangeWord | null;
}): ReasonPart[] {
  if (!a.isToday) return [{ text: 'Readiness and rest are recorded for today only.' }];
  if (!a.adapt) return [{ text: 'Health signals are off. Plans use your calendar and how you say you feel.' }];
  if (!a.known) {
    return a.nights < a.needed
      ? [{ text: 'Readiness is ' }, { text: 'not poor, just unknown', strong: true }, { text: `. It needs about ${a.needed} nights to learn your range. Plans use your calendar until then.` }]
      : [{ text: 'There is no sleep reading for today yet, so readiness stays unknown. Plans use your calendar until it arrives.' }];
  }
  const level = a.value >= 70 ? 'high' : a.value >= 45 ? 'moderate' : 'low';
  const facts: string[] = [];
  if (a.sleep) facts.push(a.sleep === 'within' ? 'you slept in your usual range' : a.sleep === 'below' ? 'you slept less than usual' : 'you slept more than usual');
  const heart = a.rhr === 'above' ? 'your resting heart rate is above your usual' : a.hrv === 'below' ? 'your HRV is below your usual' : a.rhr || a.hrv ? 'your heart rate is steady' : null;
  if (heart) facts.push(heart);
  const because = facts.length ? ` because ${facts.join(' and ')}` : '';
  return [{ text: 'Readiness is ' }, { text: level, strong: true }, { text: `${because}.` }];
}

/**
 * The span a person's readings usually fall in: the 10th to 90th percentile of the days before the latest.
 * `null` until there are `needed` earlier readings, so a short history never claims a range.
 */
export function usualRange(series: (number | undefined)[], needed: number): { lo: number; hi: number } | null {
  const prior = series.slice(0, -1).filter((v): v is number => v != null).sort((a, b) => a - b);
  if (prior.length < needed) return null;
  const at = (q: number) => {
    const i = (prior.length - 1) * q;
    const f = Math.floor(i);
    return prior[f]! + (prior[Math.min(f + 1, prior.length - 1)]! - prior[f]!) * (i - f);
  };
  return { lo: at(0.1), hi: at(0.9) };
}

export interface SeriesFacts {
  latest: number | undefined;
  range: { lo: number; hi: number } | null;
  where: RangeWord | null;
  /** Index and value of the lowest reading in the series. */
  lowest: { index: number; value: number } | null;
  /** Latest minus the first reading, for "up 4 bpm in 2 weeks". */
  change: number | null;
  /** Days (counting back from the latest) that sat above the usual range. */
  daysAbove: number;
}

export function seriesFacts(series: (number | undefined)[], needed: number): SeriesFacts {
  const latest = series[series.length - 1];
  const range = usualRange(series, needed);
  const where = latest == null || !range ? null : latest > range.hi ? 'above' : latest < range.lo ? 'below' : 'within';
  let lowest: SeriesFacts['lowest'] = null;
  series.forEach((v, index) => { if (v != null && (lowest == null || v < lowest.value)) lowest = { index, value: v }; });
  const first = series.find(v => v != null);
  let daysAbove = 0;
  if (range) for (let i = series.length - 1; i >= 0 && series[i] != null && series[i]! > range.hi; i--) daysAbove++;
  return { latest, range, where, lowest, change: latest != null && first != null ? latest - first : null, daysAbove };
}

/**
 * The sentence under the big value on a health detail page. States facts about the person's own range and
 * says nothing about what the app will do beyond what it already does.
 */
export function detailSentence(a: { facts: SeriesFacts; fmt(v: number): string; nights: number; needed: number; lowerIsWorse: boolean }): ReasonPart[] {
  const { facts, fmt } = a;
  if (facts.latest == null) return [{ text: 'No reading for today yet. A missing reading never lowers your capacity.' }];
  if (!facts.range) return [{ text: `Needs ${a.needed} earlier days to learn your usual range. You have ${a.nights}.` }];
  const span = `${fmt(facts.range.lo)} to ${fmt(facts.range.hi)}`;
  if (facts.where === 'within') return [{ text: 'Inside your usual range of ' }, { text: span, strong: true }, { text: ', so it did not lower today’s capacity.' }];
  const word = facts.where === 'above' ? 'Above' : 'Below';
  const counted = (facts.where === 'below') === a.lowerIsWorse;
  return [{ text: `${word} your usual range of ` }, { text: span, strong: true }, { text: counted ? '. Parabolic takes it into account and shows why in each suggestion.' : '.' }];
}

export interface DoneItem { id: string; title: string; at: Instant; /** Focused minutes logged for it that day, if any. */ minutes: number | null }

/** Tasks completed on `day`, earliest first, with the focus time logged for each. */
export function doneOn(a: { day: Instant; tz: string; tasks: Task[]; sessions: FocusSession[] }): DoneItem[] {
  const on = (t: Instant | undefined) => t != null && dayDiff(a.day, t, a.tz) === 0;
  return a.tasks
    .filter(t => t.status === 'done' && on(t.completedAt))
    .map(t => {
      const logged = a.sessions.filter(s => s.taskId === t.id && s.id !== 'seed-session' && on(s.startedAt));
      return { id: t.id, title: t.title, at: t.completedAt!, minutes: logged.length ? logged.reduce((n, s) => n + s.activeMin, 0) : null };
    })
    .sort((x, y) => x.at - y.at);
}

export interface SuggestionItem { id: string; title: string; reason: string; accepted: boolean }

/** Suggestions the person decided on `day`, in the order they decided. Declining is listed like accepting, never counted against them. */
export function suggestionsOn(a: { day: Instant; tz: string; tasks: Task[]; recs: Recommendation[] }): SuggestionItem[] {
  return a.recs
    .filter(r => (r.decision === 'approved' || r.decision === 'dismissed') && r.decidedAt != null && dayDiff(a.day, r.decidedAt, a.tz) === 0)
    .sort((x, y) => x.decidedAt! - y.decidedAt!)
    .map(r => {
      const name = a.tasks.find(t => t.id === r.taskId)?.title ?? 'A task';
      const title = r.kind === 'start_now' ? `Start ${name}`
        : r.kind === 'defer_to_tomorrow' ? `Move ${name} to tomorrow`
        : r.proposedStart != null ? `Move ${name} to ${formatHM(r.proposedStart, a.tz)}` : `Move ${name}`;
      return { id: r.id, title, reason: r.reason, accepted: r.decision === 'approved' };
    });
}

export interface EstimateRow { taskId: string; title: string; plannedMin: number; actualMin: number; diff: number }
export interface KindAccuracy { kind: WorkKind; sessions: number; avgOverPlan: number | null }

/** The app a health reading came from, by its Android package or source id; unknown ones show as given. */
const SOURCE_APPS: Record<string, string> = {
  'com.ouraring.oura': 'Oura', 'com.google.android.apps.fitness': 'Google Fit', 'com.fitbit.FitbitMobile': 'Fitbit',
  'com.sec.android.app.shealth': 'Samsung Health', 'com.samsung.android.app.health': 'Samsung Health', 'com.garmin.android.apps.connectmobile': 'Garmin Connect',
  'com.whoop.android': 'WHOOP', 'com.google.android.apps.healthdata': 'Health Connect', 'com.withings.wiscale2': 'Withings', 'com.polar.polarflow': 'Polar Flow',
  'com.xiaomi.wearable': 'Mi Fitness', 'com.huami.watch.hmwatchmanager': 'Zepp', 'manual': 'Entered by you', 'demo': 'Demo data',
};
export function sourceName(source: string): string {
  const id = source.replace(/^[^:]*:/, '');
  return SOURCE_APPS[id] ?? SOURCE_APPS[source] ?? id;
}

/** A kind needs this many sessions before its average is shown; fewer say "too few to say". */
export const KIND_MIN_SESSIONS = 3;

/**
 * Planned against actual focus time over the last `days` days: the average overrun, how many sessions it rests on,
 * the same per kind of work, and the tasks that differed most.
 */
export function estimateOver(a: { now: Instant; tz: string; tasks: Task[]; sessions: FocusSession[]; days: number; max: number }): {
  avgOverPlan: number | null; sessions: number; byKind: KindAccuracy[]; rows: EstimateRow[];
} {
  const from = addDays(startOfDay(a.now, a.tz), -(a.days - 1), a.tz);
  const ss = a.sessions.filter(s => s.id !== 'seed-session' && s.plannedMin > 0 && s.startedAt >= from && s.startedAt <= a.now);
  if (!ss.length) return { avgOverPlan: null, sessions: 0, byKind: [], rows: [] };
  const kinds = new Map<WorkKind, number[]>();
  for (const s of ss) {
    const kind = a.tasks.find(t => t.id === s.taskId)?.kind;
    if (kind) kinds.set(kind, [...(kinds.get(kind) ?? []), s.activeMin - s.plannedMin]);
  }
  const byKind = [...kinds].map(([kind, d]) => ({
    kind, sessions: d.length, avgOverPlan: d.length >= KIND_MIN_SESSIONS ? Math.round(d.reduce((n, x) => n + x, 0) / d.length) : null,
  })).sort((x, y) => y.sessions - x.sessions);
  const byTask = new Map<string, { plannedMin: number; actualMin: number }>();
  for (const s of ss) {
    const cur = byTask.get(s.taskId) ?? { plannedMin: 0, actualMin: 0 };
    byTask.set(s.taskId, { plannedMin: cur.plannedMin + s.plannedMin, actualMin: cur.actualMin + s.activeMin });
  }
  const rows = [...byTask].map(([taskId, v]) => ({ taskId, title: a.tasks.find(t => t.id === taskId)?.title ?? 'A task', ...v, diff: v.actualMin - v.plannedMin }))
    .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff)).slice(0, a.max);
  return { avgOverPlan: Math.round(ss.reduce((n, s) => n + (s.activeMin - s.plannedMin), 0) / ss.length), sessions: ss.length, byKind, rows };
}

export interface TimeToStart {
  /** Sessions that began against a start time the person set or approved. */
  sessions: number;
  /** Median minutes from that time to the session's start; negative is early. Null under `KIND_MIN_SESSIONS`. */
  medianMin: number | null;
  /** How many began within five minutes either side. */
  onTime: number;
}

/**
 * How long planned work waits before it starts, over the last `days` days. Only start times the person set or approved
 * count (`FocusSession.plannedStart`), never ones the planner chose without them. The median, so one late start does
 * not swamp the rest.
 */
export function timeToStart(a: { now: Instant; tz: string; sessions: FocusSession[]; days: number }): TimeToStart {
  const from = addDays(startOfDay(a.now, a.tz), -(a.days - 1), a.tz);
  const delays = a.sessions
    .filter(s => s.plannedStart != null && s.startedAt >= from && s.startedAt <= a.now)
    .map(s => Math.round((s.startedAt - s.plannedStart!) / 60_000)) // filtered to sessions with a planned start
    .sort((x, y) => x - y);
  const n = delays.length;
  const mid = Math.floor(n / 2);
  const median = n % 2 ? delays[mid]! : Math.round((delays[mid - 1]! + delays[mid]!) / 2);
  return { sessions: n, medianMin: n >= KIND_MIN_SESSIONS ? median : null, onTime: delays.filter(d => Math.abs(d) <= 5).length };
}
