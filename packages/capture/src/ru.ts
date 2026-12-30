/**
 * The Russian reader for `parseCapture`: days, clock times, lengths, deadlines and repeats. Same rules as parse.ts
 * (pure, local days in `tz`), with English labels. JavaScript's `\b` and `\w` know only Latin letters, so word edges
 * are spelled out. parse.ts imports this file back: use its values inside functions only.
 */
import { addDays, atMinuteOfDay, dayDiff, formatHM, startOfDay, toWall, type Instant, type Repeat } from '@parabolic/shared';
import { DEADLINE_MIN, dateDay, dayLabel, resolveDay, type ParseContext, type Parsed } from './parse';

export interface SpokenWhen { day: Instant; minute: number | null; exact: boolean; label: string }

/* ---------- Words ---------- */

const L = '[а-яёa-z0-9]';
/** Edges of a word. */
const B = `(?<!${L})`;
const E = `(?!${L})`;
const re = (source: string) => new RegExp(source, 'gi');

/** Number words by value, in the cases that follow "в", "на", "к" and "до". */
const UNITS = [
  'ноль|нуль', 'один|одна|одну|одного|одному', 'два|две|двух|двум', 'три|тр[её]х|тр[её]м', 'четыре|четыр[её]х|четыр[её]м',
  'пять|пяти', 'шесть|шести', 'семь|семи', 'восемь|восьми', 'девять|девяти', 'десять|десяти', 'одиннадцать|одиннадцати',
  'двенадцать|двенадцати', 'тринадцать|тринадцати', 'четырнадцать|четырнадцати', 'пятнадцать|пятнадцати',
  'шестнадцать|шестнадцати', 'семнадцать|семнадцати', 'восемнадцать|восемнадцати', 'девятнадцать|девятнадцати',
];
const TENS = ['двадцать|двадцати', 'тридцать|тридцати', 'сорок|сорока', 'пятьдесят|пятидесяти'];
const words = (list: string[]) => list.join('|').split('|').sort((a, b) => b.length - a.length).join('|');
const ONE_TO_NINE = `(?:${words(UNITS.slice(1, 10))})${E}`;
const BELOW_20 = `(?:${words(UNITS)})${E}`;
/** 0 to 59. */
const NUM = `(?:\\d+|(?:${words(TENS)})${E}(?:\\s+${ONE_TO_NINE})?|${BELOW_20})`;
/** 0 to 23, so that "двадцать пять" is not taken for an hour. */
const HOUR = `(?:\\d{1,2}|(?:двадцать|двадцати)(?:\\s+(?:${words(UNITS.slice(1, 4))})${E})?|${BELOW_20})`;

const HOURS = `(?:часов|часам|часа|часу|час|ч)${E}`;
const MINS = `(?:минуты|минуту|минутку|минут|мин)${E}\\.?`;
const SUFFIX = `(утра|дня|вечера|ночи)${E}`;

export function numberRu(text: string): number | null {
  const s = text.trim().toLowerCase();
  if (/^\d+$/.test(s)) return Number(s) <= 59 ? Number(s) : null;
  const value = (list: string[], w: string) => list.findIndex(forms => new RegExp(`^(?:${forms})$`).test(w));
  const [a = '', b, extra] = s.split(/\s+/);
  if (extra != null) return null;
  const ten = value(TENS, a);
  if (b == null) {
    if (ten >= 0) return (ten + 2) * 10;
    const unit = value(UNITS, a);
    return unit >= 0 ? unit : null;
  }
  const unit = value(UNITS, b);
  return ten >= 0 && unit >= 1 && unit <= 9 ? (ten + 2) * 10 + unit : null;
}

/* ---------- The sentence being read ---------- */

/** `rest` is what will become the title; `seen` is the same length with the parts not to be read blanked out. */
interface Text { rest: string; seen: string; cuts: number }
interface Span { index: number; length: number }

const BLANK = '\uE000';
const blank = (s: string, pattern: RegExp) => s.replace(pattern, m => BLANK.repeat(m.length));

