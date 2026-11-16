import { describe, expect, it } from 'vitest';
import { demoMonthEvents, demoWorld } from '@parabolic/fixtures';
import { createCapacityModel, NEUTRAL_BIAS, type EngineInput } from '@parabolic/scheduler';
import { MINUTE, addDays, atMinuteOfDay, dayDiff, startOfDay, type FixedEvent, type Milestone, type PlanProposal, type Task } from '@parabolic/shared';
import { previewPlan, toTasks, type DraftTask } from '../src';

const mulberry = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

function inputFor(ref: number, tz: string, clock: string, events?: FixedEvent[]): EngineInput {
  const w = demoWorld(ref, { timeZone: tz, clock });
  const ev = events ?? w.events;
  return {
    now: w.now, settings: w.settings, tasks: w.tasks, events: ev, lastProjectId: 'polymath',
    capacity: createCapacityModel({ samples: w.samples, reports: w.reports, events: ev, settings: w.settings, asOf: w.now }),
  };
}

const m = (over: Partial<Milestone> = {}): Milestone => ({ id: 'm1', projectId: 'polymath', title: 'G', doneWhen: 'D', importance: 70, status: 'open', createdAt: 0, ...over });
const dt = (key: string, estimateMin: number, dependsOn: string[] = []): DraftTask => ({
  key, title: `Task ${key}`, kind: 'deep', demand: 'medium', estimateMin, dependsOn, firstStep: 'Go', doneWhen: 'Done', reason: 'Because',
});
const candidates = (drafts: DraftTask[], ms = m(), at = 0): Task[] => {
  const p: PlanProposal = { id: 'plan-x', milestoneId: ms.id, createdAt: at, source: { provider: 'scripted', model: 't' }, draft: { summary: 's', tasks: drafts, questions: [] }, taskIds: [] };
  return toTasks(p, ms, NEUTRAL_BIAS, at);
};
const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end && b.start < a.end;
const REF = Date.UTC(2026, 9, 20, 10, 0);

