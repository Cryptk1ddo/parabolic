/**
 * Plan quality measures (PAR-152). `npm run scenarios` prints the table; here the measures are checked on
 * small hand-made plans, and the report is checked to be the same every time.
 */
import { describe, expect, it } from 'vitest';
import { BENCH_WORLDS, RANKING_SCENARIOS, buildWorld, largeWorld, timeAt, type ScenarioWorld, type TaskSpec, type WorldSpec } from '@parabolic/fixtures';
import { MINUTE, type Task } from '@parabolic/shared';
import { createCapacityModel, dailyBudget, planDays, type CapacityModel, type EngineInput, type PlanBlock } from '../src';
import { REF } from './helpers';
import { formatQuality, planQuality, totalQuality, type PlanQuality } from './plan-quality';

const DAY: WorldSpec = { date: '2026-10-20', clock: '09:00' };
const spec = (tasks: TaskSpec[]): WorldSpec => ({ ...DAY, tasks });
const flat = (value: number): CapacityModel => ({ at: () => ({ value }) as ReturnType<CapacityModel['at']> });

function inputOf(w: ScenarioWorld, capacity?: CapacityModel): EngineInput {
  return {
    now: w.now, settings: w.settings, tasks: w.tasks, events: w.events,
    capacity: capacity ?? createCapacityModel({ samples: w.samples, reports: w.reports, events: w.events, settings: w.settings, asOf: w.now }),
  };
}
const block = (taskId: string, at: string, min: number, approved?: boolean): PlanBlock =>
  ({ id: `task:${taskId}`, type: 'task', start: timeAt(DAY, at), end: timeAt(DAY, at) + min * MINUTE, title: taskId, taskId, approved });
const t = (id: string, minutes: number, extra: Partial<TaskSpec> = {}): TaskSpec => ({ id, minutes, demand: 'medium', ...extra });

describe('plan quality measures', () => {
  it('counts a deadline as missed when the task ends after it or is not placed', () => {
    const w = buildWorld(spec([t('met', 30, { due: '12:00' }), t('late', 30, { due: '10:00' }), t('absent', 30, { due: '15:00' }), t('free', 30)]));
    const q = planQuality(inputOf(w, flat(70)), [[block('met', '09:00', 30), block('late', '09:45', 30), block('free', '11:00', 30)]]);
    expect(q).toMatchObject({ open: 4, placed: 3, deadlines: 3, deadlinesMissed: 2, overdue: 0 });
  });

  it('counts a block that ends exactly at the deadline as met', () => {
    const w = buildWorld(spec([t('a', 30, { due: '09:30' })]));
    expect(planQuality(inputOf(w, flat(70)), [[block('a', '09:00', 30)]]).deadlinesMissed).toBe(0);
  });

  it('keeps deadlines that had already passed apart, and ignores those beyond the plan', () => {
    const w = buildWorld(spec([t('old', 30, { due: '08:00' }), t('far', 30)]));
    const far = w.tasks.map((x): Task => (x.id === 'far' ? { ...x, deadline: w.now + 3 * 24 * 60 * MINUTE } : x));
    const q = planQuality({ ...inputOf(w, flat(70)), tasks: far }, [[]]);
    expect(q).toMatchObject({ deadlines: 0, deadlinesMissed: 0, overdue: 1 });
  });

  it('gives the fewest deadlines any planner could miss under the same budget', () => {
    // 120 minutes of budget today; three 60-minute tasks due today: one must be late whatever the order.
    const w = buildWorld(spec([t('a', 60, { due: '18:00' }), t('b', 60, { due: '19:00' }), t('c', 60, { due: '20:00' })]));
    const input = inputOf(w, flat(70));
    const none = planQuality(input, [[]], 120);
    expect(none).toMatchObject({ deadlines: 3, deadlinesMissed: 3, deadlinesFloor: 1 });
    expect(planQuality(input, [[]], 180).deadlinesFloor).toBe(0);
    expect(planQuality(input, [[]]).deadlinesFloor).toBe(0);
  });

  it('counts an approved time that ends late in the floor: no planner may move it', () => {
    const w = buildWorld(spec([t('a', 60, { due: '10:00', scheduledAt: '09:30' })]));
    expect(planQuality(inputOf(w, flat(70)), [[block('a', '09:30', 60, true)]], 300)).toMatchObject({ deadlinesMissed: 1, deadlinesFloor: 1 });
  });

  it('counts demanding minutes placed below the low-capacity threshold, by capacity at the start of the block', () => {
    const w = buildWorld(spec([t('deep', 60, { demand: 'high' }), t('deep2', 30, { demand: 'high' }), t('light', 30, { demand: 'low' })]));
    const morning = timeAt(DAY, '12:00');
    const capacity: CapacityModel = { at: at => ({ value: at < morning ? 80 : 30 }) as ReturnType<CapacityModel['at']> };
    const q = planQuality(inputOf(w, capacity), [[block('deep', '09:00', 60), block('deep2', '13:00', 30), block('light', '14:00', 30)]]);
    expect(q).toMatchObject({ highDemandMin: 90, highDemandLowCapacityMin: 30 });
    expect(q.highDemandMeanCapacity).toBeCloseTo((80 * 60 + 30 * 30) / 90, 1);
  });

  it('leaves times the person approved out of the demanding-work and budget measures', () => {
    const w = buildWorld(spec([t('deep', 60, { demand: 'high', scheduledAt: '13:00' })]));
    const q = planQuality(inputOf(w, flat(30)), [[block('deep', '13:00', 60, true)]], 120);
    expect(q).toMatchObject({ placed: 1, highDemandMin: 0, highDemandLowCapacityMin: 0, highDemandMeanCapacity: null, unusedBudgetMin: 0 });
  });

  it('counts a change of project between consecutive tasks in a day, and not across days', () => {
    const w = buildWorld(spec([t('a', 30), t('b', 30), t('c', 30), t('d', 30)]));
    const project: Record<string, string> = { a: 'one', b: 'two', c: 'two', d: 'one' };
    const tasks = w.tasks.map(x => ({ ...x, projectId: project[x.id] ?? x.projectId }));
    const q = planQuality({ ...inputOf(w, flat(70)), tasks }, [[block('a', '09:00', 30), block('b', '09:30', 30), block('c', '10:00', 30)], [block('d', '09:00', 30)]]);
    expect(q.contextSwitches).toBe(1);
  });

  it('counts budget as unused only while work is still waiting', () => {
    const w = buildWorld(spec([t('a', 30), t('b', 30), t('c', 45)]));
    const input = inputOf(w, flat(70));
    // Day one uses 30 of 120 with 75 minutes waiting: 75 unused. Day two places the rest: nothing waits, nothing unused.
    expect(planQuality(input, [[block('a', '09:00', 30)], [block('b', '09:00', 30), block('c', '10:00', 45)]], 120).unusedBudgetMin).toBe(75);
    expect(planQuality(input, [[block('a', '09:00', 30), block('b', '09:30', 30), block('c', '10:00', 45)]], 120).unusedBudgetMin).toBe(0);
    expect(planQuality(input, [[block('a', '09:00', 30)]]).unusedBudgetMin).toBe(0);
  });

  it('adds plans up, weighting the mean capacity by demanding minutes', () => {
    const base: PlanQuality = { days: 1, open: 2, placed: 2, deadlines: 1, deadlinesMissed: 0, deadlinesFloor: 0, overdue: 0, highDemandMin: 60, highDemandLowCapacityMin: 0, highDemandMeanCapacity: 80, contextSwitches: 1, unusedBudgetMin: 10 };
    const total = totalQuality([base, { ...base, deadlinesMissed: 1, highDemandMin: 30, highDemandMeanCapacity: 50 }, { ...base, highDemandMin: 0, highDemandMeanCapacity: null }]);
    expect(total).toMatchObject({ days: 3, open: 6, deadlines: 3, deadlinesMissed: 1, highDemandMin: 90, highDemandMeanCapacity: 70, contextSwitches: 3, unusedBudgetMin: 30 });
  });
});

