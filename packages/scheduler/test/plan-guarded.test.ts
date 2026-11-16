/**
 * Deadline-guarded planner prototype (PAR-153), compared with `planDays` on the plan quality measures (PAR-152).
 * `npm run scenarios` prints the comparison.
 */
import { describe, expect, it } from 'vitest';
import { BENCH_WORLDS, RANKING_SCENARIOS, buildWorld, demoWorld, largeWorld, type ScenarioWorld, type TaskSpec, type WorldSpec } from '@parabolic/fixtures';
import { HOUR, MINUTE, type Task } from '@parabolic/shared';
import { createCapacityModel, dailyBudget, isDisjoint, planDays, type CapacityModel, type EngineInput, type PlanBlock } from '../src';
import { REF, inputFor } from './helpers';
import { planDaysGuarded, planGuarded } from './plan-guarded';
import { formatQuality, planQuality, type PlanQuality } from './plan-quality';

const HORIZON = 8;
const DAY: WorldSpec = { date: '2026-10-20', clock: '09:00' };
const flat = (value: number): CapacityModel => ({ at: () => ({ value }) as ReturnType<CapacityModel['at']> });
const t = (id: string, minutes: number, extra: Partial<TaskSpec> = {}): TaskSpec => ({ id, minutes, demand: 'medium', ...extra });

function inputOf(w: ScenarioWorld, capacity?: CapacityModel): EngineInput {
  return {
    now: w.now, settings: w.settings, tasks: w.tasks, events: w.events,
    capacity: capacity ?? createCapacityModel({ samples: w.samples, reports: w.reports, events: w.events, settings: w.settings, asOf: w.now }),
  };
}
const budgetOf = (input: EngineInput) => dailyBudget(input.capacity.at(input.now).readiness);
const taskBlocks = (plan: PlanBlock[][]) => plan.flat().filter(b => b.type === 'task');
const blockFor = (plan: PlanBlock[][], id: string) => taskBlocks(plan).find(b => b.taskId === id);

/** The fixture worlds the report is made from. */
function worlds(): { name: string; input: EngineInput }[] {
  const out = RANKING_SCENARIOS.filter(s => (s.world.tasks?.length ?? 0) > 0).map(s => ({ name: s.name, input: inputOf(buildWorld(s.world)) }));
  for (const { name, copies } of BENCH_WORLDS) {
    out.push({ name: `${name} world`, input: inputOf(largeWorld(REF, copies)) });
    out.push({ name: `${name} world, short sleep`, input: inputOf(largeWorld(REF, copies, { scenario: 'short_sleep', clock: '08:40' })) });
  }
  return out;
}

describe('the guarded planner with the guard off', () => {
  it('gives the same plan as the day planner on every fixture world', () => {
    for (const { name, input } of worlds()) {
      const budgetMin = budgetOf(input);
      expect(planDaysGuarded(input, HORIZON, { budgetMin, guard: false }), name).toEqual(planDays(input, HORIZON, { budgetMin }));
    }
    const demo = inputFor(demoWorld(REF));
    expect(planDaysGuarded(demo, HORIZON, { guard: false })).toEqual(planDays(demo, HORIZON));
  });
});

