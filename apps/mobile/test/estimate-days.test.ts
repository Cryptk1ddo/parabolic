import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, dateKey, fromWall, startOfDay, type EstimateDay, type Task } from '@parabolic/shared';
import { createCapacityModel, type EngineInput, type PlanBlock } from '@parabolic/scheduler';
import { ESTIMATE_RECORD_CUTOFF_MIN, estimateDayFor, plannedCountFor, readyToRecord, recordTodaysEstimate, type RecordReadiness } from '../src/state/estimate-days';
import { useStore } from '../src/state/store';

const TZ = 'Europe/Rome';
const settings = { ...DEFAULT_SETTINGS, timeZone: TZ, adaptToHealth: false };
const ready = () => {
  const now = useStore.getState().now;
  return { demo: false, onboarded: true, storage: 'memory' as const, dataLoaded: true, healthReadAt: now, calendarReadAt: now, foregroundAt: 0 };
};
const at = (y: number, m: number, d: number, hm: string) => fromWall(y, m, d, Number(hm.slice(0, 2)), Number(hm.slice(3)), TZ);

function openedAt(now: number): EngineInput {
  return {
    now, settings, tasks: [], events: [],
    capacity: createCapacityModel({ samples: [], reports: [{ id: 'c', recordedAt: now, energy: 70 }], events: [], settings, asOf: now }),
  };
}

describe('estimateDayFor', () => {
  it('records the 10:00 estimate once a day', () => {
    const input = openedAt(at(2026, 11, 2, '09:15'));
    const first = estimateDayFor({ input, plannedCount: 4, existing: [] });
    expect(first).not.toBeNull();
    expect(estimateDayFor({ input, plannedCount: 4, existing: [first!] })).toBeNull();
  });

  it('records the 10:00 estimate even when first opened at 21:00', () => {
    const input = openedAt(at(2026, 11, 2, '21:00'));
    const rec = estimateDayFor({ input, plannedCount: 0, existing: [] })!;
    expect(rec.estimateAt10).toBe(input.capacity.at(at(2026, 11, 2, '10:00')).value);
    expect(rec.readiness).toBe(input.capacity.at(input.now).readiness);
    expect(rec.day).toBe(startOfDay(input.now, TZ));
    expect(rec.date).toBe('2026-11-02');
    expect(rec.id).toBe('2026-11-02');
    expect(rec.plannedCount).toBe(0);
  });

  it('keeps earlier days and records a new day', () => {
    const old: EstimateDay = { id: '2026-11-01', date: '2026-11-01', day: 1, readiness: 60, estimateAt10: 62, plannedCount: 3 };
    expect(estimateDayFor({ input: openedAt(at(2026, 11, 2, '09:00')), plannedCount: 2, existing: [old] })).not.toBeNull();
  });

  it('uses the right 10:00 on the day the clocks go back', () => {
    // 25 Oct 2026 is 25 hours long in Rome; 10:00 is after the repeated hour, so it is 10:00 local, not 9:00 or 11:00.
    const input = openedAt(at(2026, 10, 25, '08:00'));
    const rec = estimateDayFor({ input, plannedCount: 1, existing: [] })!;
    expect(rec.day).toBe(fromWall(2026, 10, 25, 0, 0, TZ));
    expect(rec.estimateAt10).toBe(input.capacity.at(fromWall(2026, 10, 25, 10, 0, TZ)).value);
    expect(fromWall(2026, 10, 25, 10, 0, TZ) - rec.day).toBe(11 * 3600_000);
  });

  it('stores derived numbers only', () => {
    const rec = estimateDayFor({ input: openedAt(at(2026, 11, 2, '09:00')), plannedCount: 1, existing: [] })!;
    expect(Object.keys(rec).sort()).toEqual(['date', 'day', 'estimateAt10', 'id', 'plannedCount', 'readiness']);
  });
});

describe('a time zone change', () => {
  it('cannot record the same local date twice', () => {
    const input = openedAt(at(2026, 11, 2, '09:00'));
    const first = estimateDayFor({ input, plannedCount: 2, existing: [] })!;
    // The same date recorded under another zone's midnight is still the same date.
    const moved = { ...first, day: first.day - 6 * 3600_000 };
    expect(estimateDayFor({ input, plannedCount: 2, existing: [moved] })).toBeNull();
    expect(dateKey(input.now, TZ)).toBe(first.date);
  });
});

