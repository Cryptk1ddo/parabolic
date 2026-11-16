import { describe, expect, it } from 'vitest';
import { BENCH_WORLDS, demoWorld, largeWorld } from '@parabolic/fixtures';
import { MINUTE, addDays, atMinuteOfDay, type FixedEvent, type Task } from '@parabolic/shared';
import { constantCapacity, dailyBudget, planDays, scoreBounds, scoreTask, unblocksIndex } from '../src';
import { REF, inputFor, rng } from './helpers';
import { planDaysReference } from './plan-reference';

describe('the day planner gives the same plan as the reference planner', () => {
  for (const { name, copies } of BENCH_WORLDS) {
    it(`on the ${name} world, with and without a daily budget`, () => {
      const input = inputFor(largeWorld(REF, copies));
      const budgetMin = dailyBudget(input.capacity.at(input.now).readiness);
      const days = copies > 10 ? 3 : 8; // the reference planner is slow on the extreme world
      expect(planDays(input, days, { budgetMin })).toEqual(planDaysReference(input, days, { budgetMin }));
      expect(planDays(input, days)).toEqual(planDaysReference(input, days));
    });
  }

  it('on 200 generated worlds with approved times, snoozes, in-progress work, extra dependencies and repeated ids', () => {
    const zones = ['Europe/Rome', 'America/New_York', 'Asia/Tokyo', 'Australia/Sydney'];
    const refs = [REF, Date.UTC(2026, 9, 25, 10), Date.UTC(2026, 2, 29, 10), Date.UTC(2026, 10, 1, 15)];
    for (let i = 0; i < 200; i++) {
      const r = rng(i + 1000);
      const tz = zones[i % zones.length]!;
      const clock = `${String(7 + Math.floor(r() * 11)).padStart(2, '0')}:${r() < 0.5 ? '05' : '35'}`;
      const base = i % 5 === 0 ? largeWorld(refs[i % refs.length]!, 3, { timeZone: tz, clock }) : demoWorld(refs[i % refs.length]!, { timeZone: tz, clock });
      const events: FixedEvent[] = [];
      for (let d = 0; d < 3; d++) {
        const day = d ? addDays(base.day0, d, tz) : base.day0;
        for (let k = Math.floor(r() * 6); k > 0; k--) {
          const start = atMinuteOfDay(day, 7 * 60 + Math.floor(r() * 15 * 12) * 5, tz);
          events.push({ id: `g${i}-${d}-${k}`, title: `Event ${k}`, start, end: start + (15 + Math.floor(r() * 12) * 10) * MINUTE, source: 'device_calendar', kind: r() < 0.6 ? 'meeting' : 'personal' });
        }
      }
      const ids = base.tasks.map(t => t.id);
      const pick = () => ids[Math.floor(r() * ids.length)]!;
      const tasks: Task[] = base.tasks.map(t => {
        const x = r();
        return {
          ...t,
          estimateMin: 10 + Math.floor(r() * 10) * 10,
          status: x < 0.08 ? 'in_progress' : t.status,
          scheduledAt: x > 0.9 ? atMinuteOfDay(addDays(base.day0, Math.floor(r() * 3), tz), 8 * 60 + Math.floor(r() * 120) * 5, tz) : undefined,
          snoozedUntil: x > 0.8 && x <= 0.9 ? base.now + Math.floor(r() * 30) * 60 * MINUTE : undefined,
          // Unknown ids, self-references and repeats must behave as they always did.
          dependsOn: x > 0.6 && x <= 0.7 ? [...t.dependsOn, pick(), pick(), 'missing', t.id] : t.dependsOn,
        };
      });
      // A repeated id is invalid data, but the planner must not start treating it differently.
      if (i % 7 === 0) tasks.push({ ...tasks[2]!, importance: 99 }, { ...tasks[5]!, estimateMin: 20 });
      const input = inputFor({ ...base, events, tasks }, { lastProjectId: r() < 0.3 ? undefined : 'polymath' });
      const opts = r() < 0.5 ? { budgetMin: 60 + Math.floor(r() * 8) * 45 } : {};
      expect(planDays(input, 3, opts), `world ${i}`).toEqual(planDaysReference(input, 3, opts));
    }
  });
});

describe('score bounds', () => {
  it('always contain the exact score, across capacities, windows and every task of the heavy world', () => {
    const w = largeWorld(REF, 10);
    const open = w.tasks.filter(t => t.status !== 'done');
    const unblocksOf = unblocksIndex(open);
    const r = rng(42);
    let exact = 0, total = 0;
    for (let k = 0; k < 40; k++) {
      const ctx = {
        now: w.now + Math.floor(r() * 96) * 30 * MINUTE, windowMin: 5 + Math.floor(r() * 40) * 5, capacity: constantCapacity(Math.floor(r() * 101)).at(w.now),
        lastProjectId: r() < 0.3 ? undefined : open[Math.floor(r() * open.length)]!.projectId, openTasks: open, unblocksOf,
      };
      for (const t of open) {
        const { min, max } = scoreBounds(t, ctx);
        const { score } = scoreTask(t, ctx);
        expect(score).toBeGreaterThanOrEqual(min);
        expect(score).toBeLessThanOrEqual(max);
        expect(max - min).toBeLessThanOrEqual(1);
        total++;
        if (min === max) exact++;
      }
    }
    expect(exact / total).toBeGreaterThan(0.8); // the bounds are only useful if they are usually tight
  });

  it('gives the same unblocked tasks from the index as from a scan', () => {
    const w = largeWorld(REF, 3);
    const open = w.tasks.filter(t => t.status !== 'done');
    const ctx = { now: w.now, windowMin: 60, capacity: constantCapacity(60).at(w.now), openTasks: open };
    for (const t of open) expect(scoreTask(t, { ...ctx, unblocksOf: unblocksIndex(open) })).toEqual(scoreTask(t, ctx));
  });
});
