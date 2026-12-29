import { describe, expect, it } from 'vitest';
import { MINUTE, addDays, atMinuteOfDay, dayDiff, type FixedEvent, type Task } from '@parabolic/shared';
import { demoWorld } from '@parabolic/fixtures';
import {
  WEIGHTS, constantCapacity, dailyBudget, decide, isDisjoint, lowCapacityAdjustments, overlaps, planDays, proposeMove, rankNow, recommendNow, slotAt, slotsFor,
} from '../src';
import { REF, inputFor, rng, world } from './helpers';

describe('ranking', () => {
  it('weights sum to 100', () => {
    expect(Object.values(WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('puts deep strategic work first on a strong morning', () => {
    const r = rankNow(inputFor(world()));
    expect(r.ranked[0]!.task.id).toBe('s1');
    expect(r.window?.minutes).toBe(65);
    expect(r.window?.until).toBe('Client call: Halden');
    expect(r.ranked[0]!.reason).toMatch(/1h 05m opening before Client call: Halden/);
  });

  it('switches to lighter work after short sleep, with the reason', () => {
    const r = rankNow(inputFor(world({ scenario: 'short_sleep' })));
    const top = r.ranked[0]!;
    expect(top.task.demand).toBe('low');
    expect(top.reason).toMatch(/lighter task|short, light block/);
    // High-demand work is still listed, just not on top.
    expect(r.ranked.some(x => x.task.demand === 'high')).toBe(true);
  });

  it('is deterministic', () => {
    const a = rankNow(inputFor(world()));
    const b = rankNow(inputFor(world()));
    expect(a.ranked.map(x => [x.task.id, x.score, x.reason])).toEqual(b.ranked.map(x => [x.task.id, x.score, x.reason]));
  });

  it('explains every recommendation, and the factors add up to the score', () => {
    for (const scenario of ['typical', 'rested', 'short_sleep', 'no_wearable'] as const) {
      for (const r of rankNow(inputFor(world({ scenario }))).ranked) {
        expect(r.reason.length).toBeGreaterThan(40);
        expect(Math.abs(r.factors.reduce((a, f) => a + f.points, 0) - r.score)).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it('holds back blocked, snoozed and later-scheduled tasks', () => {
    const w = world();
    const tasks = w.tasks.map(t => (t.id === 's2' ? { ...t, snoozedUntil: w.now + 60 * MINUTE } : t));
    const r = rankNow(inputFor(w, { tasks }));
    const ids = r.ranked.map(x => x.task.id);
    expect(ids).not.toContain('s5'); // waits on s1
    expect(ids).not.toContain('s2');
    expect(r.blocked.find(b => b.task.id === 's5')?.blockers.map(b => b.id)).toEqual(['s1']);
    expect(r.deferred.map(d => d.task.id)).toContain('s2');
    expect(ids).not.toContain('l0'); // done
  });

  it('flags low confidence in the reason when nothing is known', () => {
    const w = world({ scenario: 'no_wearable' });
    const r = rankNow(inputFor({ ...w, reports: [] }, { capacity: undefined }));
    expect(r.capacity.confidence).toBe('low');
    expect(r.ranked[0]!.reason).toMatch(/rough estimate/);
  });

  it('turns the top pick into a start-now recommendation with its inputs recorded', () => {
    const rec = recommendNow(inputFor(world()))!;
    expect(rec.kind).toBe('start_now');
    expect(rec.taskId).toBe('s1');
    expect(rec.inputs.windowMin).toBe(65);
    expect(rec.factors).toHaveLength(7);
  });
});

describe('day plan', () => {
  const blocksOf = (w: ReturnType<typeof world>) => planDays(inputFor(w), 2);

  it('never overlaps a fixed event or another block', () => {
    for (const day of blocksOf(world())) {
      expect(isDisjoint(day.filter(b => b.type !== 'open'))).toBe(true);
      expect(isDisjoint(day)).toBe(true);
    }
  });

  it('places tasks before their same-day deadlines', () => {
    const w = world();
    const [today] = blocksOf(w);
    const byTask = new Map(today!.filter(b => b.taskId).map(b => [b.taskId!, b]));
    for (const id of ['s6', 's2']) {
      const t = w.tasks.find(x => x.id === id)!;
      expect(byTask.get(id)!.end).toBeLessThanOrEqual(t.deadline!);
    }
  });

  it('schedules dependencies before the tasks that need them', () => {
    const all = blocksOf(world()).flat();
    const at = (id: string) => all.find(b => b.taskId === id)?.start;
    if (at('s5') != null) expect(at('s1')!).toBeLessThan(at('s5')!);
    if (at('l2') != null) expect(at('l1')!).toBeLessThan(at('l2')!);
  });

  it('leaves free time open once the daily budget is spent', () => {
    const w = world();
    const [today] = planDays(inputFor(w), 1, { budgetMin: 120 });
    const minutes = today!.filter(b => b.type === 'task' && !b.approved).reduce((a, b) => a + (b.end - b.start) / MINUTE, 0);
    expect(minutes).toBeLessThanOrEqual(120);
    expect(minutes).toBeGreaterThan(60);
    expect(today!.some(b => b.type === 'open')).toBe(true);
    expect(dailyBudget(75)).toBe(300);
    expect(dailyBudget(20)).toBe(120);
  });

  it('plans the first days the same however many days ahead it plans', () => {
    // The app plans the whole horizon once and every view slices it; that is only right if this holds.
    for (const scenario of ['typical', 'short_sleep'] as const) {
      const input = inputFor(world({ scenario }));
      const long = planDays(input, 8, { budgetMin: 180 });
      for (const n of [1, 2, 3]) expect(planDays(input, n, { budgetMin: 180 })).toEqual(long.slice(0, n));
    }
  });

  it('keeps user-approved times exactly where the user put them', () => {
    const w = world();
    const at15 = atMinuteOfDay(w.day0, 16 * 60, w.settings.timeZone);
    const tasks = w.tasks.map(t => (t.id === 'p1' ? { ...t, scheduledAt: at15 } : t));
    const today = planDays(inputFor(w, { tasks }), 1)[0]!;
    const b = today.find(x => x.taskId === 'p1')!;
    expect(b.start).toBe(at15);
    expect(b.approved).toBe(true);
    expect(isDisjoint(today)).toBe(true);
  });

  it('holds its guarantees on 300 generated days across zones and DST changes', () => {
    const zones = ['Europe/Rome', 'America/New_York', 'Asia/Tokyo', 'Australia/Sydney'];
    const refs = [REF, Date.UTC(2026, 9, 25, 10), Date.UTC(2026, 2, 29, 10), Date.UTC(2026, 10, 1, 15)];
    for (let i = 0; i < 300; i++) {
      const r = rng(i + 1);
      const tz = zones[i % zones.length]!;
      const base = demoWorld(refs[i % refs.length]!, { timeZone: tz, clock: `${String(8 + Math.floor(r() * 10)).padStart(2, '0')}:${r() < 0.5 ? '05' : '35'}` });
      const events: FixedEvent[] = [];
      for (let d = 0; d < 2; d++) {
        const day = d ? addDays(base.day0, 1, tz) : base.day0;
        const n = Math.floor(r() * 7);
        for (let k = 0; k < n; k++) {
          const startMin = 7 * 60 + Math.floor(r() * 15 * 12) * 5;
          const dur = 15 + Math.floor(r() * 12) * 10;
          const start = atMinuteOfDay(day, startMin, tz);
          events.push({ id: `g${i}-${d}-${k}`, title: `Event ${k}`, start, end: start + dur * MINUTE, source: 'device_calendar', kind: r() < 0.6 ? 'meeting' : 'personal' });
        }
      }
      const tasks: Task[] = base.tasks.map(t => ({ ...t, estimateMin: 10 + Math.floor(r() * 10) * 10 }));
      const w = { ...base, events, tasks };
      const days = planDays(inputFor(w), 2);
      for (const day of days) {
        // Calendar events may overlap each other; everything Parabolic places may not.
        expect(isDisjoint(day.filter(b => b.type !== 'event'))).toBe(true);
        for (const b of day.filter(x => x.type !== 'event')) {
          for (const e of events) expect(overlaps(b, e)).toBe(false);
          expect(dayDiff(b.start, b.end - 1, tz)).toBe(0);
        }
      }
      const placed = days.flat().filter(b => b.taskId).map(b => b.taskId);
      expect(new Set(placed).size).toBe(placed.length); // nothing placed twice
    }
  }, 30_000); // ~5 s locally: 300 worlds × 2 planned days
});

describe('postponing and approval', () => {
  it('offers only slots that fit the task and avoid every commitment', () => {
    const w = world();
    const input = inputFor(w);
    const task = w.tasks.find(t => t.id === 'p1')!; // 90 min
    const slots = slotsFor('p1', input);
    expect(slots.length).toBeGreaterThan(0);
    for (const s of slots) {
      expect(s.freeMin).toBeGreaterThanOrEqual(task.estimateMin);
      const block = { start: s.start, end: s.start + task.estimateMin * MINUTE };
      for (const e of w.events) expect(overlaps(block, e)).toBe(false);
      expect(s.start).toBeGreaterThan(w.now);
    }
  });

  it('accepts a dragged start only where the task fits without touching a fixed event', () => {
    const w = world();
    const input = inputFor(w);
    const task = w.tasks.find(t => t.id === 'p1')!;
    const open = slotsFor('p1', input)[0]!;
    expect(slotAt('p1', open.start, input)?.start).toBe(open.start);
    expect(slotAt('p1', w.now - 30 * MINUTE, input)).toBeNull();
    const ev = w.events.find(e => e.start > w.now)!;
    expect(slotAt('p1', ev.start + MINUTE, input)).toBeNull();
    expect(slotAt('p1', ev.start - (task.estimateMin - 10) * MINUTE, input)).toBeNull();
    expect(slotAt('missing', open.start, input)).toBeNull();
  });

  it.each([undefined, 0])('restores the previous start %s when undoing an approved move', previousStart => {
    const w = world();
    const input = inputFor(w);
    input.tasks = input.tasks.map(t => t.id === 's4' ? { ...t, scheduledAt: previousStart } : t);
    const slot = slotsFor('s4', input)[0];
    if (!slot) throw new Error('Expected an available slot for s4');
    const rec = proposeMove('s4', slot, input);
    if (!rec) throw new Error('Expected a move recommendation for s4');
    expect(rec.previousStart ?? undefined).toBe(previousStart);
    expect(input.tasks.find(t => t.id === 's4')?.scheduledAt).toBe(previousStart);
    expect(decide(rec, 'dismissed', input.tasks, w.events, w.now).tasks).toBe(input.tasks);

    const approved = decide(rec, 'approved', input.tasks, w.events, w.now);
    expect(approved.tasks.find(t => t.id === 's4')?.scheduledAt).toBe(slot.start);
    expect(approved.recommendation.decision).toBe('approved');

    const undone = decide(approved.recommendation, 'undone', approved.tasks, w.events, w.now);
    expect(undone.tasks).toEqual(input.tasks.map(t => t.id === 's4' ? { ...t, updatedAt: w.now } : t));
  });

  it('leaves the tasks untouched when undoing a dismissed move', () => {
    const w = world();
    const input = inputFor(w);
    const slot = slotsFor('s4', input)[0];
    if (!slot) throw new Error('Expected an available slot for s4');
    const rec = proposeMove('s4', slot, input);
    if (!rec) throw new Error('Expected a move recommendation for s4');
    const dismissed = decide(rec, 'dismissed', input.tasks, w.events, w.now);
    expect(dismissed.tasks).toBe(input.tasks);

    const tasks = dismissed.tasks.map(t => t.id === 's4' ? { ...t, scheduledAt: slot.start } : t);
    const undone = decide(dismissed.recommendation, 'undone', tasks, w.events, w.now + MINUTE);
    expect(undone.tasks).toBe(tasks);
    expect(undone.recommendation).toMatchObject({ decision: 'undone', decidedAt: w.now + MINUTE });
  });

  it('refuses an approval that would overlap a fixed event', () => {
    const w = world();
    const input = inputFor(w);
    const call = w.events.find(e => e.id === 'e3')!;
    const rec = proposeMove('s4', { start: call.start - 10 * MINUTE, freeMin: 60 }, input)!;
    expect(() => decide(rec, 'approved', input.tasks, w.events, w.now)).toThrow(/Fixed events are never moved/);
  });
});

describe('low-capacity adjustments', () => {
  it('proposes moving today’s deep work after short sleep, without applying it', () => {
    const w = world({ scenario: 'short_sleep', clock: '13:30' });
    const input = inputFor(w);
    const recs = lowCapacityAdjustments(input);
    expect(recs.length).toBeGreaterThan(0);
    for (const r of recs) {
      expect(r.kind).toBe('defer_to_tomorrow');
      expect(r.decision).toBeUndefined();
      expect(input.tasks.find(t => t.id === r.taskId)!.demand).toBe('high');
      expect(dayDiff(w.now, r.proposedStart!, w.settings.timeZone)).toBe(1);
      for (const e of w.events) expect(overlaps({ start: r.proposedStart!, end: r.proposedEnd! }, e)).toBe(false);
    }
    expect(isDisjoint(recs.map(r => ({ start: r.proposedStart!, end: r.proposedEnd! })))).toBe(true);
  });

  it('proposes nothing when health adaptation is off, capacity is fine, or confidence is low', () => {
    const short = world({ scenario: 'short_sleep', clock: '13:30' });
    expect(lowCapacityAdjustments(inputFor(short, { settings: { ...short.settings, adaptToHealth: false } }))).toEqual([]);
    expect(lowCapacityAdjustments(inputFor(world({ clock: '13:30' })))).toEqual([]);
    expect(lowCapacityAdjustments(inputFor(short, { capacity: constantCapacity(30, 'low') }))).toEqual([]);
  });
});
