import { describe, expect, it } from 'vitest';
import { MINUTE, fromWall, type SubjectiveReport } from '@parabolic/shared';
import { createCapacityModel } from '@parabolic/scheduler';
import { demoWorld } from '@parabolic/fixtures';
import { ENERGY_LEVELS, FATIGUE_LEVELS, NOTES_MAX, canSave, nearestLevel, recordCheckIn, todaysCheckIn } from '../src/state/check-in';

const TZ = 'Europe/Rome';
const NOW = fromWall(2026, 10, 20, 9, 0, TZ);
const YESTERDAY = NOW - 24 * 60 * MINUTE;
const report = (id: string, recordedAt: number, extra: Partial<SubjectiveReport> = {}): SubjectiveReport => ({ id, recordedAt, energy: 50, ...extra });

describe('todaysCheckIn', () => {
  it('finds the latest report of the local day and ignores yesterday and the future', () => {
    const reports = [report('y', YESTERDAY), report('a', NOW - 60 * MINUTE), report('b', NOW - 10 * MINUTE), report('later', NOW + 30 * MINUTE)];
    expect(todaysCheckIn(reports, NOW, TZ)?.id).toBe('b');
  });

  it('is undefined before the first check-in of the day', () => {
    expect(todaysCheckIn([report('y', YESTERDAY)], NOW, TZ)).toBeUndefined();
  });

  it('uses the local day across the spring DST change', () => {
    const now = fromWall(2026, 3, 29, 9, 0, TZ); // clocks went forward at 02:00
    const justAfterMidnight = fromWall(2026, 3, 29, 0, 30, TZ);
    const lateTheNightBefore = fromWall(2026, 3, 28, 23, 30, TZ);
    expect(todaysCheckIn([report('a', justAfterMidnight)], now, TZ)?.id).toBe('a');
    expect(todaysCheckIn([report('b', lateTheNightBefore)], now, TZ)).toBeUndefined();
  });
});

describe('recordCheckIn', () => {
  it('replaces today’s check-in and keeps earlier days', () => {
    const reports = [report('y', YESTERDAY), report('a', NOW - 60 * MINUTE)];
    const next = recordCheckIn(reports, { energy: 70, fatigue: 30 }, NOW, TZ, 'c');
    expect(next.map(r => r.id)).toEqual(['y', 'c']);
    expect(next[1]).toEqual({ id: 'c', recordedAt: NOW, energy: 70, fatigue: 30 });
  });

  it('does not change the list it was given', () => {
    const reports = [report('a', NOW - 60 * MINUTE)];
    recordCheckIn(reports, { energy: 70 }, NOW, TZ, 'c');
    expect(reports.map(r => r.id)).toEqual(['a']);
  });

  it('trims notes, caps their length and leaves out empty ones', () => {
    expect(recordCheckIn([], { energy: 50, notes: '   ' }, NOW, TZ, 'c')[0]).not.toHaveProperty('notes');
    expect(recordCheckIn([], { energy: 50, notes: '  slept badly ' }, NOW, TZ, 'c')[0]!.notes).toBe('slept badly');
    expect(recordCheckIn([], { energy: 50, notes: 'x'.repeat(NOTES_MAX + 20) }, NOW, TZ, 'c')[0]!.notes).toHaveLength(NOTES_MAX);
  });

  it('records only the answers given', () => {
    const r = recordCheckIn([], { fatigue: 70 }, NOW, TZ, 'c')[0]!;
    expect(r).not.toHaveProperty('energy');
    expect(r.fatigue).toBe(70);
  });
});

describe('check-in answers', () => {
  it('need at least one of energy or tiredness', () => {
    expect(canSave({})).toBe(false);
    expect(canSave({ notes: 'just a note' })).toBe(false);
    expect(canSave({ energy: 50 })).toBe(true);
    expect(canSave({ fatigue: 50 })).toBe(true);
  });

  it('prefill from the nearest step', () => {
    expect(nearestLevel(ENERGY_LEVELS, 64)).toBe(70);
    expect(nearestLevel(FATIGUE_LEVELS, 0)).toBe(10);
    expect(nearestLevel(ENERGY_LEVELS, undefined)).toBeUndefined();
  });
});

describe('check-in and capacity', () => {
  it('moves a no-wearable day from low to medium confidence', () => {
    const w = demoWorld(NOW, { timeZone: TZ, scenario: 'no_wearable', clock: '09:00', adaptToHealth: false });
    const before = createCapacityModel({ samples: [], reports: [], events: w.events, settings: w.settings, asOf: w.now }).at(w.now);
    const reports = recordCheckIn([], { energy: 70, fatigue: 30 }, w.now, TZ, 'c');
    const after = createCapacityModel({ samples: [], reports, events: w.events, settings: w.settings, asOf: w.now }).at(w.now);
    expect(before.confidence).toBe('low');
    expect(before.missing).toContain('energy check-in');
    expect(after.confidence).toBe('medium');
    expect(after.subjective).not.toBeNull();
    expect(after.missing).not.toContain('energy check-in');
  });
});
