/**
 * The dock's waveform. Each tick the newest level enters at the right, next to the thumb; every frame each bar
 * follows its own spring towards its target. Pure, so the frame callback and the tests run the same thing.
 */
import { stepSpring } from './spring-step';

export const BARS = 30;
/** Between the 100 ms microphone levels, so ticks fall between two real readings. */
export const TICK_MS = 55;
/** The `bar` spring of the spec sheet; `fabSpring.bar` is built from these. */
export const BAR_STIFFNESS = 420;
export const BAR_DAMPING_RATIO = 0.55;

export interface Wave {
  targets: number[];
  /** What is drawn, 0..1. */
  bars: number[];
  velocity: number[];
  sinceTick: number;
}

const zeros = (): number[] => {
  'worklet';
  const a: number[] = [];
  for (let i = 0; i < BARS; i++) a.push(0);
  return a;
};

export function restingWave(): Wave {
  'worklet';
  return { targets: zeros(), bars: zeros(), velocity: zeros(), sinceTick: 0 };
}

/** `still` (reduced motion) puts the bars on their targets, so there is still a sign that the phone is listening. */
export function stepWave(w: Wave, level: number, dtMs: number, still: boolean): Wave {
  'worklet';
  const dt = dtMs > 0 ? Math.min(dtMs, 64) : 0;
  let targets = w.targets;
  let sinceTick = w.sinceTick + dt;
  if (sinceTick >= TICK_MS) {
    sinceTick %= TICK_MS;
    targets = targets.slice(1);
    targets.push(level > 0 ? Math.min(level, 1) : 0);
  }
  if (still) return { targets, bars: targets.slice(), velocity: zeros(), sinceTick };
  const damping = 2 * BAR_DAMPING_RATIO * Math.sqrt(BAR_STIFFNESS);
  const bars: number[] = [];
  const velocity: number[] = [];
  for (let i = 0; i < BARS; i++) {
    const [x, v] = stepSpring(w.bars[i] ?? 0, w.velocity[i] ?? 0, targets[i] ?? 0, BAR_STIFFNESS, damping, dt);
    // A bar that hits an end of its track stops there.
    const inside = x >= 0 && x <= 1;
    bars.push(inside ? x : x < 0 ? 0 : 1);
    velocity.push(inside ? v : 0);
  }
  return { targets, bars, velocity, sinceTick };
}
