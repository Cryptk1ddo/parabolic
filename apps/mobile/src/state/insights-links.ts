/**
 * "What goes with your sleep": the five fixed links, worded for the list page, the collecting state and one link's page.
 * Pure; time and zone come in as arguments. Every effect is "goes with": nothing here says one thing makes another happen.
 * A link with too few days never gets a number.
 */
import { LINK_MIN_DAYS, LINK_MIN_EFFECT, LINK_MIN_WEEKS_SIDE, type LinkId, type LinkOther, type LinkResult } from '@parabolic/scheduler';
import { MONTH_NAMES, WEEKDAY_SHORT, toWall, type Instant } from '@parabolic/shared';
import type { ReasonPart } from './insights';
import { MINUS } from './insights-sleep';

export const LINKS_FOOT = "Only from what's already on this phone. Worked out here and never sent anywhere. Nothing here changes your plan.";
export const COLLECTING_FOOT = 'The list of links is fixed in advance, so the app never hunts through your data for a pattern. Worked out on this phone.';
export const LINK_FOOT = "Goes with, doesn't prove. Worked out on this phone and never sent anywhere.";

type Unit = 'duration' | 'minutes' | 'clock' | 'tasks';
interface LinkDef {
  condition: string;
  outcome: string;
  /** Short names of the two groups of days, for the chart and the progress bars. */
  withLabel: string;
  withoutLabel: string;
  unit: Unit;
  /** The days it counts: days, or weeks for the weekend link. */
  per: 'day' | 'week';
  /** What a falling or rising difference is called, for the headline on the list page. */
  headline(n: string, up: boolean): string;
  /** The range line on a link's page; `a` and `b` are magnitudes, low to high. */
  range(a: string, b: string, up: boolean): string;
  /** When the estimate applies, for the sentence under the range. */
  when: string;
  /** Short name of the outcome, beside the chart's title. */
  lead: string;
  /** The days in the with group, for "More of your ... fall at the weekend". */
  noun: string;
  /** The factor that defines the link itself, which cannot also explain it. */
  defines?: LinkOther['factor'];
}

const DEFS: Record<LinkId, LinkDef> = {
  slept_7h: {
    condition: 'Slept 7 h or more', outcome: 'Focused time the next day', withLabel: '7 h or more', withoutLabel: 'Under 7 h', unit: 'duration', per: 'day', lead: 'Focused time',
    headline: (n, up) => `You focus ${n} min ${up ? 'longer' : 'less'} after 7 hours of sleep`,
    range: (a, b, up) => `Likely between ${a} and ${b} min ${up ? 'more' : 'less'} focus`,
    when: 'the day after 7 hours of sleep or more', noun: 'long nights',
  },
  asleep_before_usual: {
    condition: 'Asleep before your usual', outcome: 'Deep work overrun the next day', withLabel: 'Before your usual', withoutLabel: 'After your usual', unit: 'minutes', per: 'day', lead: 'Deep work overrun',
    headline: (n, up) => `Deep work runs ${n} min ${up ? 'longer' : 'shorter'} after you fall asleep before your usual`,
    range: (a, b, up) => `Likely between ${a} and ${b} min ${up ? 'more' : 'less'} deep work overrun`,
    when: 'the day after falling asleep before your usual', noun: 'early nights',
  },
  meeting_after_18: {
    condition: 'A meeting after 18:00', outcome: 'Later falling asleep that night', withLabel: 'A late meeting', withoutLabel: 'No late meeting', unit: 'clock', per: 'day', lead: 'Falling asleep',
    headline: (n, up) => `You fall asleep ${n} min ${up ? 'later' : 'earlier'} after a meeting past 18:00`,
    range: (a, b, up) => `Likely between ${a} and ${b} min ${up ? 'later' : 'earlier'} to fall asleep`,
    when: 'that night after a meeting past 18:00', noun: 'days with a late meeting', defines: 'meetings',
  },
  hrv_above_average: {
    condition: 'HRV above your average', outcome: 'Tasks done that day', withLabel: 'HRV above average', withoutLabel: 'HRV at or below', unit: 'tasks', per: 'day', lead: 'Tasks done',
    headline: (n, up) => `You finish ${n} ${up ? 'more' : 'fewer'} tasks on days your HRV is above your average`,
    range: (a, b, up) => `Likely between ${a} and ${b} ${up ? 'more' : 'fewer'} tasks done`,
    when: 'on days your HRV is above your average', noun: 'days with high HRV',
  },
  weekend_shift: {
    condition: 'Weekend shift', outcome: 'Starting on time on Monday', withLabel: 'Shift weeks', withoutLabel: 'Other weeks', unit: 'minutes', per: 'week', lead: 'Minutes late',
    headline: (n, up) => `You start ${n} min ${up ? 'later' : 'earlier'} on the Monday after a weekend shift`,
    range: (a, b, up) => `Likely between ${a} and ${b} min ${up ? 'later' : 'earlier'} to start`,
    when: 'on the Monday after a weekend shift', noun: 'shift weeks', defines: 'weekends',
  },
};