/* ---------- The report ---------- */

/** The app plans this many days ahead. */
const HORIZON = 8;

function measured(w: ScenarioWorld): PlanQuality {
  const input = inputOf(w);
  const budgetMin = dailyBudget(input.capacity.at(input.now).readiness);
  return planQuality(input, planDays(input, HORIZON, { budgetMin }), budgetMin);
}

export function qualityReport(): { name: string; q: PlanQuality }[] {
  const rows = RANKING_SCENARIOS.filter(s => (s.world.tasks?.length ?? 0) > 0).map(s => ({ name: s.name, q: measured(buildWorld(s.world)) }));
  for (const { name, copies } of BENCH_WORLDS) {
    rows.push({ name: `${name} world`, q: measured(largeWorld(REF, copies)) });
    rows.push({ name: `${name} world, short sleep`, q: measured(largeWorld(REF, copies, { scenario: 'short_sleep', clock: '08:40' })) });
  }
  return rows;
}

describe('plan quality report', () => {
  const rows = qualityReport();

  it('is the same every time', () => {
    expect(qualityReport()).toEqual(rows);
  });

  it('keeps its counts inside their bounds on every world', () => {
    for (const { name, q } of rows) {
      expect(q.placed, name).toBeLessThanOrEqual(q.open);
      expect(q.deadlinesMissed, name).toBeLessThanOrEqual(q.deadlines);
      expect(q.deadlinesFloor, name).toBeLessThanOrEqual(q.deadlinesMissed);
      expect(q.highDemandLowCapacityMin, name).toBeLessThanOrEqual(q.highDemandMin);
      expect(q.unusedBudgetMin, name).toBeGreaterThanOrEqual(0);
    }
  });

  it('prints the table for `npm run scenarios`', () => {
    const text = formatQuality(rows);
    expect(text.split('\n')).toHaveLength(rows.length + 2);
    if (process.env.SCENARIO_REPORT) console.log(`\nPlan quality · ${HORIZON} days · budget from readiness · minutes\n${text}\n`);
  });
});
