import { describe, expect, it } from 'vitest';
import { demoWorld } from '@parabolic/fixtures';
import { createCapacityModel, rankNow, type EngineInput } from '@parabolic/scheduler';
import { HOUR } from '@parabolic/shared';
import { pendingTitle, rowNote, whyLines } from '../src/state/next-actions';
import type { TaskRecommendation } from '../src/state/recommendations';

const REF = Date.UTC(2026, 9, 20, 7, 0); // 09:00 in Rome
const w = demoWorld(REF, {});
const input: EngineInput = {
  now: w.now, settings: w.settings, tasks: w.tasks, events: w.events, lastProjectId: 'polymath',
  capacity: createCapacityModel({ samples: w.samples, reports: w.reports, events: w.events, settings: w.settings, asOf: w.now }),
  projectName: id => w.projects.find(p => p.id === id)?.name,
};
const ranking = rankNow(input);
const ctx = { now: w.now, tz: w.settings.timeZone, window: ranking.window, capacity: ranking.capacity, projectName: input.projectName };

describe('whyLines', () => {
  const top = ranking.ranked[0]!;

  it('gives at most four reasons, strongest first, each with a sentence', () => {
    const lines = whyLines(top, ctx);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.length).toBeLessThanOrEqual(4);
    expect(new Set(lines.map(l => l.key)).size).toBe(lines.length);
    for (const l of lines) { expect(l.title.length).toBeGreaterThan(3); expect(l.detail.endsWith('.')).toBe(true); }
    const pts = lines.map(l => top.factors.find(f => f.key === l.key)!.points);
    expect([...pts].sort((a, b) => b - a)).toEqual(pts);
  });

  it('says the time it fits in using the real window', () => {
    const t = whyLines(top, ctx).find(l => l.key === 'time_fit');
    if (ranking.window) expect(t?.detail).toMatch(/inside the .* open|is open/);
  });

  it('says a poor energy match out loud instead of dressing it up', () => {
    const tired = { ...ctx, capacity: { ...ctx.capacity, value: 20 } };
    const deep = { ...top, task: { ...top.task, demand: 'high' as const }, restorative: false, factors: top.factors.map(f => (f.key === 'energy_match' ? { ...f, value: 0.2, points: 3.6 } : f)) };
    const e = whyLines(deep, tired).find(l => l.key === 'energy_match');
    expect(e).toMatchObject({ title: 'Demanding for your energy' });
    expect(e!.detail).toContain('20');
  });

  it('only calls a task urgent when it is', () => {
    const calm = { ...top, task: { ...top.task, deadline: undefined, urgency: 10 }, factors: top.factors.map(f => (f.key === 'urgency' ? { ...f, value: 0.1, points: 2 } : f)) };
    expect(whyLines(calm, ctx).some(l => l.key === 'urgency')).toBe(false);
  });
});

describe('rowNote and pendingTitle', () => {
  it('names a deadline within three days, otherwise the strongest reason', () => {
    const top = ranking.ranked[0]!;
    const soon = { ...top, task: { ...top.task, deadline: ctx.now + 5 * HOUR } };
    expect(rowNote(soon, ctx)).toMatch(/^Due /);
    const far = { ...top, task: { ...top.task, deadline: undefined } };
    expect(rowNote(far, ctx).length).toBeGreaterThan(3);
  });

  it('words a waiting approval with the new time', () => {
    const task = w.tasks[0]!;
    const rec = { id: 'r', taskId: task.id, kind: 'defer_to_tomorrow', proposedStart: ctx.now + 24 * HOUR } as TaskRecommendation;
    expect(pendingTitle(rec, w.tasks, ctx.now, ctx.tz)).toMatch(new RegExp(`^Move ${task.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} to tomorrow \\d\\d:\\d\\d$`));
  });
});
