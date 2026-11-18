/**
 * Engine benchmark (PAR-142). Run with `npm run bench`; not part of `npm run ci`.
 * Prints median and 95th percentile per entry point over three fixed worlds. It reports and never fails:
 * timings depend on the machine. Numbers from Node are not numbers from the phone (see PAR-143).
 */
import { performance } from 'node:perf_hooks';
import { it } from 'vitest';
import { BENCH_WORLDS, largeWorld, type DemoWorld } from '@parabolic/fixtures';
import { HOUR, fromWall } from '@parabolic/shared';
import {
  capacityParts, createCapacityModel, dailyBudget, defaultWeights, energyCurve, hypothesisFeatures, lowCapacityAdjustments,
  findDeadlineConflict, planDays, proposeCalibration, rankNow, recommendNow, type CalibrationCheckIn, type CalibrationSession, type EngineInput,
} from '../src';
import { planDaysGuarded } from '../test/plan-guarded';

const REF = Date.UTC(2026, 9, 20, 10, 0);
/** The app plans this many days ahead (`HORIZON` in `apps/mobile/src/state/engine.ts`). */
const HORIZON = 8;
const BUDGET_MS = 1500;
const MIN_RUNS = 7;
const MAX_RUNS = 400;

interface Row { world: string; name: string; runs: number; median: number; p95: number }
const rows: Row[] = [];
/** Sizes of what would cross a native boundary, printed under the table. */
const bytes: string[] = [];
/** What the worlds contain, where that decides what a row measures. */
const notes: string[] = [];

/** Sorted-sample quantile, nearest rank. */
const quantile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] ?? NaN;

