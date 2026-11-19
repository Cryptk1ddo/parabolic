import { describe, expect, it } from 'vitest';
import { FOCUS_GAP, ZOOM_MAX, ZOOM_MIN, createFocusCamera, fabTapMinute } from '../src/state/create-focus';

const PER = 56 / 60;
const base = {
  startMin: 14 * 60,
  endMin: 15 * 60,
  currentZoom: 1,
  perMinute: PER,
  gridTop: 160,
  windowHeight: 800,
  keyboardHeight: 300,
  sheetHeight: 220,
  dayMin: 24 * 60,
  zoomMin: ZOOM_MIN,
  zoomMax: ZOOM_MAX,
  gap: FOCUS_GAP,
};

describe('createFocusCamera', () => {
  it('scrolls so the draft sits just above the sheet, without changing a zoom that already fits', () => {
    const cam = createFocusCamera(base);
    expect(cam.zoom).toBe(1);
    const endY = base.endMin * PER * cam.zoom - cam.scroll + base.gridTop;
    const sheetTop = base.windowHeight - base.keyboardHeight - base.sheetHeight;
    expect(endY + FOCUS_GAP).toBeCloseTo(sheetTop, 5);
    expect(cam.scroll).toBeGreaterThan(0);
  });

  it('zooms out when the block cannot fit in the space above the sheet', () => {
    const cam = createFocusCamera({
      ...base,
      startMin: 8 * 60,
      endMin: 16 * 60,
      windowHeight: 1000,
      keyboardHeight: 300,
      sheetHeight: 200,
    });
    const visible = 1000 - 300 - 200 - 160;
    expect(cam.zoom).toBeLessThan(1);
    expect(cam.zoom).toBeGreaterThan(ZOOM_MIN);
    const blockH = (16 * 60 - 8 * 60) * PER * cam.zoom;
    expect(blockH + FOCUS_GAP).toBeLessThanOrEqual(visible + 0.5);
  });

  it('never scrolls above the top of the day', () => {
    const cam = createFocusCamera({ ...base, startMin: 0, endMin: 60, keyboardHeight: 0, sheetHeight: 0, gridTop: 100, windowHeight: 2000 });
    expect(cam.scroll).toBe(0);
    expect(cam.zoom).toBe(1);
  });

  it('clamps zoom to the minimum', () => {
    const cam = createFocusCamera({
      ...base, startMin: 0, endMin: 24 * 60, windowHeight: 500, keyboardHeight: 300, sheetHeight: 200, currentZoom: 2,
    });
    expect(cam.zoom).toBe(ZOOM_MIN);
    expect(cam.scroll).toBeGreaterThanOrEqual(0);
  });
});

describe('fabTapMinute', () => {
  it('picks the next half hour on today', () => {
    expect(fabTapMinute(13 * 60 + 54, 24 * 60, true)).toBe(14 * 60);
    expect(fabTapMinute(14 * 60, 24 * 60, true)).toBe(14 * 60 + 30);
  });

  it('uses 09:00 on another day and keeps a one-hour draft inside the day', () => {
    expect(fabTapMinute(0, 24 * 60, false)).toBe(9 * 60);
    expect(fabTapMinute(23 * 60 + 50, 24 * 60, true)).toBe(23 * 60);
  });
});
