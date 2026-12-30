import { describe, expect, it } from 'vitest';
import { fromWall, type EngineSettings, type FixedEvent, type Task } from '@parabolic/shared';
import { captureOptions, dictatedTitle, parseCapture, readBack } from '../src/state/capture';

const TZ = 'Europe/Rome';
const T = (h: number, m = 0, d = 20) => fromWall(2026, 10, d, h, m, TZ); // Tue 20 Oct 2026
const NOW = T(9);
const parse = (s: string) => parseCapture(s, { now: NOW, tz: TZ });
const text = (p: ReturnType<typeof readBack>) => p.map(x => x.text).join('');
const settings: EngineSettings = { timeZone: TZ, workdayStart: 8 * 60, workdayEnd: 18 * 60, adaptToHealth: true, minWindowMin: 10 };
const ev = (id: string, a: [number, number], b: [number, number], d = 20): FixedEvent => ({ id, title: id, start: T(a[0], a[1], d), end: T(b[0], b[1], d), source: 'device_calendar', kind: 'meeting' });
const opts = (over: Partial<Parameters<typeof captureOptions>[0]> & { minutes: number }) => captureOptions({ deadline: null, events: [], tasks: [] as Task[], settings, now: NOW, ...over });

describe('dictatedTitle', () => {
  it('turns spoken words into a tidy task title', () => {
    expect(dictatedTitle('  call the dentist   about Thursday. ')).toBe('Call the dentist about Thursday');
  });

  it('returns nothing when nothing was heard', () => {
    expect(dictatedTitle('   ')).toBe('');
  });
});

describe('parseCapture', () => {
  it('reads a length and leaves the title clean', () => {
    expect(parse('Call the dentist, 15 min')).toMatchObject({ title: 'Call the dentist', minutes: 15, call: true, deadline: null });
    expect(parse('Prepare the board deck for 3 hours')).toMatchObject({ title: 'Prepare the board deck', minutes: 180 });
    expect(parse('Write notes 1h30')).toMatchObject({ title: 'Write notes', minutes: 90 });
    expect(parse('Stretch half an hour')).toMatchObject({ title: 'Stretch', minutes: 30 });
    expect(parse('Plan the week 2.5 hours').minutes).toBe(150);
  });

  it('reads "by Friday" as the end of that working day and names it', () => {
    const p = parse('Send the report by Friday');
    expect(p).toMatchObject({ title: 'Send the report', deadlineLabel: 'Friday', minutes: null });
    expect(p.deadline).toBe(T(18, 0, 23));
    expect(parse('Pay rent by tomorrow')).toMatchObject({ deadlineLabel: 'tomorrow', deadline: T(18, 0, 21) });
    expect(parse('Reply by today')).toMatchObject({ deadlineLabel: 'today', deadline: T(18) });
    expect(parse('Reply due Tuesday').deadlineLabel).toBe('today');
  });

  it('does not treat a bare day word as a deadline and ignores silly lengths', () => {
    // A bare day is when to do it, not a deadline (the parser's own tests cover the wording).
    expect(parse('Call mum tomorrow')).toMatchObject({ title: 'Call mum', deadline: null, whenLabel: 'tomorrow' });
    expect(parse('Do 2 min of nothing for 900 min').minutes).toBeNull();
    expect(parse('Buy milk')).toMatchObject({ title: 'Buy milk', minutes: null, call: false });
  });
});

describe('readBack', () => {
  it('says how the text was read, and says when the length is a guess', () => {
    expect(text(readBack({ minutes: 15, deadlineLabel: null, call: true }))).toBe('A 15 min phone call, no deadline.');
    expect(text(readBack({ minutes: null, deadlineLabel: 'Friday', call: false }))).toBe('A 30 min task (a guess), due Friday.');
    expect(text(readBack({ minutes: 8, deadlineLabel: null, call: false }))).toBe('An 8 min task, no deadline.');
    expect(text(readBack({ minutes: 80, deadlineLabel: null, call: false }))).toMatch(/^A 1h 20m task/);
    expect(text(readBack({ minutes: 15, deadlineLabel: 'Friday', call: true, whenLabel: 'tomorrow at 15:00' }))).toBe('A 15 min phone call, tomorrow at 15:00, due Friday.');
    expect(text(readBack({ minutes: 60, deadlineLabel: null, call: false, whenLabel: 'Monday', repeat: { every: 'week', weekday: 1 } }))).toBe('A 1h task, every Monday, no deadline.');
    expect(text(readBack({ minutes: 15, deadlineLabel: null, call: false, whenLabel: 'today', repeat: { every: 'day' } }))).toBe('A 15 min task, every day, starting today, no deadline.');
  });
});

describe('captureOptions', () => {
  it('offers the best openings with their reasons', () => {
    const r = opts({ minutes: 15, events: [ev('Standup', [9, 30], [10, 0])] });
    expect(r.heading).toBe('Best time');
    expect(r.options.length).toBeGreaterThan(0);
    expect(r.options.length).toBeLessThanOrEqual(2);
    for (const o of r.options) { expect(o.title).toMatch(/^(Today|Tomorrow) \d\d:\d\d, 15 min$/); expect(o.reason.length).toBeGreaterThan(5); }
  });

  it('says what a slot follows or precedes', () => {
    const after = opts({ minutes: 15, near: T(10), events: [ev('Standup', [9, 30], [10, 0])] });
    expect(after.options.map(o => o.reason)).toContain('Right after Standup.');
  });

  it('only offers openings that end before the deadline, and says so when none do', () => {
    const busyToday = [ev('All hands', [9, 0], [18, 0])];
    const r = opts({ minutes: 30, events: busyToday, deadline: T(18), deadlineLabel: 'today' });
    expect(r.heading).toBe('Nothing fits before today');
    expect(r.options[0]!.reason.startsWith('After the deadline.')).toBe(true);
  });

  it('looks further out when nothing that long is free in two days', () => {
    const full = [ev('Offsite d0', [8, 0], [18, 0], 20), ev('Offsite d1', [8, 0], [18, 0], 21)];
    const r = opts({ minutes: 180, events: full });
    expect(r.heading).toBe('No 3h window in the next 2 days');
    expect(r.options).toHaveLength(1);
    expect(r.options[0]!.title.startsWith('Tomorrow')).toBe(false);
  });

  it('offers times on the day the sentence names', () => {
    const p = parse('Water the plants on Friday');
    const r = opts({ minutes: 15, near: p.when! + settings.workdayStart * 60_000 });
    expect(r.options[0]!.title).toMatch(/^Fri 08:00, 15 min$/);
  });
});
