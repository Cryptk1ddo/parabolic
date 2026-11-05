import { describe, expect, it } from 'vitest';
import { DETENT_STEPS, frictionStep, give, tensionOf } from '../src/state/detent';

describe('a detent', () => {
  it('follows the finger at first, then ever more slowly, and never reaches its limit', () => {
    expect(give(0, 24)).toBe(0);
    expect(give(-10, 24)).toBe(0);
    expect(give(2, 24)).toBeCloseTo(1.05, 1);
    expect(give(36, 24) - give(18, 24)).toBeLessThan(give(18, 24));
    expect(give(10_000, 24)).toBeLessThan(24);
  });

  it('moves about 11 pt for 36 pt of finger just before it breaks', () => {
    expect(give(35.9, 24)).toBeGreaterThan(10);
    expect(give(35.9, 24)).toBeLessThan(12);
  });

  it('is fully tense at the break and slack when pushed the other way', () => {
    expect(tensionOf(18, 36)).toBe(0.5);
    expect(tensionOf(50, 36)).toBe(1);
    expect(tensionOf(-5, 36)).toBe(0);
  });

  it('ticks evenly on the way to the break and not at rest', () => {
    expect(frictionStep(0)).toBe(0);
    expect(frictionStep(0.16)).toBe(0);
    expect(frictionStep(0.5)).toBe(3);
    expect(frictionStep(0.99)).toBe(DETENT_STEPS - 1);
    expect(frictionStep(1)).toBe(DETENT_STEPS);
  });
});