function open(input: string): Text {
  const rest = ` ${input.normalize('NFC')} `;
  // Quoted words are a name, and "через 2 часа" is neither a time of day nor a length.
  let seen = blank(rest, /«[^»]*»|"[^"]*"|“[^”]*”|„[^“”]*[“”]/g);
  seen = blank(seen, re(`${B}(?:через|после|за|около|спустя|каждые)\\s+(?:(?:${NUM}|полтора|полутора)\\s*)?(?:${HOURS}|${MINS}|полчаса${E})(?:\\s+(?:и\\s+)?(?:${NUM})\\s*${MINS})?`));
  return { rest, seen, cuts: 0 };
}

function cut(t: Text, ...spans: Span[]): void {
  for (const { index, length } of [...spans].sort((a, b) => b.index - a.index)) {
    t.rest = `${t.rest.slice(0, index)} ${t.rest.slice(index + length)}`;
    t.seen = `${t.seen.slice(0, index)} ${t.seen.slice(index + length)}`;
    t.cuts += 1;
  }
}

const span = (m: RegExpMatchArray): Span => ({ index: m.index ?? 0, length: m[0].length });

/* ---------- Lengths ---------- */

const FOR = '(?:(?:на|в\\s+течение)\\s+)?';
/** "на 2 часа дня" is a time, not a length. */
const NOT_CLOCK = `(?!\\s*(?:утра|дня|вечера|ночи|пик)${E})`;
const amount = (s: string) => numberRu(s) ?? Number(s.replace(',', '.'));

const LENGTHS: [string, (m: RegExpMatchArray) => number][] = [
  [`${B}(?:на\\s+(?:(${NUM})\\s*)?|(${NUM})\\s*)${HOURS}\\s+(?:и\\s+)?(${NUM})\\s*${MINS}`, m => amount(m[1] ?? m[2] ?? '1') * 60 + amount(m[3] ?? '0')],
  [`${B}${FOR}(?:полтора|полутора)\\s+${HOURS}`, () => 90],
  [`${B}${FOR}(${NUM})\\s+с\\s+половиной\\s+${HOURS}`, m => amount(m[1] ?? '') * 60 + 30],
  [`${B}${FOR}(?:пол[\\s-]?часа|получаса)${E}`, () => 30],
  [`${B}${FOR}(\\d+[.,]\\d+|${NUM})\\s*${HOURS}${NOT_CLOCK}`, m => amount(m[1] ?? '') * 60],
  [`${B}${FOR}(${NUM})\\s*${MINS}`, m => amount(m[1] ?? '')],
  [`${B}на\\s+час${E}${NOT_CLOCK}`, () => 60],
];

function takeLength(t: Text): number | null {
  // "в 15 часов 30 минут" is a clock time: hide it from the length patterns.
  const scan = blank(t.seen, re(`${B}(?:в|во|к|ко|до|с|со|по)\\s+(?:(?:${NUM})\\s*)?${HOURS}(?:\\s+(?:и\\s+)?(?:${NUM})\\s*${MINS})?`));
  for (const [source, minutes] of LENGTHS) {
    const m = scan.match(new RegExp(source, 'i'));
    if (!m) continue;
    cut(t, span(m));
    return Math.round(minutes(m));
  }
  return null;
}

/* ---------- Clock times ---------- */

interface Clock extends Span { minute: number }
type Suffix = 'утра' | 'дня' | 'вечера' | 'ночи';

/** Minutes after midnight. With no "утра" or the like, an hour from 1 to 7 is read as afternoon, as in English. */
function minuteOfDay(h: number, min: number, suffix: Suffix | undefined, asWritten: boolean): number | null {
  if (h > 23 || min > 59) return null;
  if (suffix === 'утра') h = h === 12 ? 12 : h % 12;
  else if (suffix === 'дня' || suffix === 'вечера') h = h < 12 ? h + 12 : h;
  else if (suffix === 'ночи') h = h === 12 ? 0 : h >= 6 && h < 12 ? h + 12 : h;
  else if (!asWritten && h >= 1 && h <= 7) h += 12;
  return h * 60 + min;
}

/** What may follow a bare "в 15". Anything else ("в 3 раза", "в 5 корпусе") stays in the title. */
const AFTER_BARE_HOUR = `(?=\\s*(?:$|[,.;!?)]|(?:сегодня|завтра|послезавтра|утром|вечером|дн[её]м|каждый|каждую|по|на|в|во|до|к)${E}|[а-яё]+(?:ть|ться)${E}))`;

