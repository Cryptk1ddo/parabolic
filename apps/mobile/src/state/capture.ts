/**
 * Capture's rules. A sentence goes in, a task and where it could go come out. Pure; nothing is placed here:
 * the person chooses, and only Add changes the plan.
 */
import {
  MINUTE, WEEKDAY_SHORT, dayDiff, formatDuration, formatHM, repeatLabel, toWall,
  type EngineSettings, type Repeat, type FixedEvent, type Instant, type Task,
} from '@parabolic/shared';
import { allBusy, nearestSlots, workdayBounds } from '@parabolic/scheduler';

export const DEFAULT_ESTIMATE_MIN = 30;

export { parseCapture, type Parsed } from '@parabolic/capture';

export interface ReadBackPart { text: string; strong?: boolean }

/** "A 15 min phone call, tomorrow at 15:00, no deadline." One sentence saying how the text was read, so a wrong reading is seen before Add. */
export function readBack(p: { minutes: number | null; deadlineLabel: string | null; call: boolean; whenLabel?: string | null; repeat?: Repeat | null }, estimateMin = DEFAULT_ESTIMATE_MIN): ReadBackPart[] {
  const len = formatDuration(p.minutes ?? estimateMin);
  const noun = p.call ? 'phone call' : 'task';
  // "Every Monday, starting today". Left out when it only repeats the weekday ("every Monday, starting Monday").
  const start = p.whenLabel && p.repeat && p.whenLabel !== repeatLabel(p.repeat).replace(/^every /, '') ? `starting ${p.whenLabel}` : null;
  return [
    { text: /^(8|11|18)/.test(len) ? 'An ' : 'A ' },
    { text: len, strong: true },
    { text: p.minutes == null ? ` ${noun} (a guess), ` : ` ${noun}, ` },
    ...(p.repeat ? [{ text: repeatLabel(p.repeat), strong: true }, { text: ', ' }] : []),
    ...(p.repeat ? (start ? [{ text: start, strong: true }, { text: ', ' }] : []) : p.whenLabel ? [{ text: p.whenLabel, strong: true }, { text: ', ' }] : []),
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
