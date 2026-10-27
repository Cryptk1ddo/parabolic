import { describe, expect, it } from 'vitest';
import { MINUTE, fromWall, type FocusSession, type Recommendation, type Task } from '@parabolic/shared';
import { against, dayStats } from '../src/state/insights';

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