/**
 * The first clock time. `prep` is the word that must lead a bare number; `lead` is what may lead a form that is
 * clearly a time on its own. `part` is "утром" and friends, said elsewhere in the sentence.
 */
function findClock(s: string, prep: string, lead: string, part?: Suffix): Clock | null {
  const sfx = `(?:\\s+${SUFFIX})?`;
  const made = (m: RegExpMatchArray, minute: number | null): Clock | null => (minute == null ? null : { ...span(m), minute });
  const suffixOf = (w: string | undefined) => (w?.toLowerCase() as Suffix | undefined) ?? part;
  const forms: [string, (m: RegExpMatchArray) => Clock | null][] = [
    [`${B}${lead}(полдень|полудня|полудню|полночь|полуночи)${E}`, m => made(m, /^полд|^полуд/i.test(m[1] ?? '') ? 12 * 60 : 0)],
    [`(?<![\\d:.,])${B}${lead}(\\d{1,2}):(\\d{2})(?![\\d:])${sfx}`, m => made(m, minuteOfDay(Number(m[1]), Number(m[2]), suffixOf(m[3]), true))],
    // "15.00" and "15 00" without a word before them only on round minutes: "12.11" is more likely a date.
    [`(?<![\\d:.,])${B}(${lead})(\\d{1,2})\\.(\\d{2})(?![\\d:]|\\.\\d)${sfx}`,
      m => (!m[1] && !/^(00|15|30|45)$/.test(m[3] ?? '') ? null : made(m, minuteOfDay(Number(m[2]), Number(m[3]), suffixOf(m[4]), true)))],
    [`(?<!\\d[\\s:.,]?)${B}(${lead})(\\d{1,2}) (\\d{2})(?![\\d:]|\\s\\d)${sfx}`,
      m => (!m[1] && m[3] !== '00' ? null : made(m, minuteOfDay(Number(m[2]), Number(m[3]), suffixOf(m[4]), false)))],
    // "в три часа", "в пятнадцать тридцать", "в 7 утра", "в час дня".
    [`(?<!раз\\s)${B}${prep}(?:(${HOUR})(?:\\s*(${HOURS}))?|(час|часу)${E})` +
      `(?:\\s+(?:и\\s+)?(?:(${NUM})\\s*${MINS}|(\\d{2}(?!\\d)|ноль\\s+${ONE_TO_NINE}|(?:${words(TENS)})${E}(?:\\s+${ONE_TO_NINE})?|(?:${words(UNITS.slice(10))})${E})))?${sfx}`,
      m => {
        const [, hourWord, unit, oneOclock, counted, bare, suffix] = m;
        // After "часа" only counted minutes belong to the time: "в 3 часа 20 писем" keeps its 20.
        const loose = unit ? undefined : bare;
        const minutes = counted ?? loose?.replace(/^ноль\s+/i, '');
        const rest = s.slice((m.index ?? 0) + m[0].length);
        if (!unit && !minutes && !suffix && !new RegExp(`^${AFTER_BARE_HOUR}`, 'i').test(rest)) return null;
        const hour = oneOclock ? 1 : numberRu(hourWord ?? '');
        const min = minutes == null ? 0 : numberRu(minutes);
        if (hour == null || min == null) return null;
        const found = made(m, minuteOfDay(hour, min, suffixOf(suffix), /^0\d/.test(hourWord ?? '')));
        // The unused number stays in the title.
        return found && unit && bare ? { ...found, length: found.length - m[0].length + m[0].lastIndexOf(bare) } : found;
      }],
    // Without "в": "7 утра", "2 часа дня". "2 дня" and "3 ночи" alone are a count of days and nights.
    [`${B}${lead}(${HOUR})(?:\\s*${HOURS}\\s+(утра|дня|вечера|ночи)|\\s+(утра|вечера))${E}`,
      m => made(m, minuteOfDay(numberRu(m[1] ?? '') ?? 24, 0, suffixOf(m[2] ?? m[3]), false))],
  ];
  for (const [source, read] of forms) {
    for (const m of s.matchAll(re(source))) {
      const found = read(m);
      if (found) return found;
    }
  }
  return null;
}

