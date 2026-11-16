import { beforeEach, describe, expect, it } from 'vitest';
import { demoWorld } from '@parabolic/fixtures';
import { fullRefresh, measure, runBench } from '../src/state/dev-bench';
import { clearMarks, endStartup, formatMarks, markSummaries, quantile, record, setMarksOn, summarise, timed, timedAsync } from '../src/state/marks';

describe('timing marks', () => {
  beforeEach(() => { clearMarks(); endStartup(); setMarksOn(false); });

  it('records nothing after start-up while the switch is off', async () => {
    record('engine.plan', 4);
    expect(timed('engine.rank', () => 7)).toBe(7);
    expect(await timedAsync('db.transaction', async () => 'done')).toBe('done');
    expect(markSummaries()).toEqual([]);
  });

  it('records a duration per call while the switch is on, and returns what the work returned', async () => {
    setMarksOn(true);
    expect(timed('engine.rank', () => 7)).toBe(7);
    expect(await timedAsync('db.transaction', async () => 'done')).toBe('done');
    const names = markSummaries().map(m => m.name);
    expect(names).toEqual(['db.transaction', 'engine.rank']);
    for (const m of markSummaries()) { expect(m.count).toBe(1); expect(m.median).toBeGreaterThanOrEqual(0); }
  });

  it('records the time of work that throws, and lets the error through', () => {
    setMarksOn(true);
    expect(() => timed('engine.plan', () => { throw new Error('no'); })).toThrow('no');
    expect(markSummaries()[0]?.count).toBe(1);
  });

  it('summarises with nearest-rank median and 95th percentile, and keeps counting past what it stores', () => {
    setMarksOn(true);
    for (let i = 1; i <= 250; i++) record('engine.plan', i);
    const [m] = markSummaries();
    expect(m).toMatchObject({ name: 'engine.plan', count: 250, last: 250, max: 250 });
    // The last 200 are kept: 51 to 250.
    expect(m?.median).toBe(150);
    expect(m?.p95).toBe(240);
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2);
    expect(summarise('x', []).median).toBeNaN();
  });

  it('ignores durations that are not a time', () => {
    setMarksOn(true);
    record('engine.plan', NaN);
    record('engine.plan', -1);
    expect(markSummaries()).toEqual([]);
  });

  it('writes a table of names and numbers only', () => {
    setMarksOn(true);
    record('health.read', 812.4);
    const text = formatMarks('Timings', markSummaries());
    expect(text.split('\n')).toHaveLength(3);
    expect(text).toContain('health.read');
    expect(text).toContain('812');
  });
});

describe('engine benchmark on the phone', () => {
  const now = Date.UTC(2026, 9, 20, 10, 0);

  it('runs at least the minimum number of times and stops at the maximum', () => {
    let calls = 0;
    let t = 0;
    const m = measure('x', () => { calls++; }, { minRuns: 5, maxRuns: 9, budgetMs: 1e9, clock: () => (t += 2) });
    expect(m.count).toBe(9);
    expect(calls).toBe(12); // three warm-up runs first
    expect(m.median).toBe(2);
  });

  it('times the own world and the three fixture worlds, named by task count only', () => {
    const w = demoWorld(now);
    const rows = runBench(w, { minRuns: 1, maxRuns: 1, budgetMs: 0 });
    expect(rows.map(r => r.name)).toEqual(['refresh.own (23 tasks)', 'refresh.demo (23 tasks)', 'refresh.heavy (230 tasks)', 'refresh.extreme (1150 tasks)']);
    expect(JSON.stringify(rows)).not.toContain(w.tasks[0]?.title ?? 'no title');
  });

  it('leaves the world it is given unchanged', () => {
    const w = demoWorld(now);
    const before = JSON.stringify(w);
    fullRefresh(w);
    expect(JSON.stringify(w)).toBe(before);
  });
});
