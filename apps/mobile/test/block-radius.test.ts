import { describe, expect, it } from 'vitest';
import { BLOCK_RADIUS_MAX, BLOCK_RADIUS_MIN, blockRadius } from '../src/components/day/block-radius';

describe('blockRadius', () => {
  it('is 18% of the shorter side in the mid range', () => {
    expect(blockRadius(336, 45)).toBeCloseTo(8.1);
    expect(blockRadius(200, 40)).toBeCloseTo(7.2);
  });

  it('uses the shorter side, so a wide short block stays tight', () => {
    expect(blockRadius(400, 13)).toBeCloseTo(13 * 0.18);
    expect(blockRadius(20, 300)).toBeCloseTo(20 * 0.18);
  });

  it('clamps to 2px and 12px', () => {
    expect(blockRadius(8, 8)).toBe(BLOCK_RADIUS_MIN);
    expect(blockRadius(400, 400)).toBe(BLOCK_RADIUS_MAX);
  });

  it('treats non-positive sizes as empty', () => {
    expect(blockRadius(0, 80)).toBe(BLOCK_RADIUS_MIN);
    expect(blockRadius(-10, 40)).toBe(BLOCK_RADIUS_MIN);
  });
});
