import { describe, expect, it } from 'vitest';
import type { Recommendation, Task } from '@parabolic/shared';
import { reviewQueue, reviewSuggestions, shortLabel } from '../src/state/review';
import { calibrationRecords } from './calibration-fixtures';

const tz = 'Europe/Rome';
// Tue 20 Oct 2026, 10:00 in Rome.
const now = Date.UTC(2026, 9, 20, 8, 0);
const at = (day: number, h: number, m = 0) => Date.UTC(2026, 9, day, h - 2, m);

const task = (id: string, title: string): Task => ({ id, title } as Task);
const rec = (id: string, kind: Recommendation['kind'], taskId: string, start?: number): Recommendation => ({
  id, kind, taskId, createdAt: now, proposedStart: start, proposedEnd: start != null ? start + 30 * 60_000 : undefined,
  reason: 'Your energy dips before lunch.', factors: [], confidence: 'medium',
  inputs: { capacity: 40, capacityConfidence: 'medium', windowMin: 60, missingSignals: [] },
});

describe('reviewQueue', () => {
  const tasks = [task('a', 'Draft quarterly report'), task('b', 'Book flight tickets'), task('c', 'Gym')];

  it('keeps the order the engine gave, one item per suggestion', () => {
    const q = reviewQueue([rec('1', 'move', 'a', at(20, 13)), rec('2', 'defer_to_tomorrow', 'b', at(21, 10))], tasks, now, tz);
    expect(q.map(i => i.rec.id)).toEqual(['1', '2']);
  });

  it('shows a clock time for today, "Tmrw" for tomorrow and a weekday further out', () => {
    const q = reviewQueue([
      rec('1', 'move', 'a', at(20, 13)),
      rec('2', 'defer_to_tomorrow', 'b', at(21, 10)),
      rec('3', 'move', 'c', at(23, 18, 30)),
    ], tasks, now, tz);
    expect(q.map(i => i.badge)).toEqual(['13:00', 'Tmrw', 'Fri']);
  });

  it('colours each suggestion by what it would do', () => {
    const q = reviewQueue([rec('1', 'move', 'a', at(20, 13)), rec('2', 'defer_to_tomorrow', 'b', at(21, 10)), rec('3', 'start_now', 'c')], tasks, now, tz);
    expect(q.map(i => i.tone)).toEqual(['move', 'later', 'start']);
    expect(q[2]!.badge).toBe('Now');
  });

  it('skips suggestions whose task is gone', () => {
    expect(reviewQueue([rec('1', 'move', 'gone', at(20, 13))], tasks, now, tz)).toEqual([]);
  });

  it('carries the reason, so the card can always explain itself', () => {
    expect(reviewQueue([rec('1', 'move', 'a', at(20, 13))], tasks, now, tz)[0]!.rec.reason).toBe('Your energy dips before lunch.');
  });
});

describe('shortLabel', () => {
  it('keeps short titles and names longer ones by their last word', () => {
    expect(shortLabel('Gym')).toBe('Gym');
    expect(shortLabel('Draft quarterly report')).toBe('Report');
    expect(shortLabel('Reply to Marco')).toBe('Marco');
  });
});

describe('reviewSuggestions', () => {
  const later = rec('d1', 'defer_to_tomorrow', 'b', at(21, 10));
  const start = rec('s1', 'start_now', 'a', now);

  it('keeps task rows and a matching start suggestion when calibration is present', () => {
    const calibration = calibrationRecords('a', now);
    const move = rec('m1', 'move', 'c', at(20, 13));
    const pending = [...calibration.filter(r => !r.decision), move, later];
    const decided = calibration.filter(r => r.decision);
    const suggestions = reviewSuggestions(pending, start, decided, now, tz);
    expect(suggestions).toEqual([move, later, start]);
    const tasks = [task('a', 'Report'), task('b', 'Tickets'), task('c', 'Gym')];
    expect(reviewQueue([...calibration, move, later, start], tasks, now, tz).map(i => i.tone)).toEqual(['move', 'later', 'start']);
  });

  it('puts "start now" after the adjustments waiting for approval', () => {
    expect(reviewSuggestions([later], start, [], now, tz).map(r => r.id)).toEqual(['d1', 's1']);
  });

  it('leaves out a start-now already decided today, even though its id has moved on with the clock', () => {
    const decidedEarlier = { ...rec('s0', 'start_now', 'a', now - 3_600_000), decision: 'dismissed' as const, decidedAt: now - 3_600_000 };
    expect(reviewSuggestions([later], start, [decidedEarlier], now, tz).map(r => r.id)).toEqual(['d1']);
  });

  it('does not suggest starting a task that an adjustment is already moving', () => {
    expect(reviewSuggestions([rec('d2', 'defer_to_tomorrow', 'a', at(21, 9))], start, [], now, tz).map(r => r.id)).toEqual(['d2']);
  });

  it('is just the adjustments when nothing is ranked', () => {
    expect(reviewSuggestions([later], null, [], now, tz)).toEqual([later]);
  });
});
