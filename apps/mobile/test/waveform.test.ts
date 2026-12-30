import { describe, expect, it } from 'vitest';
import { stepSpring } from '../src/state/spring-step';
import { BARS, TICK_MS, restingWave, stepWave, type Wave } from '../src/state/waveform';

const run = (w: Wave, level: number, ms: number, dt = 11, still = false) => {
  for (let t = 0; t < ms; t += dt) w = stepWave(w, level, dt, still);
  return w;
};

describe('stepSpring', () => {
  it('counts a long frame gap as 64 ms', () => {
    expect(stepSpring(0, 0, 1, 420, 22, 5000)).toEqual(stepSpring(0, 0, 1, 420, 22, 64));
  });
});

describe('stepWave', () => {
  it('brings a loud reading in at the right-hand bar and moves it left one bar per tick', () => {
    let w = stepWave(restingWave(), 1, TICK_MS, false);
    expect(w.targets[BARS - 1]).toBe(1);
    expect(w.targets.slice(0, -1).every((t) => t === 0)).toBe(true);
    for (let i = 1; i < 5; i++) {
      w = stepWave(w, 0, TICK_MS, false);
      expect(w.targets.indexOf(1)).toBe(BARS - 1 - i);
    }
  });

  it('lets a bar overshoot its level, then settle on it', () => {
    let w = restingWave();
    let peak = 0;
    for (let i = 0; i < 200; i++) {
      w = stepWave(w, 0.5, 8, false);
      peak = Math.max(peak, w.bars[BARS - 1] ?? 0);
    }
    expect(peak).toBeGreaterThan(0.52);
    expect(w.bars[BARS - 1]).toBeCloseTo(0.5, 3);
  });

  it('keeps levels and drawn bars between 0 and 1', () => {
    let w = restingWave();
    for (const level of [7, 7, -3, 7, Number.NaN, 7]) {
      w = run(w, level, 110);
      expect([...w.targets, ...w.bars].every((b) => b >= 0 && b <= 1)).toBe(true);
    }
  });

  it('stays finite over 200 ms and 5 s frame gaps', () => {
    let w = run(restingWave(), 0.8, 300);
    for (const dt of [200, 5000, 200, 5000]) {
      w = stepWave(w, 0.8, dt, false);
      expect([...w.bars, ...w.velocity, w.sinceTick].every(Number.isFinite)).toBe(true);
    }
    expect(w.sinceTick).toBeLessThan(TICK_MS);
  });

  it('draws silence flat', () => {
    expect(run(restingWave(), 0, 2000).bars).toEqual(restingWave().bars);
  });

  it('puts the bars straight on their levels with reduced motion', () => {
    const w = run(restingWave(), 0.6, 200, 11, true);
    expect(w.bars).toEqual(w.targets);
    expect(w.bars[BARS - 1]).toBe(0.6);
  });

  it('leaves the wave it was given untouched', () => {
    const w = restingWave();
    stepWave(w, 1, TICK_MS, false);
    expect(w).toEqual(restingWave());
  });
});
