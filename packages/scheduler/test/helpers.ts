import { demoWorld, PROJECTS, type DemoWorld, type Scenario } from '@parabolic/fixtures';
import { createCapacityModel, type EngineInput } from '../src';

/** Tuesday 20 Oct 2026, a normal Rome day. */
export const REF = Date.UTC(2026, 9, 20, 10, 0);

export function world(opts: { scenario?: Scenario; clock?: string; timeZone?: string; ref?: number; adaptToHealth?: boolean } = {}): DemoWorld {
  return demoWorld(opts.ref ?? REF, opts);
}

export function inputFor(w: DemoWorld, patch: Partial<EngineInput> = {}): EngineInput {
  const tasks = patch.tasks ?? w.tasks;
  const settings = patch.settings ?? w.settings;
  const now = patch.now ?? w.now;
  return {
    events: w.events,
    lastProjectId: 'polymath',
    projectName: id => PROJECTS.find(p => p.id === id)?.name,
    ...patch,
    now,
    settings,
    tasks,
    capacity: patch.capacity ?? createCapacityModel({ samples: w.samples, reports: w.reports, events: w.events, settings, asOf: now }),
  };
}

/** Small deterministic PRNG (mulberry32) for generated test worlds. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
