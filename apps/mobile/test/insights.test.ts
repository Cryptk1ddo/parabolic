import { describe, expect, it } from 'vitest';
import { MINUTE, fromWall, type FocusSession, type Recommendation, type Task } from '@parabolic/shared';
import { against, dayStats, doneOn, estimateOver, suggestionsOn, insightRings, detailSentence, readinessReason, seriesFacts, sourceName, timeToStart, usualRange } from '../src/state/insights';

const TZ = 'Europe/Rome';
const DAY = fromWall(2026, 10, 20, 12, 0, TZ);
const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: id, projectId: 'p', importance: 50, urgency: 50, estimateMin: 30, baseEstimateMin: 30, demand: 'medium', kind: 'deep',
  dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: DAY, updatedAt: DAY, ...extra,
});
const ses = (id: string, active: number, planned: number, at = DAY): FocusSession => ({ id, taskId: 'a', startedAt: at, endedAt: at + active * MINUTE, plannedMin: active, activeMin: active, interruptions: 0, outcome: 'done' } as FocusSession & { plannedMin: number });
const rec = (id: string, decision: Recommendation['decision'], at = DAY): Recommendation => ({ id, taskId: 'a', decision, decidedAt: at } as Recommendation);

describe('dayStats', () => {
  it('counts completed and high-value tasks on that day only', () => {
    const tasks = [task('a', { status: 'done', completedAt: DAY, importance: 80 }), task('b', { status: 'done', completedAt: DAY }), task('c', { status: 'done', completedAt: DAY - 30 * 60 * MINUTE })];
    expect(dayStats({ day: DAY, tz: TZ, tasks, sessions: [], recs: [] })).toMatchObject({ completed: 2, highValue: 1 });
  });

  it('sums focus against plan and averages the overrun, ignoring the seed session', () => {
    const sessions = [{ ...ses('s1', 45, 40), plannedMin: 40 }, { ...ses('s2', 12, 10), plannedMin: 10 }, { ...ses('seed-session', 55, 50), plannedMin: 50 }] as FocusSession[];
    const s = dayStats({ day: DAY, tz: TZ, tasks: [], sessions, recs: [] });
    expect(s).toMatchObject({ focusMin: 57, plannedMin: 50, avgOverPlan: 4 });
    expect(dayStats({ day: DAY, tz: TZ, tasks: [], sessions: [], recs: [] }).avgOverPlan).toBeNull();
  });

  it('computes how many suggestions were accepted among those decided', () => {
    const recs = [rec('1', 'approved'), rec('2', 'approved'), rec('3', 'dismissed'), rec('4', 'undone'), rec('5', undefined)];
    expect(dayStats({ day: DAY, tz: TZ, tasks: [], sessions: [], recs })).toMatchObject({ accepted: 2, decided: 3 });
  });
});

describe('against', () => {
  it('says nothing without a baseline or a reading', () => {
    expect(against(undefined, 400)).toBeNull();
    expect(against(400, undefined)).toBeNull();
  });

  it('places the reading against the personal baseline with a neutral word', () => {
    expect(against(430, 430)!.pos).toBeCloseTo(0.5, 5);
    expect(against(430, 430)!.word).toBe('within');
    expect(against(520, 430)!.word).toBe('above');
    expect(against(330, 430)!.word).toBe('below');
    expect(against(2000, 430)!.pos).toBe(1);
    expect(against(1, 430)!.pos).toBe(0);
  });
});

describe('insightRings', () => {
  const base = { capacity: { value: 75, label: 'Strong', recovery: 80 as number | null }, sleepMin: 432, sleepAgainst: 'within' as const, nights: 9, needed: 5, focusMin: 130, plannedMin: 180, adapt: true, isToday: true };

  it('draws all three rings from today\'s readings', () => {
    const [r, f, s] = insightRings(base);
    expect(r).toMatchObject({ value: '75', fraction: 0.75, caption: 'Strong' });
    expect(f).toMatchObject({ value: '2h 10m', caption: 'of 3h planned' });
    expect(f!.fraction).toBeCloseTo(130 / 180);
    expect(s).toMatchObject({ value: '7h 12m', caption: 'In your range' });
  });

  it('leaves unknown readiness and rest empty instead of drawing them as low', () => {
    const [r, , s] = insightRings({ ...base, capacity: { ...base.capacity, recovery: null }, sleepMin: undefined, nights: 2 });
    expect(r).toMatchObject({ value: '–', fraction: null, caption: 'Learning, 2 of 5 nights' });
    expect(s).toMatchObject({ value: '–', fraction: null, caption: 'No sleep data yet' });
  });

  it('says why when health signals are off or the day is not today', () => {
    expect(insightRings({ ...base, adapt: false })[0]!.caption).toBe('Health signals off');
    expect(insightRings({ ...base, isToday: false })[2]).toMatchObject({ fraction: null, caption: 'Today only' });
  });

  it('caps the focus ring at full and shows nothing planned as empty', () => {
    expect(insightRings({ ...base, focusMin: 240 })[1]!.fraction).toBe(1);
    expect(insightRings({ ...base, focusMin: 0, plannedMin: 0 })[1]).toMatchObject({ fraction: 0, caption: 'Nothing planned' });
  });
});

