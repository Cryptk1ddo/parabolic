import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dateKey, fromWall, type EstimateDay, type HealthSample, type Task } from '@parabolic/shared';
import {
  ESTIMATE_MATCH_BAND, ESTIMATE_MIN_DAYS, ESTIMATE_MIN_RISE, PATTERN, estimateSummary, samplesForCheck, PATTERN_MIN_DAYS, collectingFoot, estimateCheck, estimateReason, estimateRowValue, estimateStatement,
  fitLine, leaveOneOut, missRow, READY_FOOT, type CheckedDay,
} from '../src/state/estimate-check';

const TZ = 'Europe/Rome';
const NOW = fromWall(2026, 11, 5, 12, 0, TZ);
const text = (r: { text: string }[]) => r.map(p => p.text).join('');

const dayAt = (y: number, m: number, d: number) => fromWall(y, m, d, 0, 0, TZ);
const record = (y: number, m: number, d: number, estimateAt10: number, plannedCount: number): EstimateDay => {
  const day = dayAt(y, m, d);
  const date = dateKey(day, TZ);
  return { id: date, date, day, readiness: 60, estimateAt10, plannedCount };
};
const doneTask = (i: number, completedAt: number): Task => ({
  id: `t${i}`, title: 't', projectId: 'p', importance: 50, urgency: 50, estimateMin: 30, baseEstimateMin: 30, demand: 'medium', kind: 'deep',
  dependsOn: [], status: 'done', steps: [], skipCount: 0, createdAt: 0, updatedAt: 0, completedAt,
} as Task);
let n = 0;
const doneOn = (y: number, m: number, d: number, count: number): Task[] => Array.from({ length: count }, () => doneTask(n++, fromWall(y, m, d, 14, 0, TZ)));
const sleep = (y: number, m: number, d: number, minutes: number): HealthSample => ({
  id: `s${n++}`, metric: 'sleep_duration', value: minutes, unit: 'min', source: 'test',
  start: fromWall(y, m, d, 7, 0, TZ) - minutes * 60_000, end: fromWall(y, m, d, 7, 0, TZ),
});

/**
 * Twenty days, 10 to 29 October. On day k the estimate is 5k and 20 tasks were planned; k were done, so the share is k/20,
 * which is exactly estimate / 100. `done` overrides the count for chosen days.
 */
function twenty(done: Record<number, number> = {}): { days: EstimateDay[]; tasks: Task[] } {
  const days: EstimateDay[] = [];
  const tasks: Task[] = [];
  for (let k = 1; k <= 20; k++) {
    const d = 9 + k;
    days.push(record(2026, 10, d, 5 * k, 20));
    tasks.push(...doneOn(2026, 10, d, done[k] ?? k));
  }
  return { days, tasks };
}
const run = (a: { days: EstimateDay[]; tasks: Task[]; samples?: HealthSample[] }) => estimateCheck({ samples: [], now: NOW, tz: TZ, ...a });

describe('the least squares fit', () => {
  it('fits a line and falls back to the mean when every x is the same', () => {
    // (0,1) (1,3) (2,2): mean x 1, mean y 2, Sxy = (-1)(-1) + 0 + (1)(0) = 1, Sxx = 2, so b = 0.5 and a = 2 - 0.5 = 1.5.
    expect(fitLine([[0, 1], [1, 3], [2, 2]])).toEqual({ a: 1.5, b: 0.5 });
    expect(fitLine([[5, 1], [5, 3]])).toEqual({ a: 2, b: 0 });
  });

  it('predicts each point from a line fitted without it', () => {
    // Leaving out (2,2) leaves (0,1) and (1,3): b = 2, a = 1, so x = 2 predicts 5 and the residual is 2 - 5 = -3.
    // Leaving out (0,1) leaves (1,3) and (2,2): b = -1, a = 4, so x = 0 predicts 4 and the residual is 1 - 4 = -3.
    // Leaving out (1,3) leaves (0,1) and (2,2): b = 0.5, a = 1, so x = 1 predicts 1.5 and the residual is 3 - 1.5 = 1.5.
    expect(leaveOneOut([[0, 1], [1, 3], [2, 2]])).toEqual([-3, 1.5, -3]);
  });
});