const pad2 = (n: number) => String(n).padStart(2, '0');
/** "2h 22", "2h", "44 min": the way the design writes a length of time on these pages. */
export function minutesText(min: number): string {
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const r = m % 60;
  return r ? `${Math.floor(m / 60)}h ${pad2(r)}` : `${Math.floor(m / 60)}h`;
}
const sign = (n: number, text: string, rounded: number) => (rounded > 0 ? `+${text}` : rounded < 0 ? `${MINUS}${text}` : text);
const tasksText = (n: number) => n.toFixed(1);

/** A difference with its sign: "+38 min", "−9 min", "+0.4 tasks". */
export function effectText(id: LinkId, n: number): string {
  if (DEFS[id].unit === 'tasks') return `${sign(n, tasksText(Math.abs(n)), Math.round(n * 10))} tasks`;
  const r = Math.round(n);
  return `${sign(n, String(Math.abs(r)), r)} min`;
}
/** A magnitude with no sign: "38 min", "0.4 tasks". */
function magnitude(id: LinkId, n: number): string {
  return DEFS[id].unit === 'tasks' ? `${tasksText(Math.abs(n))} tasks` : `${Math.round(Math.abs(n))} min`;
}
const clock = (afterSix: number) => { const m = (((18 * 60 + Math.round(afterSix)) % 1440) + 1440) % 1440; return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`; };

/** One day's outcome, or its average, in the link's own terms. */
export function outcomeText(id: LinkId, v: number): string {
  switch (DEFS[id].unit) {
    case 'duration': return minutesText(v);
    case 'clock': return `asleep ${clock(v)}`;
    case 'tasks': return `${tasksText(v)} tasks`;
    default: { const r = Math.round(v); return `${sign(v, String(Math.abs(r)), r)} min`; }
  }
}

export interface LinkRow {
  id: LinkId;
  verdict: LinkResult['verdict'];
  condition: string;
  outcome: string;
  /** "+38 min"; null when there are too few days. */
  effect: string | null;
  /** "18 days against 12"; null when there are too few days. */
  counts: string | null;
  /** The line under the condition: outcome and counts together. */
  detail: string;
  /** "6 of 8 weeks needed"; only when there are too few days. */
  need: string | null;
  range: { lo: number; diff: number; hi: number } | null;
  /** The range as words for a screen reader: "+12 min to +61 min". */
  rangeText: string | null;
  /** "... so that may explain part of this." when something else differs between the two groups; null otherwise. A link that looks real never shows without it. */
  confound: string | null;
}
export interface CollectingBar { label: string; have: number; need: number }
export interface CollectingItem { id: LinkId; title: string; bars: CollectingBar[] }
export interface LinksPage {
  state: 'collecting' | 'ready';
  lead: LinkResult | null;
  looksReal: LinkRow[];
  cantTell: LinkRow[];
  tooFew: LinkRow[];
  statement: string;
  reason: ReasonPart[];
  collecting: CollectingItem[];
}

const unitWord = (id: LinkId, n: number) => (DEFS[id].per === 'week' ? (n === 1 ? 'week' : 'weeks') : n === 1 ? 'day' : 'days');

/** What a link with too few days still needs, naming whichever bar is short. */
function needText(r: LinkResult): string {
  if (r.id === 'weekend_shift') {
    return r.nWith + r.nWithout < r.needed
      ? `${r.nWith + r.nWithout} of ${r.needed} weeks needed`
      : `${Math.min(r.nWith, r.nWithout)} of ${LINK_MIN_WEEKS_SIDE} weeks needed on each side`;
  }
  return `${Math.min(r.nWith, r.nWithout)} of ${r.needed} days needed`;
}

/** The factor, other than the one that defines the link, that differs between the two groups; null when none does. */
function confounder(r: LinkResult): LinkOther | null {
  return r.others.find(o => o.factor !== DEFS[r.id].defines && o.comparable && o.differs) ?? null;
}
function confoundLine(r: LinkResult): string | null {
  const o = confounder(r);
  return o ? `${sentence(r, o)}that may explain part of this.` : null;
}

function row(r: LinkResult): LinkRow {
  const d = DEFS[r.id];
  if (r.verdict === 'too_few' || r.difference == null || r.lo == null || r.hi == null) {
    return { id: r.id, verdict: r.verdict, condition: d.condition, outcome: d.outcome, effect: null, counts: null, detail: d.outcome, need: needText(r), range: null, rangeText: null, confound: null };
  }
  const counts = `${r.nWith} ${unitWord(r.id, r.nWith)} against ${r.nWithout}`;
  return { id: r.id, verdict: r.verdict, condition: d.condition, outcome: d.outcome, effect: effectText(r.id, r.difference), counts, detail: `${d.outcome} · ${counts}`, need: null, range: { lo: r.lo, diff: r.difference, hi: r.hi }, rangeText: `${effectText(r.id, r.lo)} to ${effectText(r.id, r.hi)}`, confound: confoundLine(r) };
}

/** How clearly a looks-real link stands off no difference: the near end of its range, in units of the smallest effect worth calling real. */
const clarity = (r: LinkResult) => Math.min(Math.abs(r.lo ?? 0), Math.abs(r.hi ?? 0)) / LINK_MIN_EFFECT[r.id];

function bars(r: LinkResult): CollectingBar[] {
  const d = DEFS[r.id];
  const cap = (have: number, need: number): CollectingBar['have'] => Math.min(have, need);
  if (r.id === 'weekend_shift') {
    const total = cap(r.nWith + r.nWithout, r.needed), a = cap(r.nWith, LINK_MIN_WEEKS_SIDE), b = cap(r.nWithout, LINK_MIN_WEEKS_SIDE);
    return [
      { label: `Weeks in total: ${total} of ${r.needed}`, have: total, need: r.needed },
      { label: `${d.withLabel}: ${a} of ${LINK_MIN_WEEKS_SIDE}`, have: a, need: LINK_MIN_WEEKS_SIDE },
      { label: `${d.withoutLabel}: ${b} of ${LINK_MIN_WEEKS_SIDE}`, have: b, need: LINK_MIN_WEEKS_SIDE },
    ];
  }
  const a = cap(r.nWith, LINK_MIN_DAYS), b = cap(r.nWithout, LINK_MIN_DAYS);
  return [
    { label: `${d.withLabel}: ${a} of ${LINK_MIN_DAYS} days`, have: a, need: LINK_MIN_DAYS },
    { label: `${d.withoutLabel}: ${b} of ${LINK_MIN_DAYS} days`, have: b, need: LINK_MIN_DAYS },
  ];
}

/** The links page: the clearest link as the headline, then the links by how far they can be trusted. */
export function linksPage(results: LinkResult[]): LinksPage {
  const real = results.filter(r => r.verdict === 'looks_real').sort((a, b) => clarity(b) - clarity(a));
  // Prefer the clearest link nothing else explains. If only confounded links look real, one may lead, with the line.
  const lead = real.find(r => confounder(r) == null) ?? real[0] ?? null;
  const cant = results.filter(r => r.verdict === 'cant_tell');
  const few = results.filter(r => r.verdict === 'too_few');
  const state = results.every(r => r.verdict === 'too_few') ? 'collecting' : 'ready';
  const collecting = results.map(r => ({ id: r.id, title: DEFS[r.id].condition, bars: bars(r) }));
  let statement: string, reason: ReasonPart[];
  if (state === 'collecting') {
    statement = 'Nothing to report yet, on purpose';
    reason = [{ text: 'A link needs enough days on ' }, { text: 'both sides', strong: true }, { text: ' before it can be told apart from chance.' }];
  } else if (lead && lead.difference != null) {
    const n = Math.abs(lead.difference);
    statement = DEFS[lead.id].headline(DEFS[lead.id].unit === 'tasks' ? tasksText(n) : String(Math.round(n)), lead.difference > 0);
    const line = confoundLine(lead);
    reason = [{ text: 'The clearest link so far between ' }, { text: 'your sleep and your work', strong: true }, { text: `. It goes with it; it doesn't prove sleep caused it.${line ? ` ${line}` : ''}` }];
  } else {
    statement = 'Nothing clear yet';
    reason = [{ text: "No link stands out from chance yet. That doesn't mean there isn't one." }];
  }
  return { state, lead, looksReal: real.map(row), cantTell: cant.map(row), tooFew: few.map(row), statement, reason, collecting };
}

