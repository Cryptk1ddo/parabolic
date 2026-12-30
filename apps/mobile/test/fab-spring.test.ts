import { describe, expect, it, vi } from 'vitest';
import { fabSpring } from '../src/design/motion';
import { withMomentum } from '../src/design/momentum';
import { BAR_DAMPING_RATIO, BAR_STIFFNESS } from '../src/state/waveform';

vi.mock('react-native', () => ({ Platform: { OS: 'android' }, Vibration: { vibrate() {} } }));
vi.mock('expo-haptics', () => ({}));
// Without the UI thread: the factory's object is the animation, and the test plays Reanimated's part.
vi.mock('react-native-reanimated', () => ({
  ReduceMotion: { System: 'system' },
  defineAnimation: (_start: unknown, factory: () => unknown) => factory(),
}));

interface Anim {
  current: number; velocity: number; finished?: boolean; reduceMotion?: boolean;
  callback?(finished?: boolean): void;
  onStart(a: Anim, value: number, now: number, previous: Anim | null): void;
  onFrame(a: Anim, now: number): boolean;
}
type Options = Parameters<typeof withMomentum>[2];
const SPRING = fabSpring.shell;
const FRAME = 16;
const make = (to: number, o?: Options, s = SPRING) => withMomentum(to, s, o) as unknown as Anim;

/** One shared value: assigning a new animation hands it the old one, as `valueSetter` does. */
function shared(value: number) {
  let now = 1000;
  let anim: Anim | null = null;
  return {
    get value() { return value; },
    get velocity() { return anim?.velocity ?? 0; },
    set(next: Anim) {
      next.onStart(next, value, now, anim);
      anim = next;
    },
    frame() {
      now += FRAME;
      if (!anim || anim.finished) return true;
      const done = anim.onFrame(anim, now);
      value = anim.current;
      if (done) { anim.finished = true; anim.callback?.(true); }
      return done;
    },
    frames(n: number) {
      const seen: number[] = [];
      for (let i = 0; i < n; i++) { this.frame(); seen.push(value); }
      return seen;
    },
  };
}

describe('withMomentum', () => {
  it('keeps going for a moment when sent back, then turns', () => {
    const x = shared(0);
    x.set(make(1));
    x.frames(5);
    const from = x.value;
    const speed = x.velocity;
    expect(speed).toBeGreaterThan(0);
    x.set(make(0));
    expect(x.velocity).toBe(speed);
    const seen = x.frames(60);
    expect(seen[0]).toBeGreaterThan(from);
    expect(Math.min(...seen)).toBeLessThan(from);
  });

  it('lets the old motion continue through the delay and takes over its velocity', () => {
    const x = shared(0);
    x.set(make(1));
    x.frames(3);
    const twin = shared(0);
    twin.set(make(1));
    twin.frames(3);
    x.set(make(0, { delayMs: 40 }));
    for (let i = 0; i < 2; i++) {
      x.frame();
      twin.frame();
      expect(x.value).toBeCloseTo(twin.value, 10);
      expect(x.velocity).toBeCloseTo(twin.velocity, 10);
    }
    const atDelayEnd = x.value;
    x.frame();
    expect(x.value).toBeGreaterThan(atDelayEnd);
  });

  it('holds still through the delay when nothing was moving', () => {
    const x = shared(0.3);
    x.set(make(1, { delayMs: 40 }));
    expect(x.frames(2)).toEqual([0.3, 0.3]);
    x.frame();
    expect(x.value).toBeGreaterThan(0.3);
  });

  it('lands exactly on the target and reports it', () => {
    const done = vi.fn();
    const x = shared(0);
    x.set(make(332, { done }));
    x.frames(200);
    expect(x.value).toBe(332);
    expect(x.velocity).toBe(0);
    expect(done).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('adds a velocity of its own, even towards where the value already is', () => {
    const x = shared(1);
    x.set(make(1, { velocity: 6 }));
    expect(x.frame()).toBe(false);
    expect(x.value).toBeGreaterThan(1);
    x.frames(200);
    expect(x.value).toBe(1);
  });

  it('ignores the velocity of an animation that has finished', () => {
    const x = shared(0);
    x.set({ current: 0, velocity: 9, finished: true, onStart() {}, onFrame: () => true });
    x.set(make(1));
    expect(x.velocity).toBe(0);
  });

  it('uses the new spring when retargeted to the same value', () => {
    const slow = shared(0);
    const fast = shared(0);
    for (const x of [slow, fast]) {
      x.set(make(1));
      x.frames(2);
    }
    slow.set(make(1, undefined, fabSpring.ring));
    fast.set(make(1, undefined, fabSpring.press));
    slow.frames(3);
    fast.frames(3);
    expect(fast.value).toBeGreaterThan(slow.value);
  });

  it('lands at once with reduced motion, without waiting for the delay', () => {
    const x = shared(0);
    const a = make(1, { delayMs: 500, velocity: 6 });
    a.reduceMotion = true;
    x.set(a);
    expect(x.frame()).toBe(true);
    expect(x.value).toBe(1);
  });
});

describe('fabSpring', () => {
  it('matches the spec sheet', () => {
    const sheet = { press: 42.0, ring: 32.2, shell: 25.7, orb: 23.8, level: 19.1, bar: 22.5, drag: 35.6, lock: 24.5, back: 36.5, card: 29.6, row: 27.2 };
    expect(Object.keys(fabSpring)).toEqual(Object.keys(sheet));
    for (const [name, damping] of Object.entries(sheet)) {
      const s = fabSpring[name as keyof typeof sheet];
      expect(Math.abs(s.damping - damping), name).toBeLessThan(0.1);
      expect(s.mass).toBe(1);
    }
    expect([fabSpring.bar.stiffness, fabSpring.bar.damping]).toEqual([BAR_STIFFNESS, 2 * BAR_DAMPING_RATIO * Math.sqrt(BAR_STIFFNESS)]);
  });
});