function measure(world: string, name: string, fn: () => unknown): void {
  for (let i = 0; i < 3; i++) fn(); // warm up
  const times: number[] = [];
  const began = performance.now();
  while (times.length < MIN_RUNS || (times.length < MAX_RUNS && performance.now() - began < BUDGET_MS)) {
    const t0 = performance.now();
    fn();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  rows.push({ world, name, runs: times.length, median: quantile(times, 0.5), p95: quantile(times, 0.95) });
}

const capacityInputs = (w: DemoWorld) => ({ samples: w.samples, reports: w.reports, events: w.events, settings: w.settings, asOf: w.now });
const engineInput = (w: DemoWorld): EngineInput => ({
  now: w.now, settings: w.settings, tasks: w.tasks, events: w.events, lastProjectId: 'polymath', capacity: createCapacityModel(capacityInputs(w)),
});

/** Everything the app computes when its state changes: a fresh model, the plan, the ranking, adjustments and the curve. */
function fullRefresh(w: DemoWorld): void {
  const input = engineInput(w);
  planDays(input, HORIZON, { budgetMin: dailyBudget(input.capacity.at(input.now).readiness) });
  rankNow(input);
  recommendNow(input);
  lowCapacityAdjustments(input);
  energyCurve(input.capacity, w.now, w.settings.timeZone);
}

/** Seeded history for calibration: outcomes and check-in energy follow sleep and HRV points, with noise. */
function history(n: number): { sessions: CalibrationSession[]; checkIns: CalibrationCheckIn[]; now: number } {
  let s = 7;
  const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const t0 = fromWall(2026, 1, 1, 8, 0, 'Europe/Rome');
  const draw = () => ({ sleep: (r() * 2 - 1) * 20, hrv: (r() * 2 - 1) * 10 });
  const p = (pts: { sleep: number; hrv: number }) => 0.5 + 0.01 * (1.8 * pts.sleep + pts.hrv);
  const sessions = Array.from({ length: n }, (_, i) => {
    const points = draw();
    return { id: `s${String(i).padStart(5, '0')}`, startedAt: t0 + i * 6 * HOUR, y: (p(points) > r() ? 1 : 0) as 0 | 1, points, hypotheses: {} };
  });
  const checkIns = Array.from({ length: Math.ceil(n / 4) }, (_, i) => {
    const points = draw();
    return { id: `c${String(i).padStart(5, '0')}`, recordedAt: t0 + i * 24 * HOUR, energy: Math.round(100 * p(points)), points, hypotheses: {} };
  });
  return { sessions, checkIns, now: t0 + (n + 4) * 6 * HOUR };
}

const fmt = (ms: number) => (ms >= 100 ? ms.toFixed(0) : ms >= 10 ? ms.toFixed(1) : ms.toFixed(3)).padStart(9);

it('engine benchmark', () => {
  for (const { name, copies } of BENCH_WORLDS) {
    const w = largeWorld(REF, copies);
    const input = engineInput(w);
    const world = `${name} (${w.tasks.length} tasks)`;
    measure(world, 'full refresh', () => fullRefresh(w));
    measure(world, `planDays(${HORIZON}), budgeted`, () => planDays(input, HORIZON, { budgetMin: dailyBudget(input.capacity.at(input.now).readiness) }));
    measure(world, `planDays(${HORIZON}), no budget`, () => planDays(input, HORIZON));
    // The PAR-153 prototype, for comparison. Not part of the engine.
    measure(world, `guarded prototype(${HORIZON}), budgeted`, () => planDaysGuarded(input, HORIZON, { budgetMin: dailyBudget(input.capacity.at(input.now).readiness) }));
    // The real PAR-153 check (`findDeadlineConflict`), as the app calls it: one `planDays`, then more only when something would be late.
    const budgeted = { budgetMin: dailyBudget(input.capacity.at(input.now).readiness) };
    const found = findDeadlineConflict(input, HORIZON, budgeted);
    notes.push(`${world}: findDeadlineConflict ${found ? `finds a conflict (${found.late.length} late, ${found.slip.length} to slip)` : 'finds none'}`);
    measure(world, `findDeadlineConflict(${HORIZON}), real`, () => findDeadlineConflict(input, HORIZON, budgeted));
    measure(world, 'rankNow', () => rankNow(input));
    // Only a low-capacity day does any work here, so this one runs on the short-sleep variant of the world.
    const tired = engineInput(largeWorld(REF, copies, { scenario: 'short_sleep', clock: '08:40' }));
    measure(world, 'lowCapacityAdjustments', () => lowCapacityAdjustments(tired));
    // What a native engine would pay before it computes anything: the input written out and the plan read back.
    // This is the JavaScript half only (the native side parses and writes too), so it is the least a call could cost.
    const wire = { now: w.now, settings: w.settings, tasks: w.tasks, events: w.events, samples: w.samples, reports: w.reports };
    const planOut = planDays(input, HORIZON, { budgetMin: dailyBudget(input.capacity.at(input.now).readiness) });
    const planText = JSON.stringify(planOut);
    bytes.push(`${world}: input ${(JSON.stringify(wire).length / 1024).toFixed(0)} KB, plan ${(planText.length / 1024).toFixed(0)} KB as JSON`);
    measure(world, 'boundary: write input, read plan', () => { JSON.stringify(wire); JSON.parse(planText); });
  }

  // These do not depend on the task count: one world is enough.
  const w = largeWorld(REF, 1);
  const world = `health (${w.samples.length} samples)`;
  measure(world, 'createCapacityModel', () => createCapacityModel(capacityInputs(w)));
  measure(world, 'capacityParts', () => capacityParts(capacityInputs(w), w.now));
  const model = createCapacityModel(capacityInputs(w));
  measure(world, 'energyCurve', () => energyCurve(model, w.now, w.settings.timeZone));
  measure(world, 'hypothesisFeatures', () => hypothesisFeatures(w.samples, w.now, w.settings.timeZone));
  for (const n of [200, 2000]) {
    const h = history(n);
    const current = defaultWeights(['sleep', 'hrv']);
    const outcome = proposeCalibration({ ...h, current, timeZone: 'Europe/Rome' });
    measure(`calibration (${n} sessions, ${outcome.status === 'proposed' ? 'proposed' : outcome.why})`, 'proposeCalibration', () =>
      proposeCalibration({ ...h, current, timeZone: 'Europe/Rome' }));
  }

  const lines = [`Engine benchmark · Node ${process.version} · ${process.platform} ${process.arch} · milliseconds`, ''];
  let last = '';
  for (const r of rows) {
    if (r.world !== last) lines.push(`${last ? '\n' : ''}${r.world}`, `  ${'operation'.padEnd(28)}${'median'.padStart(9)}${'p95'.padStart(9)}${'runs'.padStart(6)}`);
    last = r.world;
    lines.push(`  ${r.name.padEnd(28)}${fmt(r.median)}${fmt(r.p95)}${String(r.runs).padStart(6)}`);
  }
  lines.push('', 'Across a native boundary (JSON)', ...bytes.map(b => `  ${b}`), '', 'What the worlds hold', ...notes.map(n => `  ${n}`));
  console.log(lines.join('\n'));
}, 600_000);