const WHEN_PREP = '(?:в|во)\\s+';
const WHEN_LEAD = '(?:(?:в|во|на)\\s+)?';
const DUE_PREP = `(?:до|к|ко|не\\s+позже|не\\s+позднее)\\s+`;

/* ---------- Days ---------- */

/** By weekday number: nominative and accusative, then the genitive and dative that follow "до" and "к". */
const WEEKDAYS: [name: string, plain: string, oblique: string, plural: string][] = [
  ['sunday', 'воскресенье', 'воскресенья|воскресенью', 'воскресеньям'],
  ['monday', 'понедельник', 'понедельника|понедельнику', 'понедельникам'],
  ['tuesday', 'вторник', 'вторника|вторнику', 'вторникам'],
  ['wednesday', 'среда|среду', 'среды|среде', 'средам'],
  ['thursday', 'четверг', 'четверга|четвергу', 'четвергам'],
  ['friday', 'пятница|пятницу', 'пятницы|пятнице', 'пятницам'],
  ['saturday', 'суббота|субботу', 'субботы|субботе', 'субботам'],
];
const PLAIN_DAY = words(WEEKDAYS.map(d => d[1]));
const ANY_DAY = words(WEEKDAYS.flatMap(d => [d[1], d[2]]));
const weekdayOf = (w: string) => WEEKDAYS.findIndex(d => new RegExp(`^(?:${d[1]}|${d[2]}|${d[3]})$`, 'i').test(w));
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
/** "отчёт за пятницу" is about Friday, not for it. */
const ABOUT = `(?<!${B}(?:с|со|за|про|о|об|от|после|перед)\\s+)`;

interface Found extends Span { day: Instant; label: string }
interface DayOptions {
  use: 'deadline' | 'when';
  /** The word that must lead the day; absent for a time to do it. */
  prep?: string;
  /** The whole text is being read as a day or time, so a weekday needs nothing around it. */
  strict?: boolean;
}

function findDay(s: string, c: ParseContext, { use, prep, strict }: DayOptions): Found | null {
  const today = startOfDay(c.now, c.tz);
  const head = prep ? `${B}${prep}` : `${ABOUT}${B}`;
  const on = prep ? '' : '(?:(?:на|в|во)\\s+)?';
  const forms: [string, (m: RegExpMatchArray) => { day: Instant; label: string } | null][] = [
    [`${head}${on}(сегодня|завтра|послезавтра)${E}`, m => {
      const n = ['сегодня', 'завтра', 'послезавтра'].indexOf((m[1] ?? '').toLowerCase());
      const day = addDays(today, n, c.tz);
      return { day, label: dayLabel(n, day, c) };
    }],
    [`${head}${on}следующ(?:ей|ую|ая)\\s+недел(?:е|ю|я|и)${E}`, () => resolveDay('next week', c, use)],
    // Weekends are never a deadline: "до выходных" means before they start.
    [`${head}(?:на|в)\\s+(?:эт(?:их|и)\\s+)?выходны(?:х|е|м)${E}`, () => (prep ? null : resolveDay('weekend', c, use))],
    [`${head}${on}конц(?:а|е|у)\\s+недели${E}`, () => resolveDay('end of week', c, use)],
    [`${head}через\\s+(?:(${NUM})\\s+)?(день|дня|дней|неделю|недели|недель)${E}`, m => {
      const n = m[1] == null ? 1 : numberRu(m[1]);
      return n == null ? null : resolveDay(`in ${n} ${/^нед/i.test(m[2] ?? '') ? 'weeks' : 'days'}`, c, use);
    }],
    [`${head}${on}(\\d{1,2})(?:-?(?:го|е))?\\s+(${MONTHS.join('|')})${E}(?:\\s+(\\d{4})(?:\\s*(?:года${E}|г\\.))?)?`,
      m => dateDay(Number(m[1]), MONTHS.indexOf((m[2] ?? '').toLowerCase()) + 1, c, m[3] ? Number(m[3]) : undefined)],
    [`${head}(${on})(?:(следующ(?:ий|ую|ая|ее|ей|ему|его)|эт(?:от|у|о|а|ой|ому|ого))\\s+)?(${prep ? ANY_DAY : PLAIN_DAY})${E}`, m => {
      const [, led, which, word = ''] = m;
      // A bare weekday counts only as the last words, and "среду" alone is more often an environment.
      const last = /^\s*(?:$|[,.;!?])/.test(s.slice((m.index ?? 0) + m[0].length));
      if (!prep && !strict && !led && !which && (!last || /^сред/i.test(word))) return null;
      const target = weekdayOf(word);
      if (/^следующ/i.test(which ?? '')) return resolveDay(`next ${WEEKDAYS[target]?.[0]}`, c, use);
      const ahead = (target - toWall(today, c.tz).weekday + 7) % 7 || 7;
      const day = addDays(today, ahead, c.tz);
      return { day, label: dayLabel(ahead, day, c) };
    }],
  ];
  for (const [source, read] of forms) {
    for (const m of s.matchAll(re(source))) {
      const day = read(m);
      if (day) return { ...span(m), ...day };
    }
  }
  return null;
}