/** Where values sit on one row's own scale, 0 to 1. The scale always holds the range, the estimate and no difference. */
export function linkRangeScale(lo: number, diff: number, hi: number): { min: number; max: number; place(v: number): number } {
  const a = Math.min(0, lo, diff, hi), b = Math.max(0, lo, diff, hi);
  const span = b - a || 1;
  const pad = span * 0.12;
  const min = a - pad, max = b + pad;
  return { min, max, place: v => (v - min) / (max - min) };
}

export interface OtherRow { factor: LinkOther['factor']; title: string; detail: string; differs: boolean; label: 'Similar' | 'Differs' | "Can't compare" }
export interface LinkDetail {
  statement: string;
  reason: ReasonPart[];
  othersLine: string | null;
  othersParts: ReasonPart[];
  others: OtherRow[];
}

const FACTOR_TITLE: Record<LinkOther['factor'], string> = { meetings: 'Meetings that day', tasks_planned: 'Days planned', weekends: 'Weekends' };

function otherRow(r: LinkResult, o: LinkOther): OtherRow {
  if (!o.comparable) return { factor: o.factor, title: FACTOR_TITLE[o.factor], detail: 'No calendar was read for these days', differs: false, label: "Can't compare" };
  const tasks = (n: number) => { const v = Math.round(n * 10) / 10; return `${v} ${v === 1 ? 'task' : 'tasks'}`; };
  const count = (pct: number, n: number) => `${Math.round((pct / 100) * n)} of ${n}`;
  const detail = o.factor === 'meetings' ? `${minutesText(o.withValue)} against ${minutesText(o.withoutValue)}`
    : o.factor === 'tasks_planned' ? `${tasks(o.withValue)} against ${tasks(o.withoutValue)}`
      : `${count(o.withValue, r.nWith)} against ${count(o.withoutValue, r.nWithout)}`;
  return { factor: o.factor, title: FACTOR_TITLE[o.factor], detail, differs: o.differs, label: o.differs ? 'Differs' : 'Similar' };
}