describe('readinessReason', () => {
  const base = { value: 75, known: true, adapt: true, isToday: true, nights: 9, needed: 5, sleep: 'within' as const, hrv: 'within' as const, rhr: 'within' as const };
  const text = (p: ReturnType<typeof readinessReason>) => p.map(x => x.text).join('');

  it('explains a known score from the user\'s own baseline', () => {
    expect(text(readinessReason(base))).toBe('Readiness is high because you slept in your usual range and your heart rate is steady.');
    expect(text(readinessReason({ ...base, value: 40, sleep: 'below', rhr: 'above' }))).toBe('Readiness is low because you slept less than usual and your resting heart rate is above your usual.');
  });

  it('calls missing data unknown, never poor', () => {
    expect(text(readinessReason({ ...base, known: false, nights: 2 }))).toContain('not poor, just unknown');
    expect(text(readinessReason({ ...base, known: false, nights: 7 }))).toContain('no sleep reading for today');
    expect(text(readinessReason({ ...base, adapt: false }))).toContain('Health signals are off');
  });
});

describe('usualRange and seriesFacts', () => {
  const nights = [420, 440, 460, 400, 450, 430, 470, 445, 435, 455, 425, 465, 440, 432];

  it('needs enough earlier readings before it claims a range', () => {
    expect(usualRange([430, 440, 450, 460, undefined, 432], 5)).toBeNull();
    const r = usualRange(nights, 5)!;
    expect(r.lo).toBeGreaterThan(400);
    expect(r.hi).toBeLessThan(470);
    expect(r.lo).toBeLessThan(r.hi);
  });

  it('places the latest reading against the range without judging gaps', () => {
    expect(seriesFacts(nights, 5)).toMatchObject({ latest: 432, where: 'within', lowest: { index: 3, value: 400 } });
    expect(seriesFacts([...nights.slice(0, -1), 300], 5).where).toBe('below');
    expect(seriesFacts([undefined, undefined, 440], 5)).toMatchObject({ where: null, range: null });
  });

  it('counts the run of days above range and the change over the series', () => {
    const rising = [50, 51, 50, 52, 51, 50, 51, 52, 51, 50, 51, 60, 61, 62];
    const f = seriesFacts(rising, 5);
    expect(f.daysAbove).toBe(3);
    expect(f.change).toBe(12);
  });
});

describe('detailSentence', () => {
  const fmt = (v: number) => `${Math.round(v)} ms`;
  const nights = [48, 50, 49, 53, 46, 50, 48, 45, 51, 49, 52, 47, 49];
  const text = (a: Parameters<typeof detailSentence>[0]) => detailSentence(a).map(x => x.text).join('');

  it('states the range and says nothing about the plan when inside it', () => {
    const facts = seriesFacts([...nights, 48], 5);
    expect(text({ facts, fmt, nights: 14, needed: 5, lowerIsWorse: true })).toMatch(/^Inside your usual range of \d+ ms to \d+ ms, so it did not lower today’s capacity\.$/);
  });

  it('only mentions the effect on suggestions when the reading is on the worse side', () => {
    const low = seriesFacts([...nights, 30], 5);
    expect(text({ facts: low, fmt, nights: 14, needed: 5, lowerIsWorse: true })).toContain('shows why');
    expect(text({ facts: low, fmt, nights: 14, needed: 5, lowerIsWorse: false })).not.toContain('shows why');
  });

  it('says missing or short history plainly', () => {
    expect(text({ facts: seriesFacts([40, undefined], 5), fmt, nights: 1, needed: 5, lowerIsWorse: true })).toContain('No reading for today');
    expect(text({ facts: seriesFacts([40, 41, 42], 5), fmt, nights: 3, needed: 5, lowerIsWorse: true })).toContain('Needs 5 earlier days');
  });
});

