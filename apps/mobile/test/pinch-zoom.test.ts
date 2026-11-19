import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ZOOM_MAX, ZOOM_MIN, clampZoom, pinchAnchorMin, pinchScaleY, pinchScrollY } from '../src/state/pinch-zoom';

const PER = 56 / 60;
const gridTop = 160;
const focalY = 400;

describe('pinch zoom', () => {
  it('keeps the minute under the fingers when the zoom changes', () => {
    const scroll = 800;
    const zoom = 1;
    const anchor = pinchAnchorMin(scroll, focalY, gridTop, PER, zoom);
    for (const z of [0.6, 1, 1.5, 2.4, 3.2]) {
      const next = pinchScrollY(anchor, PER, z, gridTop, focalY);
      expect(pinchAnchorMin(next, focalY, gridTop, PER, z)).toBeCloseTo(anchor, 8);
    }
  });

  it('clamps to the allowed range', () => {
    expect(clampZoom(0.1)).toBe(ZOOM_MIN);
    expect(clampZoom(9)).toBe(ZOOM_MAX);
    expect(clampZoom(1.2)).toBe(1.2);
  });

  it('keeps the default bounds as literals inside the worklet, not as default arguments of the module consts', () => {
    // Default args of ZOOM_MIN/ZOOM_MAX are not captured on the UI runtime.
    const src = readFileSync(new URL('../src/state/pinch-zoom.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/function clampZoom\([^)]*=\s*ZOOM_/);
    expect(ZOOM_MIN).toBe(0.6);
    expect(ZOOM_MAX).toBe(3.2);
  });

  it('scales a layout at the committed zoom so it matches the live zoom', () => {
    expect(pinchScaleY(2, 1)).toBe(2);
    expect(pinchScaleY(1, 1)).toBe(1);
    expect(pinchScaleY(1.5, 2)).toBeCloseTo(0.75);
  });
});