function sentence(r: LinkResult, o: LinkOther): string {
  const more = o.withValue > o.withoutValue;
  const noun = DEFS[r.id].noun;
  if (o.factor === 'weekends') return `${more ? 'More' : 'Fewer'} of your ${noun} fall at the weekend, so `;
  if (o.factor === 'meetings') return `${more ? 'More' : 'Fewer'} meetings fall on your ${noun}, so `;
  return `${more ? 'More' : 'Fewer'} tasks are planned on your ${noun}, so `;
}

/** One link's page: the range, the best estimate, and what else differed between the two groups of days. */
export function linkDetail(r: LinkResult): LinkDetail {
  const d = DEFS[r.id];
  const days = r.nWith + r.nWithout;
  if (r.verdict === 'too_few' || r.difference == null || r.lo == null || r.hi == null) {
    const need = r.id === 'weekend_shift'
      ? `This link needs ${r.needed} weeks in total, and ${LINK_MIN_WEEKS_SIDE} on each side.`
      : `This link needs ${r.needed} days on each side.`;
    return { statement: 'Nothing to report yet', reason: [{ text: `${need} It has ${r.nWith} and ${r.nWithout}.` }], othersLine: null, othersParts: [], others: [] };
  }
  const up = r.difference >= 0;
  let statement: string;
  if (r.verdict === 'looks_real') {
    const [a, b] = up ? [r.lo, r.hi] : [-r.hi, -r.lo];
    const fmt = (n: number) => (d.unit === 'tasks' ? tasksText(n) : String(Math.round(n)));
    statement = d.range(fmt(a), fmt(b), up);
  } else {
    const fmt = (n: number) => (d.unit === 'tasks' ? effectText(r.id, n).replace(' tasks', '') : effectText(r.id, n).replace(' min', ''));
    statement = `Likely between ${fmt(r.lo)} and ${fmt(r.hi)} ${d.unit === 'tasks' ? 'tasks' : 'min'}`;
  }
  const best = r.verdict === 'looks_real' && up ? magnitude(r.id, r.difference) : effectText(r.id, r.difference);
  const tail = r.verdict === 'looks_real'
    ? `, ${d.when}. Fairly sure, from ${days} ${unitWord(r.id, days)}.`
    : `, ${d.when}. The range runs either side of no difference, so this could be chance.`;
  const reason: ReasonPart[] = [{ text: 'Your best estimate is ' }, { text: best, strong: true }, { text: tail }];

  const shown = r.others.filter(o => o.factor !== d.defines);
  const named = shown.find(o => o.comparable && o.differs);
  const othersParts: ReasonPart[] = named ? [{ text: sentence(r, named) }, { text: 'that may explain part of this', strong: true }, { text: '.' }] : [];
  return {
    statement, reason,
    othersLine: named ? othersParts.map(p => p.text).join('') : null,
    othersParts,
    others: shown.map(o => otherRow(r, o)),
  };
}