describe('recordTodaysEstimate', () => {
  beforeEach(() => useStore.getState().reset());

  it('never records in demo mode', () => {
    useStore.setState({ demo: true });
    recordTodaysEstimate(openedAt(useStore.getState().now), 3);
    expect(useStore.getState().estimateDays).toEqual([]);
  });

  it('records once outside demo mode', () => {
    useStore.setState({ ...ready(), estimateDays: [] });
    const input = openedAt(useStore.getState().now);
    recordTodaysEstimate(input, 3);
    recordTodaysEstimate(input, 5);
    expect(useStore.getState().estimateDays).toHaveLength(1);
    expect(useStore.getState().estimateDays[0]?.plannedCount).toBe(3);
  });
});

describe('plannedCountFor', () => {
  const task = (id: string, extra: Partial<Task> = {}): Task => ({
    id, title: id, projectId: 'p', importance: 50, urgency: 50, estimateMin: 30, baseEstimateMin: 30, demand: 'medium', kind: 'deep',
    dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: 0, updatedAt: 0, ...extra,
  });
  const block = (id: string, type: PlanBlock['type']): PlanBlock => ({ id, type, start: 0, end: 1, title: id });
  const now = at(2026, 11, 2, '21:00');
  const done = (id: string, completedAt: number) => task(id, { status: 'done', completedAt });

  it('counts tasks left in the plan plus tasks done today, so a 21:00 first open still records the whole day', () => {
    const input = { ...openedAt(now), tasks: [done('a', at(2026, 11, 2, '09:00')), done('b', at(2026, 11, 2, '11:30')), done('c', at(2026, 11, 2, '15:00')), task('d')] };
    const plan = [block('d', 'task'), block('brk', 'break'), block('ev', 'event')];
    expect(plannedCountFor(input, plan)).toBe(4);
  });

  it('ignores tasks done on other days', () => {
    const input = { ...openedAt(now), tasks: [done('old', at(2026, 11, 1, '23:30')), done('today', at(2026, 11, 2, '00:10'))] };
    expect(plannedCountFor(input, [])).toBe(1);
  });

  it('is what the daily record keeps (the hook only wires these two functions to the plan)', () => {
    useStore.getState().reset();
    useStore.setState({ ...ready(), estimateDays: [] });
    const input = { ...openedAt(now), tasks: [done('a', at(2026, 11, 2, '09:00')), done('b', at(2026, 11, 2, '11:30')), done('c', at(2026, 11, 2, '15:00')), task('d')] };
    recordTodaysEstimate(input, plannedCountFor(input, [block('d', 'task')]));
    expect(useStore.getState().estimateDays[0]?.plannedCount).toBe(4);
  });
});

