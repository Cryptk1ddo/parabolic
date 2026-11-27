import { describe, expect, it } from 'vitest';
import { MINUTE, fromWall, type FixedEvent, type Recommendation, type Task } from '@parabolic/shared';
import type { PlanBlock, RankedTask, Window } from '@parabolic/scheduler';
import { dayStrip, dayTitle, factorChips, gapRows, heroWindow, reasonWeights } from '../src/state/activity-day';
import type { WhyLine } from '../src/state/next-actions';
import { calibrationRecords } from './calibration-fixtures';

const TZ = 'Europe/Rome';
const NOW = fromWall(2026, 10, 20, 8, 40, TZ);
const at = (h: number, m = 0, day = 20) => fromWall(2026, 10, day, h, m, TZ);
const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `Task ${id}`, projectId: 'p', importance: 50, urgency: 50, estimateMin: 30, baseEstimateMin: 30, demand: 'medium', kind: 'deep',
  dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: NOW - 3 * 24 * 60 * MINUTE, updatedAt: NOW, ...extra,
});
const ev = (id: string, start: number, min: number, extra: Partial<FixedEvent> = {}): FixedEvent => ({
  id, title: id, start, end: start + min * MINUTE, source: 'device_calendar', kind: 'meeting', ...extra,
});
const block = (taskId: string, start: number, min: number): PlanBlock => ({ id: `task:${taskId}`, type: 'task', start, end: start + min * MINUTE, title: taskId, taskId });
const ranked = (t: Task, extra: Partial<RankedTask> = {}): RankedTask => ({ task: t, score: 1, factors: [], fits: true, unblocks: [], restorative: false, reason: 'r', ...extra });
const rec = (id: string, taskId: string, proposedStart: number): Recommendation => ({ id, taskId, proposedStart, kind: 'move', reason: 'Tired at 18:00.', createdAt: NOW } as unknown as Recommendation);
const strip0 = { now: NOW, tz: TZ, workdayStart: 8 * 60 + 30, workdayEnd: 22 * 60, events: [] as FixedEvent[], tasks: [] as Task[], plan: [] as PlanBlock[], pending: [] as Recommendation[] };

describe('dayStrip', () => {
  it('spans the workday on the hour and places now inside it', () => {
    const s = dayStrip(strip0);
    expect(s.ticks.map(t => t.label)).toEqual(['08', '11', '14', '17', '20']);
    expect(s.now).toBeCloseTo(40 / (14 * 60), 3);
  });

  it('widens to fit events outside working hours and leaves all-day events out', () => {
    const s = dayStrip({ ...strip0, events: [ev('Run', at(6, 30), 45), ev('Holiday', at(0), 24 * 60, { allDay: true })] });
    expect(s.ticks[0]!.label).toBe('06');
    expect(s.segments.map(x => x.id)).toEqual(['e:Run']);
  });

  it('marks finished tasks, the planned day, the top task and both ends of a pending move', () => {
    const tasks = [task('done', { status: 'done', completedAt: at(8, 10) }), task('gym', { scheduledAt: at(18), estimateMin: 60 })];
    const plan = [block('hero', at(8, 40), 10), block('report', at(13), 90), block('gym', at(18), 60)];
    const s = dayStrip({ ...strip0, tasks, plan, heroId: 'hero', pending: [rec('m', 'gym', at(19))] });
    const kinds = Object.fromEntries(s.segments.map(x => [x.id, x.kind]));
    expect(kinds).toMatchObject({ 'd:done': 'done', 'p:task:hero': 'now', 'p:task:report': 'task', 'f:m': 'from', 't:m': 'to' });
    expect(kinds['p:task:gym']).toBeUndefined();
    for (const x of s.segments) expect(x.x + x.w).toBeLessThanOrEqual(1.0001);
  });

  it('measures the day the clocks go back by elapsed time, so noon is past the middle of a 25-hour day', () => {
    const noon = fromWall(2026, 10, 25, 12, 0, TZ);
    const s = dayStrip({ ...strip0, now: noon, workdayStart: 0, workdayEnd: 24 * 60 });
    expect(s.now).toBeCloseTo(13 / 25, 3);
    expect(s.ticks.map(t => t.label)).toEqual(['00', '03', '06', '09', '12', '15', '18', '21', '00']);
    expect(s.ticks[1]!.x).toBeCloseTo(4 / 25, 3); // 03:00 is four real hours in
  });
});

