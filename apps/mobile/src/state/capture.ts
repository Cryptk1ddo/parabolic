/**
 * Capture's rules. A sentence goes in, a task and where it could go come out. Pure; nothing is placed here:
 * the person chooses, and only Add changes the plan.
 */
import {
  MINUTE, WEEKDAY_SHORT, addDays, atMinuteOfDay, dayDiff, formatDuration, formatHM, startOfDay, toWall,
  type EngineSettings, type FixedEvent, type Instant, type Task,
} from '@parabolic/shared';
import { allBusy, nearestSlots, workdayBounds } from '@parabolic/scheduler';

export const DEFAULT_ESTIMATE_MIN = 30;
const MIN_TASK_MIN = 5;
const MAX_TASK_MIN = 8 * 60;
/** Deadlines land at the end of the working day the person named. */
const DEADLINE_HOUR = 18;

export interface Parsed {
  title: string;
  /** The length written in the text, or null when there is none (the estimate is then a guess). */
  minutes: number | null;
  deadline: Instant | null;
  /** "today", "tomorrow" or the weekday's name. */
  deadlineLabel: string | null;
  call: boolean;
}

const WEEKDAYS: [RegExp, number][] = [
  [/^mon/, 1], [/^tue/, 2], [/^wed/, 3], [/^thu/, 4], [/^fri/, 5], [/^sat/, 6], [/^sun/, 0],
];
const FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const HM = /(\d+)\s*h(?:ours?|rs?)?\s*(\d{1,2})\s*(?:m(?:in(?:ute)?s?)?)?\b/i;
const DUR = /(?:\bfor\s+)?(\d+(?:[.,]\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/i;
const HALF = /\bhalf an? hour\b/i;
const HOUR1 = /\ban hour\b/i;
const DEADLINE = /\b(?:by|due|before)\s+(today|tonight|tomorrow|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|end of (?:the )?week)\b/i;

/** Reads a typed sentence: a length ("15 min", "2 hours", "1h30"), a deadline ("by Friday") and what is left as the title. */
export function parseCapture(text: string, a: { now: Instant; tz: string }): Parsed {
  let rest = text;
  let minutes: number | null = null;
  const cut = (m: RegExpMatchArray) => { rest = rest.slice(0, m.index) + ' ' + rest.slice((m.index ?? 0) + m[0].length); };

  const hm = rest.match(HM);
  const dur = rest.match(DUR);
  const half = rest.match(HALF);
  const one = rest.match(HOUR1);
  if (hm) { minutes = Number(hm[1]) * 60 + Number(hm[2]); cut(hm); }
  else if (dur) {
    const n = Number(dur[1]!.replace(',', '.'));
    minutes = Math.round(/^h/i.test(dur[2]!) ? n * 60 : n);
    cut(dur);
  } else if (half) { minutes = 30; cut(half); }
  else if (one) { minutes = 60; cut(one); }
  if (minutes != null && (minutes < MIN_TASK_MIN || minutes > MAX_TASK_MIN)) minutes = null;

  let deadline: Instant | null = null;
  let deadlineLabel: string | null = null;
  const dl = rest.match(DEADLINE);
  if (dl) {
    const word = dl[1]!.toLowerCase();
    const today = startOfDay(a.now, a.tz);
    let day: Instant | null = null;
    if (word === 'today' || word === 'tonight') { day = today; deadlineLabel = 'today'; }
    else if (word === 'tomorrow') { day = addDays(today, 1, a.tz); deadlineLabel = 'tomorrow'; }
    else {
      const target = word.startsWith('end') ? 5 : WEEKDAYS.find(([re]) => re.test(word))![1];
      const ahead = (target - toWall(today, a.tz).weekday + 7) % 7;
      day = addDays(today, ahead, a.tz);
      deadlineLabel = ahead === 0 ? 'today' : ahead === 1 ? 'tomorrow' : FULL[target]!;
    }
    deadline = atMinuteOfDay(day, DEADLINE_HOUR * 60, a.tz);
    cut(dl);
  }

  const title = rest.replace(/\s+/g, ' ').replace(/^[\s,;:\-–]+|[\s,;:\-–]+$/g, '');
  return { title, minutes, deadline, deadlineLabel, call: /^(call|phone|ring)\b/i.test(title) };
}

export interface ReadBackPart { text: string; strong?: boolean }

/** "A 15 min phone call, no deadline." One sentence saying how the text was read, so a wrong reading is seen before Add. */
export function readBack(p: { minutes: number | null; deadlineLabel: string | null; call: boolean }, estimateMin = DEFAULT_ESTIMATE_MIN): ReadBackPart[] {
  const len = formatDuration(p.minutes ?? estimateMin);
  const noun = p.call ? 'phone call' : 'task';
  return [
    { text: /^(8|11|18)/.test(len) ? 'An ' : 'A ' },
    { text: len, strong: true },
    { text: p.minutes == null ? ` ${noun} (a guess), ` : ` ${noun}, ` },
    p.deadlineLabel ? { text: `due ${p.deadlineLabel}`, strong: true } : { text: 'no deadline', strong: true },
    { text: '.' },
  ];
}

export interface TimeOption { start: Instant; end: Instant; title: string; reason: string }
export interface CaptureOptions { heading: string; options: TimeOption[] }

const dayWord = (start: Instant, now: Instant, tz: string) => {
  const d = dayDiff(now, start, tz);
  return d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : WEEKDAY_SHORT[toWall(start, tz).weekday]!;
};

/** Why a slot is a good one, in the person's own terms: what it follows, what it comes before, or how long the opening is. */
function reasonFor(start: Instant, end: Instant, a: { events: FixedEvent[]; tasks: Task[]; settings: EngineSettings }): string {
  const busy = allBusy(a.events, a.tasks);
  const prev = busy.filter(b => b.end <= start).sort((x, y) => y.end - x.end)[0];
  const next = busy.filter(b => b.start >= end).sort((x, y) => x.start - y.start)[0];
  if (prev && start - prev.end <= 15 * MINUTE) return `Right after ${prev.label}.`;
  if (next && next.start - end <= 15 * MINUTE) return `Before ${next.label}.`;
  const wd = workdayBounds(start, a.settings);
  const from = prev && prev.end > wd.start ? prev.end : wd.start;
  const to = next && next.start < wd.end ? next.start : wd.end;
  return `An open ${formatDuration(Math.round((to - from) / MINUTE))} window.`;
}

/**
 * Where a task of `minutes` could go: the best two openings in the next two days, or, when none is long enough, the first
 * opening that is within two weeks. With a deadline, only openings that end before it count; if none do, the heading says so.
 */
export function captureOptions(a: { minutes: number; deadline: Instant | null; deadlineLabel?: string | null; near?: Instant; events: FixedEvent[]; tasks: Task[]; settings: EngineSettings; now: Instant }): CaptureOptions {
  const tz = a.settings.timeZone;
  const near = a.near ?? a.now;
  const pick = (days: number, count: number) => nearestSlots(near, a.minutes, a.events, a.tasks, a.settings, a.now, { count: count * 3, days });
  const before = (s: { end: Instant }) => a.deadline == null || s.end <= a.deadline;
  const make = (s: { start: Instant; end: Instant }, suffix = ''): TimeOption => ({
    start: s.start, end: s.end, title: `${dayWord(s.start, a.now, tz)} ${formatHM(s.start, tz)}, ${formatDuration(a.minutes)}`,
    reason: `${suffix}${reasonFor(s.start, s.end, a)}`,
  });
  const near2 = pick(2, 2);
  const fit = near2.filter(before).slice(0, 2);
  if (fit.length) return { heading: 'Best time', options: fit.map(s => make(s)) };
  if (near2.length) return { heading: `Nothing fits before ${a.deadlineLabel ?? 'the deadline'}`, options: near2.slice(0, 2).map(s => make(s, 'After the deadline. ')) };
  const far = pick(14, 1).filter(before);
  if (far.length) return { heading: `No ${formatDuration(a.minutes)} window in the next 2 days`, options: far.slice(0, 1).map(s => make(s, 'The first window that long. ')) };
  return { heading: `No ${formatDuration(a.minutes)} window in the next 2 weeks`, options: [] };
}
