/**
 * The engine benchmark, run on the phone (PAR-143). The same "full refresh" as `npm run bench`
 * (`packages/scheduler/bench/engine.bench.ts`), so the phone's numbers compare with Node's.
 * Results are durations only; the worlds it runs on are never kept or shown.
 */
import { BENCH_WORLDS, largeWorld } from '@parabolic/fixtures';
import {
  createCapacityModel, dailyBudget, energyCurve, lowCapacityAdjustments, planDays, rankNow, recommendNow, type EngineInput,
} from '@parabolic/scheduler';
import type { EngineSettings, FixedEvent, HealthSample, Instant, SubjectiveReport, Task } from '@parabolic/shared';
import { clockMs, summarise, type MarkSummary } from './marks';

/** What a refresh reads. The store has these fields; so does a fixture world. */
export interface BenchWorld { now: Instant; settings: EngineSettings; tasks: Task[]; events: FixedEvent[]; samples: HealthSample[]; reports: SubjectiveReport[] }

const HORIZON = 8;

/** Everything the app computes when its state changes, with no caching. */
export function fullRefresh(w: BenchWorld): void {
  const input: EngineInput = {
    now: w.now, settings: w.settings, tasks: w.tasks, events: w.events,
    capacity: createCapacityModel({ samples: w.samples, reports: w.reports, events: w.events, settings: w.settings, asOf: w.now }),
  };
  planDays(input, HORIZON, { budgetMin: dailyBudget(input.capacity.at(input.now).readiness) });
  rankNow(input);
  recommendNow(input);
  lowCapacityAdjustments(input);
  energyCurve(input.capacity, w.now, w.settings.timeZone);
}

/** Times `fn`: three warm-up runs, then at least `minRuns` and as many more as fit in `budgetMs`, up to `maxRuns`. */
export function measure(name: string, fn: () => void, opts: { minRuns?: number; maxRuns?: number; budgetMs?: number; clock?: () => number } = {}): MarkSummary {
  const { minRuns = 7, maxRuns = 100, budgetMs = 1000, clock = clockMs } = opts;
  for (let i = 0; i < 3; i++) fn();
  const times: number[] = [];
  const began = clock();
  while (times.length < minRuns || (times.length < maxRuns && clock() - began < budgetMs)) {
    const t0 = clock();
    fn();
    times.push(clock() - t0);
  }
  return summarise(name, times);
}

/** The fixture worlds of `npm run bench`, built for the given instant. */
export function benchWorlds(now: Instant): { name: string; world: BenchWorld }[] {
  return BENCH_WORLDS.map(({ name, copies }) => {
    const world = largeWorld(now, copies);
    return { name: `refresh.${name} (${world.tasks.length} tasks)`, world };
  });
}

/** The full refresh on the person's own data (named by its task count only) and on the fixture worlds. */
export function runBench(own: BenchWorld | null, opts?: Parameters<typeof measure>[2]): MarkSummary[] {
  const out: MarkSummary[] = [];
  if (own) out.push(measure(`refresh.own (${own.tasks.length} tasks)`, () => fullRefresh(own), opts));
  for (const { name, world } of benchWorlds(own?.now ?? Date.UTC(2026, 9, 20, 10, 0))) out.push(measure(name, () => fullRefresh(world), opts));
  return out;
}
