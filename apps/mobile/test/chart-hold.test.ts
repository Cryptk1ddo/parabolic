import { describe, expect, it } from 'vitest';
import { hintSlot, initialChartMode, nearestIndex } from '../src/state/chart-hold';

describe('initialChartMode', () => {
  it('draws neither pane until the screen reader check resolves', () => {
    expect(initialChartMode(null)).toBeNull();
  });
  it('starts on the list when a screen reader is on', () => {
    expect(initialChartMode(true)).toBe('list');
  });
  it('starts on the chart when no screen reader is on', () => {
    expect(initialChartMode(false)).toBe('chart');
  });
});

describe('nearestIndex', () => {
  const xs = [10, 30, 50, 90];

  it('returns the item whose position is closest to the finger', () => {
    expect(nearestIndex(28, xs)).toBe(1);
    expect(nearestIndex(71, xs)).toBe(3);
    expect(nearestIndex(50, xs)).toBe(2);
  });

  it('picks the earlier item when the finger is exactly halfway between two', () => {
    expect(nearestIndex(20, xs)).toBe(0);
    expect(nearestIndex(70, xs)).toBe(2);
  });

  it('snaps to the first item when the finger is before it', () => {
    expect(nearestIndex(-40, xs)).toBe(0);
  });

  it('snaps to the last item when the finger is past it', () => {
    expect(nearestIndex(500, xs)).toBe(3);
  });

  it('returns -1 for an empty list, so nothing is held', () => {
    expect(nearestIndex(12, [])).toBe(-1);
  });

  it('returns 0 for a single item', () => {
    expect(nearestIndex(999, [42])).toBe(0);
  });

  it('works for a vertical axis listed top to bottom', () => {
    expect(nearestIndex(118, [0, 60, 120, 180])).toBe(2);
  });
});

describe('hintSlot', () => {
  it('keeps what the chart is about after the first hold, and drops only "hold to read"', () => {
    expect(hintSlot({ hint: 'hold to read', lead: 'Last 14 nights', readout: '', seen: false, mode: 'chart' })).toBe('Last 14 nights · hold to read');
    expect(hintSlot({ hint: 'hold to read', lead: 'Last 14 nights', readout: '', seen: true, mode: 'chart' })).toBe('Last 14 nights');
    expect(hintSlot({ hint: 'hold to read', lead: 'Last 14 nights', readout: '', seen: false, mode: 'list' })).toBe('Last 14 nights');
  });
  it('shows what is held in place of both', () => {
    expect(hintSlot({ hint: 'hold to read', lead: 'Last 14 nights', readout: '7h 12m', seen: false, mode: 'chart' })).toBe('7h 12m');
  });
  it('has no slot without a readout, unless there is a hint to show', () => {
    expect(hintSlot({ hint: 'hold to read', seen: false, mode: 'chart' })).toBe('hold to read');
    expect(hintSlot({ hint: 'hold to read', seen: true, mode: 'chart' })).toBeNull();
    expect(hintSlot({ readout: '', seen: true, mode: 'chart' })).toBe('');
  });
});

describe('a fast slide across a chart', () => {
  it('shows only the newest position once per frame, and picks up again on the next frame', async () => {
    const { latestOnly } = await import('../src/state/chart-hold');
    const shown: number[] = [];
    const frames: (() => void)[] = [];
    const show = latestOnly<number>(v => shown.push(v), run => frames.push(run));
    show(1); show(2); show(3);
    expect(frames).toHaveLength(1);
    frames.shift()?.();
    expect(shown).toEqual([3]);
    show(-1);
    frames.shift()?.();
    expect(shown).toEqual([3, -1]);
  });
});