/* ---------- When to do it ---------- */

const PARTS: Record<string, { minute: number; suffix: Suffix }> = {
  у: { minute: 9 * 60, suffix: 'утра' }, д: { minute: 14 * 60, suffix: 'дня' }, в: { minute: 19 * 60, suffix: 'вечера' },
};

interface When { day: Found | null; base: Instant; minute: number | null; exact: boolean; label: string }

/** Cuts the part of day, the clock time and the day, in any order, and puts them together. */
function takeWhen(t: Text, c: ParseContext, strict: boolean): When | null {
  let part: { minute: number; suffix: Suffix } | undefined;
  const pm = t.seen.match(new RegExp(`(?<!${B}(?:с|со|за|над|перед|под|по)\\s+)${B}(утром|дн[её]м(?!\\s+(?:рождения|победы|города))|вечером)${E}`, 'i'));
  if (pm) {
    part = PARTS[(pm[1] ?? '').charAt(0).toLowerCase()];
    cut(t, span(pm));
  }
  const clock = findClock(t.seen, WHEN_PREP, WHEN_LEAD, part?.suffix);
  if (clock) cut(t, clock);
  const day = findDay(t.seen, c, { use: 'when', strict });
  if (day) cut(t, day);
  const minute = clock?.minute ?? part?.minute ?? null;
  if (!day && minute == null) return null;
  let base = day?.day ?? startOfDay(c.now, c.tz);
  // A bare time already past today means tomorrow.
  if (!day && minute != null && atMinuteOfDay(base, minute, c.tz) <= c.now) base = addDays(base, 1, c.tz);
  const name = day?.label ?? dayLabel(dayDiff(c.now, base, c.tz), base, c);
  const label = minute == null ? name : `${name} at ${formatHM(atMinuteOfDay(base, minute, c.tz), c.tz)}`;
  return { day, base, minute, exact: clock != null, label };
}

export function readWhenRu(text: string, c: ParseContext): SpokenWhen | null {
  const t = open(text);
  const w = takeWhen(t, c, true);
  if (!w || !/^[\s,.!?]*$/.test(t.rest)) return null;
  return { day: w.base, minute: w.minute, exact: w.exact, label: w.label };
}

/* ---------- The sentence ---------- */