describe('doneOn, suggestionsOn, estimateOver', () => {
  const at = (min: number) => DAY + min * MINUTE;

  it('lists the day\'s completed tasks in order with the focus time logged for each', () => {
    const tasks = [task('late', { status: 'done', completedAt: at(90) }), task('early', { status: 'done', completedAt: at(10) }), task('other', { status: 'done', completedAt: DAY - 30 * 60 * MINUTE })];
    const sessions = [{ ...ses('s1', 25, 25, at(0)), taskId: 'early' }] as FocusSession[];
    expect(doneOn({ day: DAY, tz: TZ, tasks, sessions })).toEqual([
      { id: 'early', title: 'early', at: at(10), minutes: 25 },
      { id: 'late', title: 'late', at: at(90), minutes: null },
    ]);
  });

  it('lists decided suggestions with their reasons, declined ones included', () => {
    const tasks = [task('a', { title: 'Draft report' })];
    const recs = [
      { ...rec('1', 'dismissed', at(20)), kind: 'move', proposedStart: at(120), reason: 'You kept it', taskId: 'a' },
      { ...rec('2', 'approved', at(5)), kind: 'start_now', reason: 'Fits your energy', taskId: 'a' },
      { ...rec('3', undefined), kind: 'move', taskId: 'a' },
    ] as Recommendation[];
    const out = suggestionsOn({ day: DAY, tz: TZ, tasks, recs });
    expect(out.map(o => [o.title.startsWith('Start') ? 'start' : 'move', o.accepted, o.reason])).toEqual([['start', true, 'Fits your energy'], ['move', false, 'You kept it']]);
  });

  it('averages the overrun over the window and ranks tasks by how far they differed', () => {
    const tasks = [task('a', { title: 'Write' }), task('b', { title: 'Invoice' })];
    const mk = (id: string, taskId: string, active: number, planned: number, min: number) => ({ ...ses(id, active, planned, at(min)), taskId, plannedMin: planned }) as FocusSession;
    const sessions = [mk('s1', 'a', 55, 45, 0), mk('s2', 'b', 10, 10, 5), mk('old', 'a', 99, 10, -30 * 24 * 60)];
    const r = estimateOver({ now: at(600), tz: TZ, tasks, sessions, days: 14, max: 3 });
    expect(r.avgOverPlan).toBe(5);
    expect(r.rows.map(x => [x.title, x.diff])).toEqual([['Write', 10], ['Invoice', 0]]);
    expect(r.sessions).toBe(2);
    expect(estimateOver({ now: at(600), tz: TZ, tasks, sessions: [], days: 14, max: 3 })).toEqual({ avgOverPlan: null, sessions: 0, byKind: [], rows: [] });
  });

  it('breaks accuracy down by kind of work, and says when a kind has too few sessions', () => {
    const tasks = [task('d', { kind: 'deep' }), task('m', { kind: 'admin' })];
    const mk = (id: string, taskId: string, active: number, planned: number, min: number) => ({ ...ses(id, active, planned, at(min)), taskId, plannedMin: planned }) as FocusSession;
    const sessions = [mk('1', 'd', 60, 45, 0), mk('2', 'd', 50, 45, 60), mk('3', 'd', 40, 45, 120), mk('4', 'm', 20, 15, 180)];
    const r = estimateOver({ now: at(600), tz: TZ, tasks, sessions, days: 14, max: 3 });
    expect(r.byKind).toEqual([{ kind: 'deep', sessions: 3, avgOverPlan: 5 }, { kind: 'admin', sessions: 1, avgOverPlan: null }]);
  });
});

describe('health sources', () => {
  it('are named by their app', () => {
    expect(sourceName('health_connect:com.ouraring.oura')).toBe('Oura');
    expect(sourceName('health_connect:com.sec.android.app.shealth')).toBe('Samsung Health');
    expect(sourceName('health_connect:com.example.newwatch')).toBe('com.example.newwatch');
    expect(sourceName('demo')).toBe('Demo data');
  });
});

describe('time to start', () => {
  const NOW_ = DAY + 20 * 60 * MINUTE;
  const s = (id: string, startedMin: number, plannedMin?: number) => ({
    ...ses(id, 25, 25, DAY + startedMin * MINUTE), ...(plannedMin != null ? { plannedStart: DAY + plannedMin * MINUTE } : {}),
  }) as FocusSession;

  it('counts only start times the person set, and takes the median', () => {
    const sessions = [s('a', 9 * 60 + 2, 9 * 60), s('b', 11 * 60 + 40, 11 * 60), s('c', 14 * 60 + 8, 14 * 60), s('free', 16 * 60)];
    expect(timeToStart({ now: NOW_, tz: TZ, sessions, days: 14 })).toEqual({ sessions: 3, medianMin: 8, onTime: 1 });
  });

  it('reads early starts as negative, and says too few under three', () => {
    expect(timeToStart({ now: NOW_, tz: TZ, sessions: [s('a', 9 * 60 - 10, 9 * 60), s('b', 10 * 60 - 4, 10 * 60)], days: 14 }))
      .toEqual({ sessions: 2, medianMin: null, onTime: 1 });
    expect(timeToStart({ now: NOW_, tz: TZ, sessions: [s('a', 9 * 60 - 10, 9 * 60), s('b', 10 * 60 - 6, 10 * 60), s('c', 11 * 60, 11 * 60)], days: 14 }).medianMin).toBe(-6);
  });
});
