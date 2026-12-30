/**
 * The voice command grammar: one intent per utterance, in English or Russian. Recognised speech has odd case and
 * punctuation, so both are ignored around command words, while the person's own words are kept as said. Anything that
 * only half reads as a command is a problem to show, never a guess. Pure, like the rest of this package.
 */
import { addDays, atMinuteOfDay, dayDiff, formatHM, startOfDay, toWall } from '@parabolic/shared';
import { dayLabel, resolveDay, resolveTime, type ParseContext } from './parse';
import { distance } from './match';
import { readWhenRu, type SpokenWhen } from './ru';

export type VoiceProblem = 'no_target' | 'no_when' | 'bad_when' | 'many' | 'unsupported' | 'unsure';
export type VoiceIntent =
  | { kind: 'capture'; text: string }
  | { kind: 'move'; target: string; when: SpokenWhen }
  | { kind: 'focus'; target: string }
  | { kind: 'carry'; target: string }
  | { kind: 'problem'; problem: VoiceProblem; text: string; meant?: string };

type Lang = 'en' | 'ru';

/* ---------- When, in English ---------- */

const DAY_EN = /\b(?:(?:the )?day after tomorrow|today|tomorrow|(?:on )?(?:(next|this) )?(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thu(?:rs?)?|fri|sat|sun))\b/;
const PART_EN = /\b(?:(this) |in the )?(morning|afternoon|evening)\b/;
const HOUR_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const H = `(?:\\d{1,2}|${HOUR_WORDS.join('|')})`;
/** A number is a time only with "at", minutes or am/pm beside it. */
const TIME_EN = new RegExp(
  `\\b(?:at )?(?:(noon|midday)|(\\d{1,2}[:.]\\d{2}) ?(am|pm)?|(${H}) ?(am|pm))\\b|\\bat (${H})(?: o'?clock)?\\b`,
);
const PARTS_EN: Record<string, number> = { morning: 9 * 60, afternoon: 14 * 60, evening: 19 * 60 };

