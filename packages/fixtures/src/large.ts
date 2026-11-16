/**
 * Large deterministic worlds for benchmarks and parity tests: the demo world with its task list repeated.
 * Every copy keeps the demo's dependency shape inside itself and varies a little, the same way every time.
 * Pure; no machine clock, zone or randomness.
 */
import type { Instant, Task } from '@parabolic/shared';
import { demoWorld, type DemoWorld, type Scenario } from './demo';
import { addDays } from './util';

/** Deterministic value in [0, 1) for a copy and a slot. */
function vary(copy: number, slot: number): number {
  const x = Math.sin(copy * 12.9898 + slot * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/**
 * The demo world with `copies` task lists (23 tasks each). Copy 0 is the demo itself; later copies get
 * ids suffixed `~n`, dependencies inside their own copy, and shifted importance, urgency, estimates and deadlines.
 */
export function largeWorld(ref: Instant, copies: number, opts: { timeZone?: string; clock?: string; scenario?: Scenario } = {}): DemoWorld {
  const base = demoWorld(ref, opts);
  const tz = base.settings.timeZone;
  const tasks: Task[] = [...base.tasks];
  for (let c = 1; c < copies; c++) {
    base.tasks.forEach((t, i) => {
      const estimateMin = clamp(Math.round((t.estimateMin * (0.6 + vary(c, i) * 0.9)) / 5) * 5, 10, 180);
      tasks.push({
        ...t,
        id: `${t.id}~${c}`,
        title: `${t.title} (${c})`,
        importance: clamp(Math.round(t.importance + (vary(c, i + 100) - 0.5) * 40), 0, 100),
        urgency: clamp(Math.round(t.urgency + (vary(c, i + 200) - 0.5) * 40), 0, 100),
        estimateMin,
        baseEstimateMin: estimateMin,
        deadline: t.deadline == null ? undefined : addDays(t.deadline, c % 9, tz),
        dependsOn: t.dependsOn.map(id => `${id}~${c}`),
        steps: t.steps.map(s => ({ ...s, id: `${s.id}~${c}` })),
      });
    });
  }
  return { ...base, tasks };
}

/** The three worlds every benchmark and parity check runs on. */
export const BENCH_WORLDS = [
  { name: 'demo', copies: 1 },
  { name: 'heavy', copies: 10 },
  { name: 'extreme', copies: 50 },
] as const;