describe('readyToRecord', () => {
  const now = at(2026, 11, 3, '08:00');
  const midnight = startOfDay(now, TZ);
  const ready: RecordReadiness = {
    demo: false, onboarded: true, storage: 'encrypted', dataLoaded: true, healthConnected: true,
    healthReadAt: now - 60_000, calendarReadAt: now - 60_000, foregroundAt: now - 120_000, now, tz: TZ, sleepToday: true,
  };

  it('waits while the health read is still loading', () => {
    expect(readyToRecord({ ...ready, healthReadAt: null })).toBe(false);
  });
  it('waits while the calendar read is still loading', () => {
    expect(readyToRecord({ ...ready, calendarReadAt: null })).toBe(false);
  });
  it('records once both reads have finished and sleep is in at 08:00', () => {
    expect(readyToRecord(ready)).toBe(true);
  });
  it('does not wait for health that is not connected, or for sleep', () => {
    expect(readyToRecord({ ...ready, healthConnected: false, healthReadAt: null, sleepToday: false })).toBe(true);
  });
  it('counts a read that failed, since a failed read still finishes', () => {
    // The sync hooks mark a source read in a finally block, so a failure looks the same as success here.
    expect(readyToRecord({ ...ready, healthReadAt: now - 1000, calendarReadAt: now - 1000 })).toBe(true);
  });
  it('waits for onboarding, saved data and the end of demo mode', () => {
    expect(readyToRecord({ ...ready, onboarded: false })).toBe(false);
    expect(readyToRecord({ ...ready, dataLoaded: false })).toBe(false);
    expect(readyToRecord({ ...ready, demo: true })).toBe(false);
    expect(readyToRecord({ ...ready, storage: 'loading' })).toBe(false);
  });
  it('does not count reads from yesterday', () => {
    expect(readyToRecord({ ...ready, healthReadAt: midnight - 1000 })).toBe(false);
    expect(readyToRecord({ ...ready, calendarReadAt: midnight - 1000 })).toBe(false);
  });
  it('with the app open across midnight and stale samples, waits for the fresh read', () => {
    const after = at(2026, 11, 3, '00:05');
    const stale = { ...ready, now: after, healthReadAt: at(2026, 11, 2, '23:58'), calendarReadAt: at(2026, 11, 2, '23:58'), foregroundAt: at(2026, 11, 2, '20:00'), sleepToday: true };
    expect(readyToRecord(stale)).toBe(false);
    expect(readyToRecord({ ...stale, healthReadAt: at(2026, 11, 3, '00:06'), calendarReadAt: at(2026, 11, 3, '00:06') })).toBe(true);
  });
  it('does not count a read from before the app last came back to the foreground', () => {
    expect(readyToRecord({ ...ready, healthReadAt: now - 300_000, foregroundAt: now - 120_000 })).toBe(false);
    expect(readyToRecord({ ...ready, calendarReadAt: now - 300_000, foregroundAt: now - 120_000 })).toBe(false);
  });
  it('waits for last night\'s sleep until 10:00', () => {
    const early = at(2026, 11, 3, '09:59');
    expect(readyToRecord({ ...ready, now: early, sleepToday: false })).toBe(false);
  });
  it('records at 10:00 with the fresh reads even with no sleep', () => {
    const cutoff = at(2026, 11, 3, '10:00');
    expect(ESTIMATE_RECORD_CUTOFF_MIN).toBe(600);
    expect(readyToRecord({ ...ready, now: cutoff, healthReadAt: cutoff - 1000, calendarReadAt: cutoff - 1000, foregroundAt: cutoff - 120_000, sleepToday: false })).toBe(true);
  });
  it('records at 07:00 when sleep is present and the reads are fresh', () => {
    const early = at(2026, 11, 3, '07:00');
    expect(readyToRecord({ ...ready, now: early, healthReadAt: early - 1000, calendarReadAt: early - 1000, foregroundAt: early - 120_000, sleepToday: true })).toBe(true);
  });
  it('at 10:00 still needs the fresh reads', () => {
    const cutoff = at(2026, 11, 3, '10:00');
    expect(readyToRecord({ ...ready, now: cutoff, sleepToday: false, calendarReadAt: cutoff - 1000, healthReadAt: midnight - 1 })).toBe(false);
  });
});

describe('recordTodaysEstimate gating', () => {
  beforeEach(() => useStore.getState().reset());

  it('records nothing before onboarding or before the first reads finish', () => {
    const input = openedAt(useStore.getState().now);
    useStore.setState({ ...ready(), onboarded: false, estimateDays: [] });
    recordTodaysEstimate(input, 1);
    useStore.setState({ onboarded: true, calendarReadAt: null });
    recordTodaysEstimate(input, 1);
    expect(useStore.getState().estimateDays).toEqual([]);
    useStore.setState({ calendarReadAt: useStore.getState().now });
    recordTodaysEstimate(input, 1);
    expect(useStore.getState().estimateDays).toHaveLength(1);
  });
});

describe('markRead', () => {
  beforeEach(() => { useStore.getState().reset(); useStore.setState({ onboarded: true, demo: false, healthReadAt: null, calendarReadAt: null, foregroundAt: 0 }); });
  const now = () => useStore.getState().now;

  it('keeps a read that started today, and a failed one is marked the same way', () => {
    useStore.getState().markRead('calendar', now() - 1000, now());
    expect(useStore.getState().calendarReadAt).toBe(now());
  });
  it('drops a read that started before the app came back to the foreground', () => {
    useStore.getState().markForeground(now());
    useStore.getState().markRead('health', now() - 5000, now() + 100);
    expect(useStore.getState().healthReadAt).toBeNull();
  });
  it('drops a read that started yesterday', () => {
    const midnight = startOfDay(now(), useStore.getState().settings.timeZone);
    useStore.getState().markRead('health', midnight - 1000, midnight + 1000);
    expect(useStore.getState().healthReadAt).toBeNull();
  });
  it('does not count a read before onboarding is complete, and wipe forgets reads', () => {
    useStore.setState({ onboarded: false });
    useStore.getState().markRead('calendar', now() - 1000, now());
    expect(useStore.getState().calendarReadAt).toBeNull();
    useStore.setState({ onboarded: true });
    useStore.getState().markRead('calendar', now() - 1000, now());
    useStore.getState().wipe();
    expect(useStore.getState().calendarReadAt).toBeNull();
    expect(useStore.getState().healthReadAt).toBeNull();
  });
});