export function readWhenEn(text: string, c: ParseContext): SpokenWhen | null {
  let rest = text.toLowerCase().replace(/\b([ap])\.\s?m\b\.?/g, '$1m').replace(/[,.!?;]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ');
  const take = (pattern: RegExp) => {
    const m = rest.match(pattern);
    if (m) rest = `${rest.slice(0, m.index)} ${rest.slice((m.index ?? 0) + m[0].length)}`.replace(/\s+/g, ' ');
    return m;
  };
  const part = take(PART_EN);
  const time = take(TIME_EN);
  const named = take(DAY_EN);
  if (rest.trim() || (!part && !time && !named)) return null;

  let clock: number | null = null;
  if (time) {
    const [, noon, digits, digitsHalf, hour, hourHalf, atHour] = time;
    const raw = hour ?? atHour;
    const said = digits ?? (raw == null ? '' : String(HOUR_WORDS.indexOf(raw) + 1 || raw));
    // "Tomorrow evening at 8" is 20:00.
    const fromPart = part && Number.parseInt(said, 10) <= 12 ? (part[2] === 'morning' ? 'am' : 'pm') : '';
    clock = resolveTime(noon ?? `${said}${digitsHalf ?? hourHalf ?? fromPart}`);
    if (clock == null) return null;
  }
  const minute = clock ?? (part ? PARTS_EN[part[2] ?? ''] ?? null : null);

  const today = startOfDay(c.now, c.tz);
  let base = today;
  if (named) {
    const [words, which, weekday] = named;
    if (weekday) {
      const found = resolveDay(which === 'next' ? `next ${weekday}` : weekday, c, 'when');
      if (!found) return null;
      // A weekday in a command is always after today.
      base = dayDiff(c.now, found.day, c.tz) === 0 ? addDays(today, 7, c.tz) : found.day;
    } else {
      base = addDays(today, /after/.test(words) ? 2 : words === 'tomorrow' ? 1 : 0, c.tz);
    }
  } else if (!part?.[1] && minute != null && atMinuteOfDay(today, minute, c.tz) <= c.now) {
    // A bare time already past today means tomorrow.
    base = addDays(today, 1, c.tz);
  }
  const name = dayLabel(dayDiff(c.now, base, c.tz), base, c);
  const label = minute == null ? name : `${name} at ${formatHM(atMinuteOfDay(base, minute, c.tz), c.tz)}`;
  return { day: base, minute, exact: clock != null, label };
}

/* ---------- Grammar ---------- */

/** Word edges for both alphabets: `\b` knows only Latin letters. */
const B = '(?<![\\p{L}\\p{N}])';
const E = '(?![\\p{L}\\p{N}])';
const GAP = '[\\s,;:.\\-–—]+';

interface Grammar {
  add: RegExp;
  move: RegExp;
  focus: RegExp;
  carry: RegExp;
  unsupported: RegExp;
  /** "and" followed by another command. */
  many: RegExp;
  to: string;
  until: string;
  /** Verbs a recogniser may mishear, with the number of edits still close enough to ask about. */
  misheard: [verb: string, edits: number][];
}

const starts = (source: string) => new RegExp(`^(?:${source})${E}`, 'iu');
const joined = (and: string, then: string, verbs: string) => new RegExp(`${B}${and}${GAP}(?:${then}${GAP})?(?:${verbs})${E}`, 'iu');

const GRAMMAR: Record<Lang, Grammar> = {
  en: {
    add: starts(`add(?:${GAP}task${E})?`),
    move: starts('move'),
    focus: starts(`start${GAP}focus(?:${GAP}on${E}|(?=[\\s.!?]*$))`),
    carry: starts('carry'),
    unsupported: starts('delete|remove'),
    many: joined('and', 'then', `add|move|carry|start${GAP}focus|delete|remove`),
    to: 'to',
    until: 'to',
    misheard: [['move', 1], ['carry', 1]],
  },
  ru: {
    add: starts(`(?:добавь|добавьте|добавить)(?:${GAP}задач[ау]${E})?`),
    move: starts('перенеси|перенесите|перенести'),
    focus: starts(`(?:начни|начните)${GAP}фокус(?:${GAP}на${E}|(?=[\\s.!?]*$))`),
    carry: starts('отложи|отложите|отложить'),
    unsupported: starts('удали|удалите|удалить'),
    many: joined('и', 'потом', `добавь|перенеси|отложи|начни${GAP}фокус|удали`),
    to: 'на',
    until: '(?:до|на)', // people say "отложи на завтра" as often as "до завтра"
    misheard: [['перенеси', 3], ['отложи', 1]],
  },
};

/** Drops punctuation around the person's words; nothing but punctuation is nothing. */
function trim(s: string): string {
  const out = s.replace(/^[\s,;:.!?…\-–—]+|[\s,;:.!?…\-–—]+$/g, '');
  return /[\p{L}\p{N}]/u.test(out) ? out : '';
}

/**
 * Splits "<task> to <when>" at the separator that leaves a readable when. When two do ("на пятницу на 15:00") the earlier
 * one wins: the later would leave the day inside the task's name and move it to the wrong day.
 */
function split<T>(args: string, word: string, read: (tail: string) => T | null): { target: string; when: T } | 'no_target' | 'no_when' | 'bad_when' {
  if (!args) return 'no_target';
  const separators = [...args.matchAll(new RegExp(`${B}${word}${E}`, 'giu'))];
  if (!separators.length) return 'no_when';
  for (const m of separators) {
    const when = read(trim(args.slice(m.index + m[0].length)));
    if (when == null) continue;
    const target = trim(args.slice(0, m.index));
    return target ? { target, when } : 'no_target';
  }
  return 'bad_when';
}

/** The command in `said`, or null when its first words are not one. `text` is what a problem reports. */
function command(said: string, text: string, lang: Lang, c: ParseContext): VoiceIntent | null {
  const g = GRAMMAR[lang];
  const problem = (p: VoiceProblem): VoiceIntent => ({ kind: 'problem', problem: p, text });
  if (g.unsupported.test(said)) return problem('unsupported');
  const found = (['add', 'move', 'focus', 'carry'] as const)
    .map(kind => ({ kind, m: said.match(g[kind]) }))
    .find(f => f.m);
  if (!found?.m) return null;
  if (g.many.test(said)) return problem('many');
  const args = trim(said.slice(found.m[0].length));

  if (found.kind === 'add') return { kind: 'capture', text: args };
  if (found.kind === 'focus') return args ? { kind: 'focus', target: args } : problem('no_target');
  if (found.kind === 'move') {
    const r = split(args, g.to, tail => (lang === 'en' ? readWhenEn(tail, c) : readWhenRu(tail, c)));
    return typeof r === 'string' ? problem(r) : { kind: 'move', target: r.target, when: r.when };
  }
  // Carry goes to tomorrow only.
  const tomorrow = lang === 'en' ? /^tomorrow$/i : /^завтра$/i;
  const r = split(args, g.until, tail => (tomorrow.test(tail) ? tail : null));
  if (typeof r === 'string') return problem(r);
  const target = lang === 'en' ? trim(r.target.replace(/(?:^|[\s,]+)over$/i, '')) : r.target;
  return target ? { kind: 'carry', target } : problem('no_target');
}

/** A move or carry whose verb was misheard: offered back as a question when the corrected sentence reads in full. */
function misheard(said: string, text: string, lang: Lang, c: ParseContext): VoiceIntent | null {
  const first = said.match(/^\p{L}+/u)?.[0];
  if (!first) return null;
  for (const [verb, allowed] of GRAMMAR[lang].misheard) {
    if (distance(first.toLowerCase(), verb) > allowed) continue;
    const meant = `${verb}${said.slice(first.length)}`;
    const read = command(meant, meant, lang, c);
    if (read?.kind === 'move' || read?.kind === 'carry') return { kind: 'problem', problem: 'unsure', text, meant };
  }
  return null;
}

export function parseVoice(text: string, lang: Lang, c: ParseContext): VoiceIntent {
  const said = trim(text.normalize('NFC'));
  // The first word's alphabet picks the grammar, so a command in the other language still reads; else `lang` does.
  const first = said.match(/\p{L}/u)?.[0] ?? '';
  const grammar: Lang = /\p{Script=Cyrillic}/u.test(first) ? 'ru' : /\p{Script=Latin}/u.test(first) ? 'en' : lang;
  return command(said, text, grammar, c) ?? misheard(said, text, grammar, c) ?? { kind: 'capture', text: said };
}