describe('heroWindow', () => {
  const win: Window = { start: NOW, end: at(9, 45), minutes: 65, until: 'Standup', later: false, tomorrow: false };

  it('draws the task inside the window with the time it ends and what is left', () => {
    expect(heroWindow(win, 10, TZ)).toEqual({ eyebrow: 'Best use of the next 1h 05m', fill: 10 / 65, left: '08:40–08:50 · 55 min spare', right: 'Standup 09:45' });
  });

  it('says how much a task needs when it does not fit', () => {
    const h = heroWindow(win, 90, TZ);
    expect(h.left).toBe('Needs 1h 30m · 1h 05m open');
    expect(h.fill).toBe(1);
  });

  it('names a later or next-day opening', () => {
    expect(heroWindow({ ...win, start: at(9), later: true }, 10, TZ).eyebrow).toBe('Next opening 09:00, 1h 05m');
    expect(heroWindow({ ...win, tomorrow: true }, 10, TZ).eyebrow).toBe('First opening tomorrow 08:40');
    expect(heroWindow(null, 10, TZ).fill).toBeNull();
  });
});

describe('factor chips and weights', () => {
  const lines: WhyLine[] = [
    { key: 'urgency', title: 'It is due soon', detail: '', points: 30 },
    { key: 'time_fit', title: 'Fits the time you have', detail: '', points: 15 },
    { key: 'energy_match', title: 'Demanding for your energy', detail: '', points: -3 },
    { key: 'unblocks', title: 'Unblocks other work', detail: '', points: 5 },
  ];

  it('gives the three strongest reasons a short label, with the due time when it is today', () => {
    const item = ranked(task('a', { deadline: at(9, 45) }));
    expect(factorChips(lines, item, NOW, TZ).map(c => c.label)).toEqual(['Due 09:45', 'Fits the gap', 'Demanding']);
  });

  it('scales each reason against the strongest and never draws a negative bar', () => {
    const w = reasonWeights(lines);
    expect(w[0]).toBe(1);
    expect(w[1]).toBeCloseTo(0.5);
    expect(w[2]).toBeGreaterThan(0);
  });
});

describe('gapRows', () => {
  it('keeps the planned block and shows only task approvals when calibration is present', () => {
    const tasks = [task('a', { scheduledAt: at(10) }), task('b', { scheduledAt: at(11) })];
    const plan = [block('a', at(10), 30), block('b', at(11), 30)];
    const pending = [...calibrationRecords('a', NOW), rec('move', 'b', at(12))];
    const strip = dayStrip({ ...strip0, tasks, plan, pending });
    expect(strip.segments.map(s => s.id)).toEqual(['f:move', 't:move', 'p:task:a']);
    const rows = gapRows({ ...strip0, tasks, plans: [plan], shown: [], pending });
    expect(rows.map(r => r.id)).toEqual(['a:move']);
  });

  it('puts the shortlist in plan order with fixed events between and approvals where they change the day', () => {
    const notes = task('notes');
    const report = task('report', { estimateMin: 90 });
    const flights = task('flights', { estimateMin: 45 });
    const loose = task('loose');
    const gym = task('gym', { scheduledAt: at(18), estimateMin: 60 });
    const plans = [[block('report', at(13), 90), block('notes', at(10), 30)], [block('flights', at(9, 0, 21), 45)]];
    const rows = gapRows({
      now: NOW, tz: TZ, plans, tasks: [notes, report, flights, loose, gym],
      shown: [ranked(report), ranked(notes), ranked(flights), ranked(loose)],
      events: [ev('Standup', at(9, 45), 15), ev('Dinner', at(20), 60)],
      pending: [rec('m', 'gym', at(19))],
    });
    expect(rows.map(r => `${r.label} ${r.kind} ${r.id}`)).toEqual([
      '09:45 event e:Standup', '10:00 task notes', '13:00 task report', '18:00 approval a:m', 'Tmrw task flights', 'Later task loose',
    ]);
    const f = rows.find(r => r.id === 'flights');
    expect(f?.kind === 'task' && f.note).toBe('Not planned today · tomorrow 09:00');
    const r = rows.find(x => x.id === 'report');
    expect(r?.kind === 'task' && r.rank).toBe(2);
  });

  it('shows the next fixed event for context when nothing is planned today', () => {
    const rows = gapRows({ now: NOW, tz: TZ, plans: [[]], tasks: [], shown: [], pending: [], events: [ev('Standup', at(9, 45), 15), ev('Lunch', at(12), 60)] });
    expect(rows.map(r => r.id)).toEqual(['e:Standup']);
  });
});

describe('dayTitle', () => {
  it('names the day in full', () => expect(dayTitle(NOW, TZ)).toBe('Tuesday 20 October'));
});
