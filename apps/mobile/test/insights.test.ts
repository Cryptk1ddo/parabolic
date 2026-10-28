import { describe, expect, it } from 'vitest';
import { MINUTE, fromWall, type FocusSession, type Recommendation, type Task } from '@parabolic/shared';
import { against, dayStats, insightRings, readinessReason } from '../src/state/insights';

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