describe('estimateCheck across a time zone change', () => {
  it('keeps earlier days counts when the phone has moved to another zone', () => {
    const NY = 'America/New_York';
    const days: EstimateDay[] = [];
    const tasks: Task[] = [];
    for (let k = 1; k <= 20; k++) {
      const day = fromWall(2026, 10, 9 + k, 0, 0, NY);
      const date = dateKey(day, NY);
      days.push({ id: date, date, day, readiness: 60, estimateAt10: 5 * k, plannedCount: 20 });
      // Done at 14:00 in New York, which is 20:00 the same date in Rome.
      for (let i = 0; i < k; i++) tasks.push(doneTask(n++, fromWall(2026, 10, 9 + k, 14, 0, NY)));
    }
    const r = estimateCheck({ days, tasks, samples: [], now: NOW, tz: TZ });
    expect(r.state).toBe('ready');
    expect(r.days.map(d => d.done)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(r.days.map(d => d.share)).toEqual(Array.from({ length: 20 }, (_, i) => (i + 1) / 20));
  });

  it('counts a date once even if two records share it', () => {
    const a = record(2026, 10, 12, 40, 10);
    const dup = { ...a, estimateAt10: 99 };
    const r = estimateCheck({ days: [a, dup], tasks: [], samples: [], now: NOW, tz: TZ });
    expect(r.daysSoFar).toBe(1);
  });
});

describe('estimateCheck', () => {
  it('calls nothing right or wrong under 20 days', () => {
    const days = [10, 20, 30, 40, 50, 60].map((e, i) => record(2026, 10, 20 + i, e, 4));
    const tasks = days.flatMap((d, i) => doneOn(2026, 10, 20 + i, 2));
    const r = run({ days, tasks });
    expect(ESTIMATE_MIN_DAYS).toBe(20);
    expect(r.state).toBe('collecting');
    expect(r.daysSoFar).toBe(6);
    expect(r.days).toHaveLength(6);
    expect(r.days.every(d => d.matched === null && d.residual === null)).toBe(true);
    expect(r.line).toBeNull();
    expect(r.misses).toEqual([]);
    expect(r.pattern).toBeNull();
    expect(r.matched).toBe(0);
    expect(r.total).toBe(0);
  });

  it('grades days with a leave-one-out line', () => {
    // Estimates 5, 10 .. 100 with share = estimate / 100, except day 10 (estimate 50): 16 of 20 done, so a share of 0.8.
    // Fitted without day 10, the other 19 days lie on share = estimate / 100 exactly, so day 10 is predicted 0.5
    // and its residual is 0.8 - 0.5 = 0.3. It is not fitted to itself, so the outlier cannot drag its own line towards it.
    // The other 19 residuals are all between -0.022 and -0.015 (each includes the outlier in its fit). A day matches when
    // its residual is within the fixed band of 0.2 of the plan, so only day 10 (0.3) is outside it.
    const r = run(twenty({ 10: 16 }));
    expect(r.state).toBe('ready');
    const d10 = r.days.find(d => d.estimate === 50) as CheckedDay;
    expect(d10.share).toBeCloseTo(0.8, 10);
    expect(d10.residual).toBeCloseTo(0.3, 10);
    expect(d10.matched).toBe(false);
    expect(r.days.filter(d => d.matched === false)).toHaveLength(1);
    expect(r.days.filter(d => d.matched === true)).toHaveLength(19);
    expect(r.band).toBe(0.2);
    expect(ESTIMATE_MATCH_BAND).toBe(0.2);
  });

  it('counts how many days matched', () => {
    const r = run(twenty({ 10: 16 }));
    expect(r.matched).toBe(19);
    expect(r.total).toBe(20);
    expect(estimateRowValue(r)).toBe('19 of 20');
    expect(estimateStatement(r)).toBe('The morning estimate matched 19 of your last 20 recorded days');
  });

  it('draws the line fitted on every day', () => {
    const r = run(twenty());
    expect(r.line?.a).toBeCloseTo(0, 10);
    expect(r.line?.b).toBeCloseTo(0.01, 10);
  });

  it('lists the largest misses first, at most two', () => {
    // Estimates 5k, share k/20 except: day 5 (estimate 25) did 20 of 20, day 15 (estimate 75) did 6, day 10 (estimate 50) did 18.
    // Fitted without them, the line is about share = estimate / 100, so the residuals are about +0.73, -0.48 and +0.38,
    // worked out separately with a throwaway script. The band is the fixed 0.2, so all three are outside it and every
    // other day (|residual| <= 0.154) is inside. Only the two largest are listed.
    const r = run(twenty({ 5: 20, 15: 6, 10: 18 }));
    expect(r.days.filter(d => d.matched === false).map(d => d.estimate)).toEqual([25, 50, 75]);
    expect(r.band).toBe(0.2);
    expect(r.misses.map(d => d.estimate)).toEqual([25, 75]);
    expect(r.misses.map(d => d.residual ?? 0)).toEqual([expect.closeTo(0.732, 2), expect.closeTo(-0.481, 2)]);
  });

  it('scores random-looking data well under 80%, and a tight relationship near all', () => {
    // A fixed pseudo-random sequence (mulberry32), so the same input scores the same every run.
    let a = 0x9e3779b9;
    const rnd = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const days: EstimateDay[] = [], tasks: Task[] = [];
    for (let i = 0; i < 30; i++) {
      days.push(record(2026, 10, 1 + i, Math.round(30 + rnd() * 60), 20));
      tasks.push(...doneOn(2026, 10, 1 + i, Math.floor(rnd() * 21)));
    }
    const noisy = run({ days, tasks });
    expect(noisy.state).toBe('ready');
    expect(noisy.matched / noisy.total).toBeLessThan(0.65);
    const tight = run(twenty());
    expect(tight.matched).toBe(tight.total);
  });

  it('calls every day a match when the spread is zero, without NaN', () => {
    const r = run(twenty());
    expect(r.state).toBe('ready');
    expect(r.days.every(d => d.matched === true)).toBe(true);
    expect(r.band).not.toBeNull();
    expect(Number.isNaN(r.band)).toBe(false);
    expect(r.days.every(d => Number.isFinite(d.residual))).toBe(true);
  });

  it('says higher estimates go with more done only when the fitted rise across the observed estimates is at least 0.15 of the plan', () => {
    // Ten days at estimate 0 and ten at estimate 100, so the fitted rise across the range is the gap between the two shares.
    const two = (planned: number, low: number, high: number) => {
      const days = Array.from({ length: 20 }, (_, i) => record(2026, 10, 1 + i, i < 10 ? 0 : 100, planned));
      const tasks = days.flatMap((_, i) => doneOn(2026, 10, 1 + i, i < 10 ? low : high));
      return run({ days, tasks });
    };
    expect(ESTIMATE_MIN_RISE).toBe(0.15);
    const at15 = two(20, 8, 11);
    expect(at15.rise).toBeCloseTo(0.15, 9);
    expect(text(estimateReason(at15))).toBe('Higher estimates do go with more done.');
    const at10 = two(20, 8, 10);
    expect(at10.rise).toBeCloseTo(0.1, 9);
    expect(text(estimateReason(at10))).toBe("Higher estimates haven't gone with more done so far.");
    const just = two(1000, 400, 549);
    expect(just.rise).toBeCloseTo(0.149, 9);
    expect(text(estimateReason(just))).toBe("Higher estimates haven't gone with more done so far.");
    expect(two(20, 11, 8).rise).toBeCloseTo(-0.15, 9);
    expect(text(estimateReason(two(20, 11, 8)))).toBe("Higher estimates haven't gone with more done so far.");
  });

  it('uses the mean when every estimate is the same', () => {
    const days = Array.from({ length: 20 }, (_, i) => record(2026, 10, 10 + i, 60, 10));
    const tasks = days.flatMap((_, i) => doneOn(2026, 10, 10 + i, i % 2 ? 4 : 6));
    const r = run({ days, tasks });
    expect(r.line).toEqual({ a: 0.5, b: 0 });
    expect(r.days.every(d => Number.isFinite(d.residual))).toBe(true);
    expect(estimateReason(r).map(p => p.text).join('')).toBe("Higher estimates haven't gone with more done so far.");
  });

  it('leaves out today and days with nothing planned', () => {
    const base = twenty();
    const today = record(2026, 11, 5, 83, 5);
    const empty = record(2026, 10, 30, 71, 0);
    const r = run({ days: [...base.days, today, empty], tasks: [...base.tasks, ...doneOn(2026, 11, 5, 5)] });
    expect(r.daysSoFar).toBe(20);
    expect(r.days).toHaveLength(20);
    expect(r.days.some(d => d.estimate === 83 || d.estimate === 71)).toBe(false);
  });

  it('caps the share at all of the plan', () => {
    const r = run(twenty({ 4: 35 }));
    expect(r.days.find(d => d.estimate === 20)?.share).toBe(1);
  });

  it('counts a task on the local day it was completed, across a change of clocks', () => {
    // Rome moved the clocks on 29 March 2026, so that day is 23 hours long: local midnight to midnight is
    // 28 Mar 23:00Z to 29 Mar 22:00Z. A task done at 00:30 on the 30th (22:30Z) belongs to the 30th, not the 29th.
    const mar29 = record(2026, 3, 29, 50, 4);
    const tasks = [
      ...doneOn(2026, 3, 29, 1),
      doneTask(900, fromWall(2026, 3, 29, 23, 30, TZ)),
      doneTask(901, fromWall(2026, 3, 30, 0, 30, TZ)),
      doneTask(902, fromWall(2026, 3, 29, 0, 10, TZ)),
    ];
    const r = estimateCheck({ days: [mar29], tasks, samples: [], now: fromWall(2026, 4, 2, 12, 0, TZ), tz: TZ });
    expect(r.days[0]?.share).toBe(3 / 4);
    expect(r.days[0]?.done).toBe(3);
  });

  it('needs 5 days the same way before stating a pattern', () => {
    // Usual sleep is 450 min. On the listed days the person slept 380 (70 under, so a short night) and did more than expected.
    const shortDays = (ks: number[]) => {
      const bump = Object.fromEntries(ks.map(k => [k, k + 3]));
      const { days, tasks } = twenty(bump);
      const samples = days.map((_, i) => sleep(2026, 10, 10 + i, ks.includes(i + 1) ? 380 : 450));
      return run({ days, tasks, samples });
    };
    expect(PATTERN_MIN_DAYS).toBe(5);
    expect(shortDays([2, 4, 6, 8, 10]).pattern).toBe('It tends to underrate you after a short night.');
    expect(PATTERN).toBe(shortDays([2, 4, 6, 8, 10]).pattern);
    expect(shortDays([2, 4, 6, 8]).pattern).toBeNull();
  });

  it('states no pattern when a short night went the other way', () => {
    const { days, tasks } = twenty({ 2: 5, 4: 7, 6: 9, 8: 11, 10: 13, 14: 8 });
    const samples = days.map((_, i) => sleep(2026, 10, 10 + i, [2, 4, 6, 8, 10, 14].includes(i + 1) ? 380 : 450));
    expect(run({ days, tasks, samples }).pattern).toBeNull();
  });

  it('states no pattern when the usual sleep is not known yet', () => {
    const { days, tasks } = twenty({ 2: 5, 4: 7, 6: 9, 8: 11, 10: 13 });
    const samples = [2, 4, 6, 8].map(k => sleep(2026, 10, 9 + k, 380));
    expect(run({ days, tasks, samples }).pattern).toBeNull();
  });

  it('only calls a night short when it is at least 30 min under the usual', () => {
    const { days, tasks } = twenty({ 2: 5, 4: 7, 6: 9, 8: 11, 10: 13 });
    const samples = days.map((_, i) => sleep(2026, 10, 10 + i, [2, 4, 6, 8, 10].includes(i + 1) ? 421 : 450));
    expect(run({ days, tasks, samples }).pattern).toBeNull();
  });
});

describe('words', () => {
  const ready = run(twenty({ 10: 16 }));
  const day = (estimate: number, residual: number, done: number, planned: number, sleepMin: number | null): CheckedDay => (
    { day: dayAt(2026, 10, 27), estimate, share: done / planned, matched: false, residual, done, planned, sleepMin }
  );

  it('states the finding', () => {
    expect(estimateStatement(ready)).toBe('The morning estimate matched 19 of your last 20 recorded days');
    expect(text(estimateReason(ready))).toBe('Higher estimates do go with more done.');
    expect(text(estimateReason({ ...ready, pattern: PATTERN }))).toBe('Higher estimates do go with more done. It tends to underrate you after a short night.');
    expect(estimateReason({ ...ready, pattern: PATTERN })[1]).toEqual({ text: 'It tends to underrate you after a short night', strong: true });
    expect(text(estimateReason({ ...ready, rise: 0.05 }))).toBe("Higher estimates haven't gone with more done so far.");
  });

  it('states the collecting page', () => {
    const c = run({ days: [record(2026, 10, 20, 50, 4), record(2026, 10, 21, 50, 4), record(2026, 10, 22, 50, 4), record(2026, 10, 23, 50, 4), record(2026, 10, 24, 50, 4), record(2026, 10, 25, 50, 4)], tasks: [] });
    expect(estimateStatement(c)).toBe('Too early to grade the estimate');
    expect(estimateReason(c)).toEqual([
      { text: 'It needs ' }, { text: '20 days', strong: true }, { text: " to know what's expected. There are 6 so far, so no day is called right or wrong yet." },
    ]);
    expect(estimateRowValue(c)).toBe('6 of 20 days');
  });

  it('words a miss with its facts', () => {
    expect(missRow(day(41, 0.2, 6, 7, 350), TZ)).toEqual({ title: 'Tue 27 Oct, did more than expected', detail: 'Estimate 41 after 5h 50 of sleep', value: '6 of 7' });
    expect(missRow(day(74, -0.3, 2, 6, null), TZ)).toEqual({ title: 'Tue 27 Oct, did less than expected', detail: 'Estimate 74', value: '2 of 6' });
    expect(missRow(day(74, 0.3, 2, 6, 360), TZ).detail).toBe('Estimate 74 after 6h 00 of sleep');
  });

  it('grades the estimate and never the person', () => {
    expect(READY_FOOT).toBe('This grades the estimate, not you. A day with little done is never counted against you, and nothing changes without your approval.');
    expect(collectingFoot()).toBe('This grades the estimate, not you. Saved only on this phone, and included when you export or delete your data.');
    const all = [estimateStatement(ready), text(estimateReason(ready)), text(estimateReason({ ...ready, pattern: PATTERN })), READY_FOOT, collectingFoot(), PATTERN,
      missRow(day(41, 0.2, 6, 7, 350), TZ).title, missRow(day(41, -0.2, 6, 7, 350), TZ).title];
    expect(all.join(' ')).not.toMatch(/check-?in/i);
    expect(all.join(' ')).not.toMatch(/\b(poor|bad|fail|failed|lazy|worse|worst|weak|behind|disappoint)/i);
  });
});

describe('chart summary and health signals', () => {
  it('says recorded days in the chart summary', () => {
    const ready = run(twenty({ 10: 16 }));
    expect(estimateSummary(ready)).toBe('20 recorded days. Each dot is a morning estimate against the share of the plan done. 19 fell inside the expected range. Use the list for every day.');
    const one = run({ days: [record(2026, 10, 20, 50, 4)], tasks: [] });
    expect(estimateSummary(one)).toBe('1 recorded day so far, each a dot of morning estimate against the share of the plan done. No expected range yet. Use the list for every day.');
    const six = run({ days: [1, 2, 3, 4, 5, 6].map(d => record(2026, 10, 20 + d, 50, 4)), tasks: [] });
    expect(estimateSummary(six)).toContain('6 recorded days so far, each a dot');
  });

  it('reads no health samples when signals are off, so no sleep or pattern is shown', () => {
    const { days, tasks } = twenty({ 2: 5, 4: 7, 6: 9, 8: 11, 10: 13 });
    const samples = days.map((_, i) => sleep(2026, 10, 10 + i, [2, 4, 6, 8, 10].includes(i + 1) ? 380 : 450));
    expect(run({ days, tasks, samples }).pattern).toBe(PATTERN);
    const off = run({ days, tasks, samples: samplesForCheck(false, samples) });
    expect(off.pattern).toBeNull();
    expect(off.days.every(d => d.sleepMin == null)).toBe(true);
    expect(samplesForCheck(true, samples)).toBe(samples);
  });
});

describe('routes', () => {
  const require = createRequire(import.meta.url);
  const root = join(__dirname, '..', 'src', 'app');
  const files = (dir: string, base = '.'): string[] =>
    readdirSync(join(dir), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(join(dir, e.name), `${base}/${e.name}`) : [`${base}/${e.name}`]));
  const resolve = (path: string) => {
    const { inMemoryContext } = require('expo-router/build/testing-library/context-stubs');
    const { getRoutes } = require('expo-router/build/getRoutes');
    const { getReactNavigationConfig } = require('expo-router/build/getReactNavigationConfig');
    const { getStateFromPath } = require('expo-router/build/fork/getStateFromPath');
    const ctx = inMemoryContext(Object.fromEntries(files(root).filter(f => /\.tsx$/.test(f)).map(f => [f, () => null])));
    return getStateFromPath(path, getReactNavigationConfig(getRoutes(ctx), false)).routes[0];
  };

  it('opens the estimate check, not the estimate metric page', () => {
    expect(resolve('/insight/estimate-check')).toMatchObject({ name: 'insight/estimate-check' });
    expect(resolve('/insight/estimate')).toMatchObject({ name: 'insight/[metric]', params: { metric: 'estimate' } });
  });
});