describe('the guarded planner', () => {
  /** Due at 05:00 tomorrow, before the working day: it has to be done today. */
  const dueEarlyTomorrow = (w: ScenarioWorld, id: string): Task[] => w.tasks.map(x => (x.id === id ? { ...x, deadline: w.now + 20 * HOUR } : x));

  it('places a task that must be done today before a more important one that can wait', () => {
    const w = buildWorld({ ...DAY, tasks: [t('big', 90, { importance: 95 }), t('due', 60, { importance: 10 })] });
    const input = { ...inputOf(w, flat(70)), tasks: dueEarlyTomorrow(w, 'due') };
    const deadline = w.now + 20 * HOUR;

    const greedy = planDays(input, 2, { budgetMin: 120 });
    expect(blockFor(greedy, 'big')?.start).toBeLessThan(deadline);
    expect((blockFor(greedy, 'due')?.end ?? Infinity) > deadline).toBe(true);

    const { plan, notes } = planGuarded(input, 2, { budgetMin: 120 });
    expect(blockFor(plan, 'due')?.end).toBeLessThanOrEqual(deadline);
    expect(blockFor(plan, 'big')).toBeDefined();
    expect(notes).toEqual([expect.objectContaining({ taskId: 'due', insteadOf: 'big', protects: 'due' })]);
    expect(notes[0]?.reason).toMatch(/deadline/);
  });

  it('leaves the plan alone when every deadline has room to spare', () => {
    const w = buildWorld({ ...DAY, tasks: [t('big', 90, { importance: 95 }), t('due', 60, { importance: 10 })] });
    const input = { ...inputOf(w, flat(70)), tasks: dueEarlyTomorrow(w, 'due') };
    const { plan, notes } = planGuarded(input, 2, { budgetMin: 300 });
    expect(plan).toEqual(planDays(input, 2, { budgetMin: 300 }));
    expect(notes).toEqual([]);
  });

  it('brings forward the task that a deadline waits on', () => {
    const w = buildWorld({ ...DAY, tasks: [t('big', 90, { importance: 95 }), t('prep', 60, { importance: 10 }), t('due', 30, { importance: 10, dependsOn: ['prep'] })] });
    const input = { ...inputOf(w, flat(70)), tasks: dueEarlyTomorrow(w, 'due') };
    const deadline = w.now + 20 * HOUR;

    expect((blockFor(planDays(input, 2, { budgetMin: 120 }), 'due')?.end ?? Infinity) > deadline).toBe(true);
    const { plan } = planGuarded(input, 2, { budgetMin: 120 });
    const prep = blockFor(plan, 'prep');
    const due = blockFor(plan, 'due');
    expect(prep && due && prep.end <= due.start && due.end <= deadline).toBe(true);
  });

  it('does not chase a deadline that can no longer be met', () => {
    // 90 minutes of work due in 30: no order saves it, so the score decides as before.
    const w = buildWorld({ ...DAY, tasks: [t('big', 60, { importance: 95 }), t('lost', 90, { importance: 10 })] });
    const tasks = w.tasks.map((x): Task => (x.id === 'lost' ? { ...x, deadline: w.now + 30 * MINUTE } : x));
    const input = { ...inputOf(w, flat(70)), tasks };
    const { plan, notes } = planGuarded(input, 2, { budgetMin: 300 });
    expect(plan).toEqual(planDays(input, 2, { budgetMin: 300 }));
    expect(notes).toEqual([]);
  });

  it('keeps every guarantee of the day planner on every fixture world', () => {
    for (const { name, input } of worlds()) {
      const budgetMin = budgetOf(input);
      const plan = planDaysGuarded(input, HORIZON, { budgetMin });
      const byId = new Map(input.tasks.map(x => [x.id, x]));
      const blocks = taskBlocks(plan);

      // Fixed events are where they were, and nothing overlaps them or anything else (rule 3).
      for (const e of input.events) {
        const b = plan.flat().find(x => x.eventId === e.id);
        if (b) expect([b.start, b.end], name).toEqual([e.start, e.end]);
      }
      for (const day of plan) expect(isDisjoint(day.filter(b => b.type !== 'open')), name).toBe(true);

      // Approved times are the person's: the same blocks as the day planner gives.
      const approved = (p: PlanBlock[][]) => taskBlocks(p).filter(b => b.approved);
      expect(approved(plan), name).toEqual(approved(planDays(input, HORIZON, { budgetMin })));

      // Each task once, after what it waits on, and inside the day's budget.
      expect(new Set(blocks.map(b => b.taskId)).size, name).toBe(blocks.length);
      const startOf = new Map(blocks.map(b => [b.taskId, b.start]));
      for (const b of blocks) {
        if (b.approved) continue;
        for (const dep of byId.get(b.taskId ?? '')?.dependsOn ?? []) {
          const blocker = byId.get(dep);
          if (blocker && (blocker.status === 'todo' || blocker.status === 'in_progress')) expect(startOf.get(dep) ?? Infinity, name).toBeLessThan(b.start);
        }
      }
      for (const day of plan) {
        const used = day.filter(b => b.type === 'task' && !b.approved).reduce((s, b) => s + (b.end - b.start) / MINUTE, 0);
        expect(used, name).toBeLessThanOrEqual(budgetMin);
      }
    }
  });

  it('gives a reason for every placement it changed, and none when the plan is the same', () => {
    for (const { name, input } of worlds()) {
      const budgetMin = budgetOf(input);
      const { plan, notes } = planGuarded(input, HORIZON, { budgetMin });
      const same = JSON.stringify(plan) === JSON.stringify(planDays(input, HORIZON, { budgetMin }));
      expect(notes.length === 0, name).toBe(same);
      for (const n of notes) {
        expect(n.reason.length, name).toBeGreaterThan(0);
        expect(blockFor(plan, n.taskId), name).toBeDefined();
      }
    }
  });
});

/* ---------- The comparison ---------- */

export function guardedReport(): { name: string; q: PlanQuality }[] {
  const rows: { name: string; q: PlanQuality }[] = [];
  for (const { name, input } of worlds()) {
    if (!BENCH_WORLDS.some(b => name.startsWith(b.name))) continue; // the small scenarios plan the same either way
    const budgetMin = budgetOf(input);
    rows.push({ name: `${name}: day planner`, q: planQuality(input, planDays(input, HORIZON, { budgetMin }), budgetMin) });
    rows.push({ name: `${name}: guarded`, q: planQuality(input, planDaysGuarded(input, HORIZON, { budgetMin }), budgetMin) });
  }
  return rows;
}

describe('the guarded planner against the day planner', () => {
  const rows = guardedReport();

  it('is the same every time', () => {
    expect(guardedReport()).toEqual(rows);
  });

  it('misses no more deadlines on any fixture world, and never fewer than the floor', () => {
    for (let i = 0; i < rows.length; i += 2) {
      const greedy = rows[i]!.q; // rows come in pairs: day planner, then guarded
      const guarded = rows[i + 1]!.q;
      expect(guarded.deadlinesMissed, rows[i + 1]!.name).toBeLessThanOrEqual(greedy.deadlinesMissed);
      expect(guarded.deadlinesMissed, rows[i + 1]!.name).toBeGreaterThanOrEqual(guarded.deadlinesFloor);
    }
  });

  it('meets the deadline the day planner misses in the demo world after a short night', () => {
    const [greedy, guarded] = rows.filter(r => r.name.startsWith('demo world, short sleep')).map(r => r.q);
    expect(greedy?.deadlinesMissed).toBe(1);
    expect(guarded?.deadlinesMissed).toBe(0);
  });

  it('prints the comparison for `npm run scenarios`', () => {
    const text = formatQuality(rows, false); // a total over two planners would mean nothing
    expect(text.split('\n')).toHaveLength(rows.length + 1);
    if (process.env.SCENARIO_REPORT) console.log(`\nDay planner and guarded planner (PAR-153 prototype) · ${HORIZON} days · budget from readiness · minutes\n${text}\n`);
  });
});
