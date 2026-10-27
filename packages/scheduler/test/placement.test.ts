import { describe, expect, it } from 'vitest';
import { MINUTE, fromWall } from '@parabolic/shared';
import { allBusy, isDisjoint, nearestSlots, overlaps, placementConflicts, workdayBounds } from '../src';
import { REF, rng, world } from './helpers';

describe('placementConflicts', () => {
  const w = world();

  it('reports the fixed event a placement would overlap', () => {
    const e = w.events[0]!;
    const hits = placementConflicts(e.start + 10 * MINUTE, 30, w.events, []);
    expect(hits.map(h => h.refId)).toContain(e.id);
  });

  it('reports nothing for a placement that only touches an edge', () => {
    const e = w.events[0]!;
    expect(placementConflicts(e.end, 15, w.events.filter(x => x.id === e.id), [])).toEqual([]);
    expect(placementConflicts(e.start - 15 * MINUTE, 15, w.events.filter(x => x.id === e.id), [])).toEqual([]);
  });

  it('counts tasks the user already placed, but not the task being moved', () => {
    const t = { ...w.tasks[0]!, scheduledAt: fromWall(2026, 10, 20, 15, 0, w.settings.timeZone) };
    expect(placementConflicts(t.scheduledAt! + 10 * MINUTE, 30, [], [t]).map(h => h.refId)).toEqual([t.id]);
    expect(placementConflicts(t.scheduledAt! + 10 * MINUTE, 30, [], [t], t.id)).toEqual([]);
  });
});

describe('nearestSlots', () => {
  it('returns free slots sorted by distance from the wanted time', () => {
    const w = world();
    const near = fromWall(2026, 10, 20, 15, 30, w.settings.timeZone);
    const slots = nearestSlots(near, 30, w.events, w.tasks, w.settings, w.now);
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.length).toBeLessThanOrEqual(3);
    const dist = slots.map(s => Math.abs(s.start - near));
    expect([...dist].sort((a, b) => a - b)).toEqual(dist);
  });

  it('never overlaps a busy interval, leaves working hours, or starts before notBefore (generated)', () => {
    const rand = rng(11);
    for (let i = 0; i < 80; i++) {
      const w = world({ ref: REF + Math.floor(rand() * 20) * 24 * 60 * MINUTE });
      const near = w.now + Math.floor(rand() * 48) * 30 * MINUTE;
      const minutes = [10, 25, 45, 90][Math.floor(rand() * 4)]!;
      const busy = allBusy(w.events, w.tasks);
      for (const s of nearestSlots(near, minutes, w.events, w.tasks, w.settings, w.now)) {
        expect(s.end - s.start).toBe(minutes * MINUTE);
        expect(s.start).toBeGreaterThanOrEqual(w.now);
        expect(busy.some(b => overlaps(s, b))).toBe(false);
        const wd = workdayBounds(s.start, w.settings);
        expect(s.start).toBeGreaterThanOrEqual(wd.start);
        expect(s.end).toBeLessThanOrEqual(wd.end);
        expect(s.start % (5 * MINUTE)).toBe(0);
      }
    }
  });

  it('returns distinct, disjoint-or-adjacent-safe candidates', () => {
    const w = world();
    const slots = nearestSlots(w.now, 30, w.events, w.tasks, w.settings, w.now, { count: 6 });
    expect(new Set(slots.map(s => s.start)).size).toBe(slots.length);
    expect(isDisjoint(allBusy(w.events, w.tasks))).toBe(true);
  });

  it('finds nothing when the task is longer than any opening', () => {
    const w = world();
    expect(nearestSlots(w.now, 24 * 60, w.events, w.tasks, w.settings, w.now)).toEqual([]);
  });

  it('stays inside working hours on the 25-hour fall-back day', () => {
    const w = world({ ref: Date.UTC(2026, 9, 25, 6, 0) });
    const near = fromWall(2026, 10, 25, 12, 0, w.settings.timeZone);
    const slots = nearestSlots(near, 45, w.events, w.tasks, w.settings, w.now);
    for (const s of slots) {
      const wd = workdayBounds(s.start, w.settings);
      expect(s.start).toBeGreaterThanOrEqual(wd.start);
      expect(s.end).toBeLessThanOrEqual(wd.end);
    }
  });
});
