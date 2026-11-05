/**
 * The labelled scenario suite (spec section 9). `npm run scenarios` prints this as a pass table: the score
 * any change to the capacity model or ranking must keep or improve.
 */
import { describe, expect, it } from 'vitest';
import { MINUTE, atMinuteOfDay, minuteOfDay, type Confidence } from '@parabolic/shared';
import { RANKING_SCENARIOS, READINESS_SCENARIOS, buildWorld, timeAt, type RankingExpect, type ReadinessExpect, type WorldSpec } from '@parabolic/fixtures';
import { createCapacityModel, dailyBudget, planDays, rankNow, type CapacityModel } from '../src';

const modelFor = (spec: WorldSpec): { model: CapacityModel; now: number; tz: string } => {
  const w = buildWorld(spec);
  return { model: createCapacityModel({ samples: w.samples, reports: w.reports, events: w.events, settings: w.settings, asOf: w.now }), now: w.now, tz: w.settings.timeZone };
};
const estimate = (spec: WorldSpec) => { const m = modelFor(spec); return m.model.at(m.now); };
const CONFIDENCE: Record<Confidence, number> = { low: 0, medium: 1, high: 2 };

/** Minute of day with the highest capacity between 05:00 and 23:00, in 15-minute steps. */
function peakMinute(spec: WorldSpec): number {
  const { model, now, tz } = modelFor(spec);
  let best = -Infinity, at = 0;
  for (let t = atMinuteOfDay(now, 5 * 60, tz); t <= atMinuteOfDay(now, 23 * 60, tz); t += 15 * MINUTE) {
    const v = model.at(t).exact;
    if (v > best) { best = v; at = minuteOfDay(t, tz); }
  }
  return at;
}

function check(world: WorldSpec, e: ReadinessExpect) {
  const a = estimate(world);
  switch (e.kind) {
    case 'lower_than': expect(a.readiness).toBeLessThan(estimate(e.other).readiness); break;
    case 'not_lower_than': expect(a.readiness).toBeGreaterThanOrEqual(estimate(e.other).readiness); break;
    case 'equal_to': expect(a.readiness).toBe(estimate(e.other).readiness); break;
    case 'less_confident_than': expect(CONFIDENCE[a.confidence]).toBeLessThan(CONFIDENCE[estimate(e.other).confidence]); break;
    case 'readiness_is': expect(a.readiness).toBe(e.value); break;
    case 'strain': expect('strain' in a ? a.strain : undefined).toBe(e.value); break;
    case 'peak_later_than': expect(peakMinute(world) - peakMinute(e.other)).toBeGreaterThanOrEqual(e.byAtLeastMin); break;
  }
}

describe('readiness scenarios', () => {
  it('has unique scenario names', () => {
    const names = READINESS_SCENARIOS.map(s => s.name);
    expect(new Set(names).size).toBe(names.length);
  });
  for (const s of READINESS_SCENARIOS) {
    if (s.todo) it.todo(`${s.name} (${s.todo})`);
    else it(s.name, () => check(s.world, s.expect));
  }
});

function checkRanking(world: WorldSpec, e: RankingExpect) {
  const w = buildWorld(world);
  const input = {
    now: w.now, settings: w.settings, tasks: w.tasks, events: w.events,
    capacity: createCapacityModel({ samples: w.samples, reports: w.reports, events: w.events, settings: w.settings, asOf: w.now }),
  };
  const r = rankNow(input);
  const ranked = r.ranked.map(x => x.task.id);
  // Rule 5: no ranked task without its reason, in every scenario.
  for (const x of r.ranked) expect(x.reason.trim(), `reason for ${x.task.id}`).not.toBe('');
  if (e.first) expect(ranked[0]).toBe(e.first);
  for (const [a, b] of e.before ?? []) {
    expect(ranked).toContain(a);
    expect(ranked).toContain(b);
    expect(ranked.indexOf(a), `${a} before ${b}`).toBeLessThan(ranked.indexOf(b));
  }
  for (const id of e.notRanked ?? []) expect(ranked).not.toContain(id);
  for (const id of e.blocked ?? []) expect(r.blocked.map(x => x.task.id)).toContain(id);
  for (const id of e.deferred ?? []) expect(r.deferred.map(x => x.task.id)).toContain(id);
  for (const { task, text } of e.reasonIncludes ?? []) expect(r.ranked.find(x => x.task.id === task)?.reason).toContain(text);
  if (e.capacityConfidence) expect(r.capacity.confidence).toBe(e.capacityConfidence);
  if (e.plannedToday || e.notPlannedToday || e.plannedAt) {
    const blocks = (planDays(input, 1, { budgetMin: dailyBudget(r.capacity.readiness) })[0] ?? []).filter(b => b.taskId != null);
    const planned = blocks.map(b => b.taskId);
    for (const id of e.plannedToday ?? []) expect(planned).toContain(id);
    for (const id of e.notPlannedToday ?? []) expect(planned).not.toContain(id);
    for (const { task, at } of e.plannedAt ?? []) expect(blocks.find(b => b.taskId === task)?.start, `${task} at ${at}`).toBe(timeAt(world, at));
  }
}

describe('ranking scenarios', () => {
  it('has unique scenario names', () => {
    const names = RANKING_SCENARIOS.map(s => s.name);
    expect(new Set(names).size).toBe(names.length);
  });
  for (const s of RANKING_SCENARIOS) {
    if (s.todo) it.todo(`${s.name} (${s.todo})`);
    else it(s.name, () => checkRanking(s.world, s.expect));
  }
});
