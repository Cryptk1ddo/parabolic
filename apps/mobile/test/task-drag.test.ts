import { describe, expect, it } from 'vitest';
import { liveBounds, proposedStartMs, TASK_SNAP_MIN } from '../src/components/day/task-drag';

const DAY = 24 * 60;

describe('liveBounds', () => {
  it('snaps a move to 15 minutes and keeps the length', () => {
    const b = liveBounds(10 * 60, 60, DAY, 'move', 22);
    expect(b).toEqual({ startMin: 10 * 60 + 15, endMin: 11 * 60 + 15, delta: 15 });
    expect(b.endMin - b.startMin).toBe(60);
  });

  it('does not leave the day', () => {
    expect(liveBounds(30, 60, DAY, 'move', -60).startMin).toBe(0);
    const late = liveBounds(DAY - 30, 60, DAY, 'move', 60);
    expect(late.endMin).toBe(DAY);
    expect(late.startMin).toBe(DAY - 60);
  });

  it('resizes the start edge and keeps the end fixed, with a 15-minute minimum', () => {
    const b = liveBounds(10 * 60, 60, DAY, 'start', 20);
    expect(b.startMin).toBe(10 * 60 + 15);
    expect(b.endMin).toBe(11 * 60);
    const tight = liveBounds(10 * 60, 60, DAY, 'start', 200);
    expect(tight.startMin).toBe(11 * 60 - TASK_SNAP_MIN);
    expect(tight.endMin).toBe(11 * 60);
  });

  it('resizes the end edge and keeps the start fixed', () => {
    const b = liveBounds(10 * 60, 60, DAY, 'end', 20);
    expect(b.startMin).toBe(10 * 60);
    expect(b.endMin).toBe(11 * 60 + 15);
    expect(b.delta).toBe(15);
    const cap = liveBounds(DAY - 90, 60, DAY, 'end', 120);
    expect(cap.endMin).toBe(DAY);
    expect(cap.startMin).toBe(DAY - 90);
  });
});

describe('proposedStartMs', () => {
  const start = 1_000_000;
  const end = start + 60 * 60_000;
  it('shifts the start by the snapped delta for every kind, so the move sheet can keep the estimate', () => {
    expect(proposedStartMs(start, end, 'move', 15)).toBe(start + 15 * 60_000);
    expect(proposedStartMs(start, end, 'start', 15)).toBe(start + 15 * 60_000);
    expect(proposedStartMs(start, end, 'end', 15)).toBe(start + 15 * 60_000);
  });
});