/** "Tue 20 Oct" for a day, or for the Monday a weekend link's week is counted on. */
export function linkDayDate(day: Instant, tz: string): string {
  const w = toWall(day, tz);
  return `${WEEKDAY_SHORT[w.weekday]} ${w.day} ${MONTH_NAMES[w.month - 1]!.slice(0, 3)}`;
}

/** "Tue 20 Oct · 7 h or more · 2h 30": what a held day says. */
export function linkDayReadout(r: LinkResult, i: number, tz: string): string {
  const day = r.days[i];
  if (!day) return '';
  const d = DEFS[r.id];
  return `${linkDayDate(day.day, tz)} · ${day.group === 'with' ? d.withLabel : d.withoutLabel} · ${outcomeText(r.id, day.outcome)}`;
}

/** The names of the two groups, for the chart. */
export function groupLabels(id: LinkId): { withLabel: string; withoutLabel: string } {
  return { withLabel: DEFS[id].withLabel, withoutLabel: DEFS[id].withoutLabel };
}
export const linkTitle = (id: LinkId) => DEFS[id].condition;
export const linkLead = (id: LinkId) => DEFS[id].lead;

/** The "What goes with your sleep" row on the Sleep page. A link that looks real is never counted without its explanation line. */
export function linksDeeper(p: LinksPage): { value: string; detail?: string } {
  if (p.state === 'collecting') return { value: 'Collecting' };
  const n = p.looksReal.length;
  if (n === 0) return { value: 'Nothing clear yet' };
  const lines = p.looksReal.filter(r => r.confound != null).map(r => `${r.condition}: ${r.confound}`);
  return { value: `${n} look${n === 1 ? 's' : ''} real`, ...(lines.length ? { detail: lines.join(' ') } : {}) };
}
