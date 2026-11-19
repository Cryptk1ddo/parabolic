import { describe, expect, it, vi } from 'vitest';
import { FLOW_SPIN_TIMING } from '../src/components/flow-timing';

/**
 * NumberFlow passes this easing to Reanimated's withTiming, which rejects a
 * plain JS function. The mock mirrors Easing.out(Easing.cubic) so we can
 * lock the curve without loading the native module.
 */
vi.mock('react-native-reanimated', () => {
  const cubic = (t: number) => t ** 3;
  const out = (fn: (t: number) => number) => (t: number) => 1 - fn(1 - t);
  return { Easing: { cubic, out } };
});

describe('FLOW_SPIN_TIMING', () => {
  it('keeps the 480 ms ease-out cubic, as a Reanimated easing', () => {
    expect(FLOW_SPIN_TIMING.duration).toBe(480);
    expect(FLOW_SPIN_TIMING.easing(0)).toBe(0);
    expect(FLOW_SPIN_TIMING.easing(1)).toBe(1);
    expect(FLOW_SPIN_TIMING.easing(0.5)).toBeCloseTo(0.875);
  });
});