describe('previewPlan', () => {
  it('places small candidates and reports minutes and a deadline that fits', () => {
    const input = inputFor(REF, 'Europe/Rome', '09:00');
    const cands = candidates([dt('a', 30), dt('b', 45, ['a'])]);
    const deadline = addDays(input.now, 10, 'Europe/Rome');
    const r = previewPlan(cands, input, deadline);
    expect(r.totalMin).toBe(75);
    expect(r.unplaced).toEqual([]);
    expect(r.placed.map(p => p.taskId).sort()).toEqual(['plan-x~a', 'plan-x~b']);
    expect(r.fitsBeforeDeadline).toBe(true);
    expect(r.horizonDays).toBe(14);
  });

  it('places a dependent task after its blocker', () => {
    const input = inputFor(REF, 'Europe/Rome', '09:00');
    const r = previewPlan(candidates([dt('a', 30), dt('b', 30, ['a']), dt('c', 30, ['b'])]), input, undefined);
    const at = (k: string) => r.placed.find(p => p.taskId === `plan-x~${k}`)!;
    expect(at('b').start).toBeGreaterThanOrEqual(at('a').end);
    expect(at('c').start).toBeGreaterThanOrEqual(at('b').end);
  });

  it('reports null when there is no deadline', () => {
    expect(previewPlan(candidates([dt('a', 30)]), inputFor(REF, 'Europe/Rome', '09:00'), undefined).fitsBeforeDeadline).toBeNull();
  });

  it('reports false when a block ends after the deadline', () => {
    const input = inputFor(REF, 'Europe/Rome', '09:00');
    const r = previewPlan(candidates([dt('a', 30)]), input, input.now + MINUTE);
    expect(r.unplaced).toEqual([]);
    expect(r.fitsBeforeDeadline).toBe(false);
  });

  it('reports unplaced tasks and false for a plan too large for the horizon', () => {
    const input = inputFor(REF, 'Europe/Rome', '09:00');
    const big = candidates(Array.from({ length: 12 }, (_, i) => dt(`k${i}`, 120)));
    const deadline = atMinuteOfDay(input.now, 22 * 60, 'Europe/Rome');
    const r = previewPlan(big, input, deadline, 1);
    expect(r.horizonDays).toBe(1);
    expect(r.totalMin).toBe(1440);
    expect(r.unplaced.length).toBeGreaterThan(0);
    expect(r.placed.length + r.unplaced.length).toBeGreaterThanOrEqual(12);
    expect(r.fitsBeforeDeadline).toBe(false);
  });

  it('reports null when something is unplaced but the deadline lies beyond the horizon', () => {
    const input = inputFor(REF, 'Europe/Rome', '09:00');
    const big = candidates(Array.from({ length: 12 }, (_, i) => dt(`k${i}`, 120)));
    const r = previewPlan(big, input, addDays(input.now, 20, 'Europe/Rome'), 1);
    expect(r.unplaced.length).toBeGreaterThan(0);
    expect(r.fitsBeforeDeadline).toBeNull();
  });

  it('clamps the horizon to 1..28 days', () => {
    const input = inputFor(REF, 'Europe/Rome', '09:00');
    expect(previewPlan(candidates([dt('a', 30)]), input, undefined, 99).horizonDays).toBe(28);
    expect(previewPlan(candidates([dt('a', 30)]), input, undefined, 0).horizonDays).toBe(1);
  });

  it('handles an empty candidate list', () => {
    const input = inputFor(REF, 'Europe/Rome', '09:00');
    expect(previewPlan([], input, undefined)).toEqual({ totalMin: 0, placed: [], unplaced: [], fitsBeforeDeadline: null, horizonDays: 14 });
  });

  it('gives the same output for the same input and leaves the input alone', () => {
    const input = inputFor(REF, 'Europe/Rome', '09:00');
    const cands = candidates([dt('a', 30), dt('b', 60, ['a'])]);
    const before = JSON.stringify(input.tasks);
    expect(previewPlan(cands, input, undefined)).toEqual(previewPlan(cands, input, undefined));
    expect(JSON.stringify(input.tasks)).toBe(before);
  });

  const spans: [string, number, string][] = [
    ['spring-forward (29 March)', Date.UTC(2026, 2, 26, 9), 'Europe/Rome'],
    ['fall-back (25 October)', Date.UTC(2026, 9, 23, 9), 'Europe/Rome'],
  ];
  for (const [name, ref, tz] of spans) {
    it(`never overlaps a fixed event across the ${name} DST change`, () => {
      const day0 = startOfDay(ref, tz);
      const input = inputFor(ref, tz, '09:00', demoMonthEvents(day0, tz, 10));
      const cands = candidates(Array.from({ length: 10 }, (_, i) => dt(`k${i}`, 30 + (i % 4) * 15)));
      const r = previewPlan(cands, input, undefined, 8);
      expect(r.placed.length).toBeGreaterThan(5);
      for (const b of r.placed) {
        for (const e of input.events) expect(overlaps(b, e)).toBe(false);
        expect(dayDiff(b.start, b.end - 1, tz)).toBe(0);
        expect(b.end - b.start).toBe(cands.find(c => c.id === b.taskId)!.estimateMin * MINUTE);
      }
      const days = new Set(r.placed.map(b => dayDiff(day0, b.start, tz)));
      expect(days.size).toBeGreaterThan(0);
    });
  }

  it('never overlaps a fixed event or another candidate across seeded generated worlds', () => {
    const zones = ['Europe/Rome', 'America/New_York', 'Asia/Tokyo', 'Australia/Sydney'];
    const refs = [REF, Date.UTC(2026, 9, 25, 10), Date.UTC(2026, 2, 29, 10), Date.UTC(2026, 10, 1, 15)];
    for (let i = 0; i < 40; i++) {
      const r = mulberry(i + 1);
      const tz = zones[i % zones.length]!;
      const ref = refs[i % refs.length]!;
      const base = inputFor(ref, tz, `${String(8 + Math.floor(r() * 8)).padStart(2, '0')}:05`);
      const day0 = startOfDay(base.now, tz);
      const events: FixedEvent[] = [];
      for (let d = 0; d < 6; d++) {
        const n = Math.floor(r() * 6);
        for (let k = 0; k < n; k++) {
          const start = atMinuteOfDay(addDays(day0, d, tz), 7 * 60 + Math.floor(r() * 15 * 12) * 5, tz);
          events.push({ id: `g${i}-${d}-${k}`, title: 'E', start, end: start + (15 + Math.floor(r() * 12) * 10) * MINUTE, source: 'device_calendar', kind: 'meeting' });
        }
      }
      const input: EngineInput = { ...base, events, capacity: createCapacityModel({ samples: [], reports: [], events, settings: base.settings, asOf: base.now }) };
      const n = 3 + Math.floor(r() * 8);
      const drafts = Array.from({ length: n }, (_, k) => dt(`k${k}`, 10 + Math.floor(r() * 22) * 5, k > 0 && r() < 0.5 ? [`k${k - 1}`] : []));
      const res = previewPlan(candidates(drafts), input, undefined, 7);
      const sorted = [...res.placed].sort((a, b) => a.start - b.start);
      sorted.forEach((b, j) => {
        for (const e of events) expect(overlaps(b, e), `world ${i}`).toBe(false);
        if (j > 0) expect(b.start).toBeGreaterThanOrEqual(sorted[j - 1]!.end);
      });
      expect(res.placed.length + new Set(res.unplaced).size).toBeGreaterThanOrEqual(n);
    }
  });
});
