import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, MINUTE, fromWall, toWall, type FixedEvent, type Task } from '@parabolic/shared';
import { buildQuarter, explainRunway, focusSlices, weekRange } from '../src/state/quarter';

const TZ = 'Europe/Berlin';
const settings = { ...DEFAULT_SETTINGS, timeZone: TZ, workdayStart: 9 * 60, workdayEnd: 17 * 60 }; // 8 h days
const at = (m: number, d: number, h = 0, min = 0) => fromWall(2026, m, d, h, min, TZ);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const task = (id: string, estimateMin: number, deadline: number, extra: Partial<Task> = {}): Task => ({
  id, title: id, projectId: 'p', importance: 50, urgency: 50, estimateMin, baseEstimateMin: estimateMin,
  demand: 'medium', kind: 'deep', deadline, dependsOn: [], status: 'todo', steps: [], skipCount: 0,
  createdAt: 0, updatedAt: 0, ...extra,
});
const event = (id: string, start: number, end: number, allDay = false): FixedEvent => ({
  id, title: id, start, end, source: 'device_calendar', kind: allDay ? 'other' : 'meeting', ...(allDay ? { allDay } : {}),
});

describe('quarter runway', () => {
  const now = at(11, 5, 12); // Thursday 5 Nov 2026, noon
  const base = { anchor: now, now, events: [] as FixedEvent[], tasks: [] as Task[], settings, budgetMin: 300 };

  it('lays the quarter out as whole Monday-to-Sunday weeks, across the October clock change', () => {
    const q = buildQuarter(base);
    expect(q.start).toBe(at(10, 1));
    expect(q.end).toBe(fromWall(2027, 1, 1, 0, 0, TZ));
    for (const w of q.weeks) {
      expect(w.days).toHaveLength(7);
      expect(toWall(w.monday, TZ).weekday).toBe(1);
      for (const d of w.days) expect(toWall(d.day, TZ).hour).toBe(0);
    }
    // Sunday 25 Oct has 25 hours; it is still one day, and the next is Monday the 26th.
    const days = q.weeks.flatMap(w => w.days);
    const i = days.findIndex(d => d.day === at(10, 25));
    expect(toWall(days[i + 1]!.day, TZ).day).toBe(26);
  });

  it('counts free focus time only after now, capped by the daily budget', () => {
    const q = buildQuarter(base);
    const days = q.weeks.flatMap(w => w.days);
    const today = days.find(d => d.today)!;
    expect(today.freeMin).toBe(5 * 60); // noon to five
    expect(days.find(d => d.day === at(11, 6))!.freeMin).toBe(300); // eight free hours, budget five
    expect(days.find(d => d.day === at(11, 4))!.past).toBe(true);
    expect(days.find(d => d.day === at(11, 4))!.freeMin).toBe(0);
  });

  it('keeps free time on the clock-change day the same as any other', () => {
    const q = buildQuarter({ ...base, now: at(10, 20, 8) });
    const sunday = q.weeks.flatMap(w => w.days).find(d => d.day === at(10, 25))!;
    expect(sunday.freeMin).toBe(300);
  });

  it('marks a deadline at risk when earlier deadlines and it need more than the free time before it', () => {
    // Fri 6 Nov: 5 h. Sat 7 Nov to Mon 9 Nov taken by an all-day offsite. Due Tue 10 Nov 09:00.
    const offsite = event('Offsite', at(11, 7), at(11, 10), true);
    const q = buildQuarter({
      ...base, events: [offsite],
      tasks: [task('Report', 4 * 60, at(11, 6, 17)), task('Deck', 8 * 60, at(11, 10, 9))],
    });
    const [report, deck] = q.runways;
    expect(report!.shortMin).toBe(0);
    expect(deck!.dueByMin).toBe(12 * 60);
    expect(deck!.freeMin).toBe(10 * 60); // today 5 h + Friday 5 h
    expect(deck!.shortMin).toBe(2 * 60);
    expect(deck!.cause).toEqual({ away: 'Offsite', days: 3 });
    expect(q.atRisk.map(r => r.taskId)).toEqual(['Deck']);
    expect(q.weeks.find(w => w.days.some(d => d.day === at(11, 10)))!.atRisk).toBe(true);
    expect(explainRunway(deck!).title).toBe('Deck and 1 earlier deadline need 12 h. You have 10 h free before it.');
    expect(explainRunway(deck!).body).toMatch(/^Offsite takes 3 days before then, so it is 2 h short\./);
  });

  it('places deadline work in the earliest focus time, so weeks show what is really left', () => {
    const q = buildQuarter({ ...base, tasks: [task('Report', 4 * 60, at(11, 6, 17)), task('Deck', 8 * 60, at(11, 20, 17))] });
    const days = q.weeks.flatMap(w => w.days);
    const day = (m: number, d: number) => days.find(x => x.day === at(m, d))!;
    expect(day(11, 5)).toMatchObject({ freeMin: 300, dueMin: 300, leftMin: 0 }); // Report 4 h, then 1 h of Deck; Friday 5 h of Deck, Saturday the last 2 h
    expect(day(11, 6)).toMatchObject({ dueMin: 300, leftMin: 0 });
    expect(day(11, 7)).toMatchObject({ dueMin: 120, leftMin: 180 });
    const thisWeek = q.weeks.find(w => w.current)!;
    expect(thisWeek.dueMin).toBe(12 * 60);
    expect(thisWeek.leftMin).toBe(thisWeek.freeMin - 12 * 60);
    // Later weeks are untouched by it, and the quarter's total says the same.
    expect(q.weeks.find(w => w.days.some(d => d.day === at(11, 23)))!.dueMin).toBe(0);
    expect(q.leftMin).toBe(q.freeMin - 12 * 60);
  });

  it('marks the days past the calendar read as unread instead of empty', () => {
    const q = buildQuarter({ ...base, readUntil: at(12, 1) });
    const days = q.weeks.flatMap(w => w.days);
    expect(days.find(d => d.day === at(11, 30))!.unread).toBe(false);
    expect(days.find(d => d.day === at(12, 1))!.unread).toBe(true);
    expect(q.weeks.find(w => w.days.some(d => d.day === at(12, 7)))!.unread).toBe(true);
  });

  it('ignores done tasks and deadlines after the quarter', () => {
    const q = buildQuarter({
      ...base,
      tasks: [task('Done', 60, at(11, 20), { status: 'done' }), task('Later', 60, fromWall(2027, 1, 15, 0, 0, TZ))],
    });
    expect(q.runways).toEqual([]);
  });

  it('finds the longest stretch ahead with nothing booked', () => {
    const busy: FixedEvent[] = [];
    // Book one meeting every day from 6 Nov to 31 Dec except 14 to 17 Dec.
    for (let d = at(11, 6); d < fromWall(2027, 1, 1, 0, 0, TZ); d = d + 24 * 60 * MINUTE) {
      const w = toWall(d + 12 * 60 * MINUTE, TZ);
      if (w.month === 12 && w.day >= 14 && w.day <= 17) continue;
      const start = fromWall(w.year, w.month, w.day, 10, 0, TZ);
      busy.push(event(`m${w.month}-${w.day}`, start, start + 30 * MINUTE));
    }
    const q = buildQuarter({ ...base, events: busy, now: at(11, 6, 8) });
    expect(q.clearRun).toEqual({ start: at(12, 14), days: 4 });
  });

  it('focus slices skip fixed events and stop at the budget', () => {
    const meeting = event('m', at(11, 6, 10), at(11, 6, 11));
    const s = focusSlices(at(11, 6), at(11, 6), [meeting], settings, 120);
    expect(s).toEqual([{ start: at(11, 6, 9), end: at(11, 6, 10) }, { start: at(11, 6, 11), end: at(11, 6, 12) }]);
  });

  it('names a week by its days', () => {
    expect(weekRange(at(11, 16), TZ, MONTHS)).toBe('16–22 Nov');
    expect(weekRange(at(11, 30), TZ, MONTHS)).toBe('30 Nov – 6 Dec');
  });
});
