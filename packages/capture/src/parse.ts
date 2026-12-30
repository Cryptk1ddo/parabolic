/**
 * Reads a task written as a sentence: how long it takes, when it is due, when the person means to do it, and what is
 * left as the title. Pure and zone-aware: every day is a local day in `tz`, so a deadline on the day the clocks change
 * still lands at 18:00 local. Nothing is placed here; the app offers times and the person chooses.
 */
import { MONTH_NAMES, addDays, atMinuteOfDay, dayDiff, formatHM, fromWall, startOfDay, toWall, type Instant, type Repeat } from '@parabolic/shared';
// ru.ts imports this file back; each uses the other only inside functions, so load order does not matter.
import { parseCaptureRu } from './ru';

export interface ParseContext { now: Instant; tz: string }

export interface Parsed {
  title: string;
  /** The length written in the text, or null when there is none (the estimate is then a guess). */
  minutes: number | null;
  deadline: Instant | null;
  /** "today", "tomorrow", "Friday", "next week", "Thu 12 Nov", with " 15:00" when a time was given. */
  deadlineLabel: string | null;
  /** When the person said they would do it ("tomorrow", "on Friday", "at 15:00"); null when unsaid. */
  when: Instant | null;
  whenLabel: string | null;
  /** True when `when` carries a time of day, not only a day. */
  whenHasTime: boolean;
  /** "every day", "weekdays", "every Monday", "weekly"; null when it happens once. */
  repeat: Repeat | null;
  call: boolean;
}

const MIN_TASK_MIN = 5;
const MAX_TASK_MIN = 8 * 60;
/** Deadlines without a time land at the end of the working day the person named. */
export const DEADLINE_MIN = 18 * 60;
/** "Tonight" as a time to do something. */
const TONIGHT_MIN = 19 * 60;
const FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/* ---------- Patterns ---------- */

const WD = 'mon(?:day)?|tue(?:s|sday)?|wed(?:s|nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?';
const MON = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const ORD = '(?:st|nd|rd|th)?';
const NUM = '\\d+|an?|one|two|three|four|five|six|seven';
/** A day the person can name. Order matters: longer phrases first. */
const DAY = [
  'today', 'tonight', 'tomorrow', 'tmrw', 'end of (?:the )?week', 'next week', 'this weekend', 'the weekend', 'weekend',
  `in (?:${NUM}) (?:days?|weeks?)`, `(?:next |this |on )?(?:${WD})`,
  `(?:on )?(?:the )?\\d{1,2}${ORD} (?:of )?(?:${MON})`, `(?:on )?(?:${MON}) \\d{1,2}${ORD}`, `(?:on )?the \\d{1,2}${ORD}`,
].join('|');
const TIME = '(?:noon|midday|\\d{1,2}(?:[:.]\\d{2})?\\s*(?:am|pm)|\\d{1,2}[:.]\\d{2}|\\d{1,2})';