function takeDeadline(t: Text, c: ParseContext): { at: Instant; label: string } | null {
  let day = findDay(t.seen, c, { use: 'deadline', prep: DUE_PREP });
  let clock: Clock | null = null;
  if (day) {
    // "до пятницы в 12:00": only a time right after the day belongs to it.
    const from = day.index + day.length;
    const next = findClock(t.seen.slice(from), WHEN_PREP, WHEN_LEAD);
    if (next && !t.seen.slice(from, from + next.index).trim()) clock = { ...next, index: from + next.index };
  } else {
    clock = findClock(t.seen, DUE_PREP, DUE_PREP);
    if (!clock) return null;
    // "завтра к 15:00", "к 15:00 в пятницу": a day touching the time is the deadline's day.
    const end = clock.index + clock.length;
    const before = findDay(t.seen.slice(0, clock.index), c, { use: 'deadline', strict: true });
    const after = findDay(t.seen.slice(end), c, { use: 'deadline', strict: true });
    if (before && !t.seen.slice(before.index + before.length, clock.index).trim()) day = before;
    else if (after && !t.seen.slice(end, end + after.index).trim()) day = { ...after, index: end + after.index };
  }
  const today = startOfDay(c.now, c.tz);
  const minute = clock?.minute ?? DEADLINE_MIN;
  let at = atMinuteOfDay(day?.day ?? today, minute, c.tz);
  let label = day?.label ?? 'today';
  if (!day && at <= c.now) { at = atMinuteOfDay(addDays(today, 1, c.tz), minute, c.tz); label = 'tomorrow'; }
  cut(t, ...[day, clock].filter(x => x != null));
  return { at, label: clock ? `${label} ${formatHM(at, c.tz)}` : label };
}

const REPEAT = `${B}(?:(ежедневно|кажд(?:ый|ые)\\s+день)|(по\\s+будням|по\\s+будним\\s+дням|кажд(?:ый|ые)\\s+будн(?:ий\\s+день|ие\\s+дни))` +
  `|(еженедельно|кажд(?:ую|ая)\\s+неделю|раз\\s+в\\s+неделю)|(?:кажд(?:ый|ую|ое|ая)\\s+(${PLAIN_DAY}))|(?:по\\s+(${words(WEEKDAYS.map(d => d[3]))})))${E}`;

export function parseCaptureRu(text: string, c: ParseContext): Parsed {
  const t = open(text);

  let minutes = takeLength(t);
  if (minutes != null && (minutes < 5 || minutes > 8 * 60)) minutes = null;

  const due = takeDeadline(t, c);

  let repeat: Repeat | null = null;
  let repeatDay: number | null = null;
  const rp = t.seen.match(new RegExp(REPEAT, 'i'));
  if (rp) {
    if (rp[1]) repeat = { every: 'day' };
    else if (rp[2]) repeat = { every: 'weekday' };
    else if (rp[3]) repeat = { every: 'week' };
    else { repeatDay = weekdayOf(rp[4] ?? rp[5] ?? ''); repeat = { every: 'week', weekday: repeatDay }; }
    cut(t, span(rp));
  }

  const w = takeWhen(t, c, false);
  let when = w == null ? null : w.minute == null ? w.base : atMinuteOfDay(w.base, w.minute, c.tz);
  let whenLabel = w?.label ?? null;
  if (repeat?.every === 'week' && repeat.weekday == null) repeat = { every: 'week', weekday: toWall(when ?? c.now, c.tz).weekday };
  if (repeatDay != null && !w?.day) {
    // The first one is on the coming weekday: today if it is that day and the time has not passed.
    const today = startOfDay(c.now, c.tz);
    const minute = w?.minute ?? null;
    let ahead = (repeatDay - toWall(today, c.tz).weekday + 7) % 7;
    if (ahead === 0 && minute != null && atMinuteOfDay(today, minute, c.tz) <= c.now) ahead = 7;
    const day = addDays(today, ahead, c.tz);
    when = minute == null ? day : atMinuteOfDay(day, minute, c.tz);
    whenLabel = minute == null ? dayLabel(ahead, day, c) : `${dayLabel(ahead, day, c)} at ${formatHM(when, c.tz)}`;
  }

  let title = t.rest.replace(/\s+/g, ' ').trim().replace(/^[\s,;:.\-–—]+|[\s,;:\-–—]+$/g, '');
  // Dictation ends sentences with a full stop, which is left hanging once the date is gone.
  if (t.cuts > 0) title = title.replace(/ (?=[,.;:!?])/g, '').replace(/[\s,;:.\-–—]+$/g, '');
  return {
    title, minutes, deadline: due?.at ?? null, deadlineLabel: due?.label ?? null,
    when, whenLabel, whenHasTime: w?.minute != null, repeat,
    call: new RegExp(`^(?:позвони(?:ть)?|перезвони(?:ть)?|звонок|созвон(?:иться)?)${E}`, 'i').test(title),
  };
}
