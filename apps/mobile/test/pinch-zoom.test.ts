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

  it('scales a layout at the committed zoom so it matches the live zoom', () => {
    expect(pinchScaleY(2, 1)).toBe(2);
    expect(pinchScaleY(1, 1)).toBe(1);
    expect(pinchScaleY(1.5, 2)).toBeCloseTo(0.75);
  });
});