const HM = /(\d+)\s*h(?:ours?|rs?)?\s*(\d{1,2})\s*(?:m(?:in(?:ute)?s?)?)?\b/i;
const HOUR_HALF = /\b(?:an?|one) hour and a half\b/i;
const DUR = /(?:\bfor\s+)?(\d+(?:[.,]\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/i;
const HALF = /\b(?:for\s+)?half an? hour\b/i;
const HOUR1 = /\b(?:for\s+)?an hour\b/i;
const DEADLINE = new RegExp(`\\b(?:by|due|before|until)\\s+(?:(${DAY})(?:\\s+(?:at\\s+)?(${TIME}))?|(${TIME})(?:\\s+(${DAY}))?)(?![\\w:])`, 'i');
const WHEN_DAY = new RegExp(`\\b(today|tonight|tomorrow|tmrw|next week|this weekend|the weekend|in (?:${NUM}) (?:days?|weeks?)|(?:on|next|this) (?:${WD})|on (?:the )?\\d{1,2}${ORD} (?:of )?(?:${MON})|on (?:${MON}) \\d{1,2}${ORD}|on the \\d{1,2}${ORD})(?:\\s+at\\s+(${TIME}))?(?![\\w:])`, 'i');
const WHEN_TIME = new RegExp(`\\bat\\s+(${TIME})(?:\\s+(${DAY}))?(?![\\w:])`, 'i');
/** A bare weekday or date counts as "when" only as the sentence's last words ("Call mum Friday"), never mid-title. */
const WHEN_TAIL = new RegExp(`(?:^|\\s)((?:${WD})|\\d{1,2}${ORD} (?:${MON})|(?:${MON}) \\d{1,2}${ORD})\\s*$`, 'i');

const REPEAT = new RegExp(`\\b(?:(?:every|each)\\s+(day|weekday|week|${WD})|(daily)|(weekdays)|(weekly)|on\\s+(${WD})s)\\b`, 'i');

/* ---------- Resolving words to local days and times ---------- */

const WORD_NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
const weekdayOf = (w: string) => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(w.slice(0, 3).toLowerCase());
const monthOf = (w: string) => MONTH_NAMES.findIndex(m => m.slice(0, 3).toLowerCase() === w.slice(0, 3).toLowerCase()) + 1;

interface Day { day: Instant; label: string }

/** A named day as the start of that local day, or null when the words do not name one. */
export function resolveDay(spec: string, c: ParseContext, use: 'deadline' | 'when'): Day | null {
  const s = spec.toLowerCase().replace(/\s+/g, ' ').trim().replace(/^on /, '');
  const today = startOfDay(c.now, c.tz);
  const wd = toWall(today, c.tz).weekday;
  const at = (n: number): Day => ({ day: addDays(today, n, c.tz), label: dayLabel(n, addDays(today, n, c.tz), c) });

  if (s === 'today' || s === 'tonight') return at(0);
  if (s === 'tomorrow' || s === 'tmrw') return at(1);
  const toMonday = ((8 - wd) % 7) || 7;
  if (s === 'next week') {
    // Due "next week": by the end of its working week. Doing it "next week": from its Monday.
    const n = use === 'deadline' ? toMonday + 4 : toMonday;
    return { day: addDays(today, n, c.tz), label: 'next week' };
  }
  // The coming Friday (today on a Friday); the weekend is due by Sunday and starts on Saturday (or today on a Sunday).
  if (/^end of (the )?week$/.test(s)) return withLabel(at((5 - wd + 7) % 7), 'end of the week', c);
  if (/^(this |the )?weekend$/.test(s)) {
    const n = use === 'deadline' ? (7 - wd) % 7 : wd === 0 ? 0 : 6 - wd;
    return withLabel(at(n), 'this weekend', c);
  }
  const inN = s.match(/^in (\S+) (days?|weeks?)$/);
  if (inN) {
    const n = WORD_NUM[inN[1]!] ?? Number(inN[1]);
    if (!Number.isFinite(n) || n < 1 || n > 365) return null;
    return at(inN[2]!.startsWith('w') ? n * 7 : n);
  }
  const wdm = s.match(new RegExp(`^(next |this )?(${WD})$`));
  if (wdm) {
    const target = weekdayOf(wdm[2]!);
    let ahead = (target - wd + 7) % 7;
    if (wdm[1] === 'next ') {
      // "Next Friday" is the Friday of next week, not this week's.
      if (ahead === 0) ahead = 7;
      const toSunday = (7 - wd) % 7;
      if (ahead <= toSunday) ahead += 7;
    }
    return at(ahead);
  }
  const dm = s.match(new RegExp(`^(?:the )?(\\d{1,2})${ORD} (?:of )?(${MON})$`)) ?? s.match(new RegExp(`^(${MON}) (\\d{1,2})${ORD}$`));
  if (dm) {
    const [dayStr, monStr] = /^\d/.test(dm[1]!) ? [dm[1]!, dm[2]!] : [dm[2]!, dm[1]!];
    return dateDay(Number(dayStr), monthOf(monStr), c);
  }
  const nth = s.match(new RegExp(`^the (\\d{1,2})${ORD}$`));
  if (nth) {
    const w = toWall(today, c.tz);
    const d = Number(nth[1]);
    // "The 15th": this month if it is still to come, else next month.
    return d >= w.day ? dateDay(d, w.month, c) : dateDay(d, w.month === 12 ? 1 : w.month + 1, c, w.month === 12 ? w.year + 1 : w.year);
  }
  return null;
}

function withLabel(d: Day, label: string, c: ParseContext): Day {
  return dayDiff(c.now, d.day, c.tz) <= 1 ? d : { ...d, label };
}

/** A calendar date this year, or next year when it has passed. Impossible dates (31 Feb) are not a day. */
export function dateDay(day: number, month: number, c: ParseContext, year?: number): Day | null {
  if (month < 1 || day < 1 || day > 31) return null;
  const now = toWall(c.now, c.tz);
  let y = year ?? now.year;
  const valid = (yy: number) => new Date(Date.UTC(yy, month - 1, day)).getUTCDate() === day;
  if (!valid(y)) return null;
  let t = startOfDay(fromWall(y, month, day, 12, 0, c.tz), c.tz);
  if (year == null && dayDiff(c.now, t, c.tz) < 0) {
    y += 1;
    if (!valid(y)) return null;
    t = startOfDay(fromWall(y, month, day, 12, 0, c.tz), c.tz);
  }
  return { day: t, label: dayLabel(dayDiff(c.now, t, c.tz), t, c) };
}

export function dayLabel(ahead: number, day: Instant, c: ParseContext): string {
  if (ahead === 0) return 'today';
  if (ahead === 1) return 'tomorrow';
  const w = toWall(day, c.tz);
  if (ahead < 7) return FULL[w.weekday]!;
  return `${SHORT[w.weekday]} ${w.day} ${MONTH_NAMES[w.month - 1]!.slice(0, 3)}`;
}

/** Minutes after midnight for "3pm", "15:00", "9.30", "noon"; a bare hour from 1 to 7 is read as afternoon. */
export function resolveTime(spec: string): number | null {
  const s = spec.toLowerCase().replace(/\s+/g, '');
  if (s === 'noon' || s === 'midday') return 12 * 60;
  const m = s.match(/^(\d{1,2})(?:[:.](\d{2}))?(am|pm)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    if (m[3] === 'pm' && h !== 12) h += 12;
    if (m[3] === 'am' && h === 12) h = 0;
  } else if (!m[2] && h >= 1 && h <= 7) {
    h += 12;
  }
  if (h > 23) return null;
  return h * 60 + min;
}

/* ---------- The sentence ---------- */

const readsAny = (p: Parsed) => p.minutes != null || p.deadline != null || p.when != null || p.repeat != null;

/** Any Cyrillic letter selects the Russian reader, unless only the English one finds a date ("Call Аня tomorrow"). */
export function parseCapture(text: string, c: ParseContext): Parsed {
  if (!/[\u0400-\u04FF]/.test(text)) return parseCaptureEn(text, c);
  const ru = parseCaptureRu(text, c);
  if (readsAny(ru)) return ru;
  const en = parseCaptureEn(text, c);
  return readsAny(en) ? en : ru;
}

function parseCaptureEn(text: string, c: ParseContext): Parsed {
  let rest = ` ${text} `;
  const cut = (m: RegExpMatchArray) => { rest = `${rest.slice(0, m.index)} ${rest.slice((m.index ?? 0) + m[0].length)}`; };

  // Length.
  let minutes: number | null = null;
  const hm = rest.match(HM);
  const hh = rest.match(HOUR_HALF);
  const dur = rest.match(DUR);
  const half = rest.match(HALF);
  const one = rest.match(HOUR1);
  if (hm) { minutes = Number(hm[1]) * 60 + Number(hm[2]); cut(hm); }
  else if (hh) { minutes = 90; cut(hh); }
  else if (dur) {
    const n = Number(dur[1]!.replace(',', '.'));
    minutes = Math.round(/^h/i.test(dur[2]!) ? n * 60 : n);
    cut(dur);
  } else if (half) { minutes = 30; cut(half); }
  else if (one) { minutes = 60; cut(one); }
  if (minutes != null && (minutes < MIN_TASK_MIN || minutes > MAX_TASK_MIN)) minutes = null;

  // Deadline: "by Friday", "due tomorrow 15:00", "before 3pm".
  let deadline: Instant | null = null;
  let deadlineLabel: string | null = null;
  const dl = rest.match(DEADLINE);
  if (dl) {
    const daySpec = dl[1] ?? dl[4];
    const timeSpec = dl[2] ?? dl[3];
    const day = daySpec ? resolveDay(daySpec, c, 'deadline') : null;
    const time = timeSpec ? resolveTime(timeSpec) : null;
    if ((daySpec == null || day) && (timeSpec == null || time != null)) {
      let at = atMinuteOfDay(day?.day ?? startOfDay(c.now, c.tz), time ?? DEADLINE_MIN, c.tz);
      let label = day?.label ?? 'today';
      // "By 9am" said at 10:00 means tomorrow morning.
      if (!day && at <= c.now) { at = atMinuteOfDay(addDays(startOfDay(c.now, c.tz), 1, c.tz), time ?? DEADLINE_MIN, c.tz); label = 'tomorrow'; }
      deadline = at;
      deadlineLabel = time != null ? `${label} ${formatHM(at, c.tz)}` : label;
      cut(dl);
    }
  }

  // Repeats: "every Monday", "daily", "weekdays". A weekly task with no day named repeats on the day it is first done.
  let repeat: Repeat | null = null;
  let repeatDay: number | null = null;
  const rp = rest.match(REPEAT);
  if (rp) {
    const word = (rp[1] ?? '').toLowerCase();
    if (word === 'day' || rp[2]) repeat = { every: 'day' };
    else if (word === 'weekday' || rp[3]) repeat = { every: 'weekday' };
    else if (word === 'week' || rp[4]) repeat = { every: 'week' };
    else { repeatDay = weekdayOf(word || rp[5]!); repeat = { every: 'week', weekday: repeatDay }; }
    cut(rp);
  }

  // When: "tomorrow", "on Friday at 3pm", "at 15:00", or a weekday or date ending the sentence.
  let when: Instant | null = null;
  let whenLabel: string | null = null;
  let whenHasTime = false;
  let whenMinuteOfDay: number | null = null;
  let whenDayGiven = false;
  const take = (daySpec: string | undefined, timeSpec: string | undefined, m: RegExpMatchArray): boolean => {
    const day = daySpec ? resolveDay(daySpec, c, 'when') : null;
    const time = timeSpec ? resolveTime(timeSpec) : null;
    if ((daySpec && !day) || (timeSpec && time == null)) return false;
    const tonight = daySpec != null && /^tonight$/i.test(daySpec.trim());
    const minute = time ?? (tonight ? TONIGHT_MIN : null);
    let base = day?.day ?? startOfDay(c.now, c.tz);
    // A bare "at 9" already past today means tomorrow.
    if (!day && minute != null && atMinuteOfDay(base, minute, c.tz) <= c.now) base = addDays(base, 1, c.tz);
    when = minute != null ? atMinuteOfDay(base, minute, c.tz) : base;
    whenHasTime = minute != null;
    whenMinuteOfDay = minute;
    whenDayGiven = day != null;
    const label = day?.label ?? dayLabel(dayDiff(c.now, base, c.tz), base, c);
    whenLabel = minute != null ? `${label} at ${formatHM(when, c.tz)}` : label;
    cut(m);
    return true;
  };
  const wd = rest.match(WHEN_DAY);
  const wt = wd ? null : rest.match(WHEN_TIME);
  if (wd) take(wd[1], wd[2], wd);
  else if (wt) take(wt[2], wt[1], wt);
  if (when == null) {
    const tail = rest.match(WHEN_TAIL);
    if (tail) take(tail[1], undefined, tail);
  }
  if (repeat?.every === 'week' && repeat.weekday == null) {
    repeat = { every: 'week', weekday: toWall(when ?? c.now, c.tz).weekday };
  }
  if (repeatDay != null && !whenDayGiven) {
    // "Gym every Monday (at 7am)": the first one is on the coming Monday; today if it is Monday and not yet past.
    const today = startOfDay(c.now, c.tz);
    let ahead = (repeatDay - toWall(today, c.tz).weekday + 7) % 7;
    if (ahead === 0 && whenMinuteOfDay != null && atMinuteOfDay(today, whenMinuteOfDay, c.tz) <= c.now) ahead = 7;
    const day = addDays(today, ahead, c.tz);
    when = whenMinuteOfDay != null ? atMinuteOfDay(day, whenMinuteOfDay, c.tz) : day;
    whenLabel = whenMinuteOfDay != null ? `${dayLabel(ahead, day, c)} at ${formatHM(when, c.tz)}` : dayLabel(ahead, day, c);
  }

  const title = rest
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:\-–]+|[\s,;:\-–]+$/g, '')
    .replace(/\s+(?:on|at|by|for|due)$/i, '')
    .replace(/[\s,;:\-–]+$/g, '');
  return { title, minutes, deadline, deadlineLabel, when, whenLabel, whenHasTime, repeat, call: /^(call|phone|ring)\b/i.test(title) };
}
