import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, fromWall } from '@parabolic/shared';
import { createCapacityModel, dailyBudget, energyCurve, lowCapacityAdjustments, planDays, rankNow, type EngineInput } from '@parabolic/scheduler';
import { buildActivity } from '../src/state/activity';
import { dayStats, estimateOver } from '../src/state/insights';
import { dueAndWaiting } from '../src/state/vertical-home';

const TZ = 'Europe/Rome';
const NOW = fromWall(2026, 11, 2, 9, 15, TZ);
const settings = { ...DEFAULT_SETTINGS, timeZone: TZ, adaptToHealth: false };
const input: EngineInput = {
  now: NOW, settings, tasks: [], events: [],
  capacity: createCapacityModel({ samples: [], reports: [], events: [], settings, asOf: NOW }),
  projectName: () => undefined,
};

describe('a first launch with nothing in it', () => {
  it('ranks and plans nothing, and proposes nothing', () => {
    expect(rankNow(input).ranked).toEqual([]);
    expect(planDays(input, 2).flat().filter(b => b.taskId != null)).toEqual([]);
    expect(lowCapacityAdjustments(input)).toEqual([]);
  });

  it('still has a neutral capacity, low confidence, and a day shape', () => {
    const c = input.capacity.at(NOW);
    expect(c.confidence).toBe('low');
    expect(c.missing).toContain('energy check-in');
    expect(energyCurve(input.capacity, NOW, TZ).points.length).toBeGreaterThan(0);
    expect(dailyBudget(c.readiness)).toBeGreaterThan(0);
  });

  it('shows only the check-in prompt on Home, and empty stats', () => {
    expect(buildActivity({ now: NOW, tz: TZ, tasks: [], sessions: [], recs: [], pending: [], events: [], reports: [] }).map(i => i.kind)).toEqual(['checkin']);
    expect(dayStats({ day: NOW, tz: TZ, tasks: [], sessions: [], recs: [] })).toBeDefined();
    expect(estimateOver({ now: NOW, tz: TZ, tasks: [], sessions: [], days: 14, max: 3 })).toEqual({ avgOverPlan: null, sessions: 0, byKind: [], rows: [] });
    expect(dueAndWaiting({ now: NOW, tz: TZ, tasks: [], handoffs: [] })).toEqual({ due: [], waiting: [] });
  });
});
