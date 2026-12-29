/**
 * The daily estimate record (PAR-120). The first time the engine runs each day, the app keeps what it estimated:
 * the readiness then, the capacity model's value at 10:00 that day, and how many tasks the day plan held. A later
 * screen compares these with how the day went. Derived numbers only; no health reading is stored here.
 */
import { useEffect } from 'react';
import { atMinuteOfDay, dateKey, minuteOfDay, startOfDay, type EstimateDay, type HealthSample, type Instant } from '@parabolic/shared';
import { dailyValues, type EngineInput, type PlanBlock } from '@parabolic/scheduler';
import { usePlans, useEngineInput } from './engine';
import { useStore, type Storage } from './store';

/** 10:00 local, so every day is compared at the same hour. */
const COMPARE_AT_MIN = 10 * 60;
/** With health connected, today's record waits for last night's sleep until this local time, then goes ahead without it. */
export const ESTIMATE_RECORD_CUTOFF_MIN = 10 * 60;

/** Today's record, or null when today already has one. Pure. */
export function estimateDayFor(a: { input: EngineInput; plannedCount: number; existing: EstimateDay[] }): EstimateDay | null {
  const { input, plannedCount, existing } = a;
  const tz = input.settings.timeZone;
  const day = startOfDay(input.now, tz);
  const date = dateKey(input.now, tz);
  if (existing.some(e => e.date === date)) return null;
  return {
    id: date,
    date,
    day,
    readiness: input.capacity.at(input.now).readiness,
    estimateAt10: input.capacity.at(atMinuteOfDay(day, COMPARE_AT_MIN, tz)).value,
    plannedCount,
  };
}

/**
 * The tasks the day held: those still in today's plan plus those already done today. Counting only what is left
 * would make a late first open look like a tiny plan that was fully done. Pure.
 */
export function plannedCountFor(input: EngineInput, todaysPlan: readonly PlanBlock[]): number {
  const tz = input.settings.timeZone;
  const date = dateKey(input.now, tz);
  const left = todaysPlan.filter(b => b.type === 'task').length;
  const done = input.tasks.filter(t => t.status === 'done' && t.completedAt != null && dateKey(t.completedAt, tz) === date).length;
  return left + done;
}

export interface RecordReadiness {
  demo: boolean;
  onboarded: boolean;
  storage: Storage;
  /** The person's saved data is in the store (false while demo mode is being turned off). */
  dataLoaded: boolean;
  healthConnected: boolean;
  /** When the latest health read that started today (and after the app last came to the foreground) finished; null if none. */
  healthReadAt: Instant | null;
  calendarReadAt: Instant | null;
  /** When the app last came back to the foreground. */
  foregroundAt: Instant;
  now: Instant;
  tz: string;
  /** Last night's sleep (the one that ended this morning) is in the readings. */
  sleepToday: boolean;
}

/**
 * Whether today's record may be written now. It waits for the person's own data and for reads made today, after the
 * app last came back to the foreground, so the 10:00 estimate is never frozen from yesterday's samples or from inputs
 * that were not read yet. With health connected it also waits for last night's sleep until `ESTIMATE_RECORD_CUTOFF_MIN`;
 * after that it goes ahead with whatever exists, and missing data stays neutral. A read that failed counts as finished.
 */
export function readyToRecord(a: RecordReadiness): boolean {
  if (a.demo || !a.onboarded || a.storage === 'loading' || a.storage === 'blocked') return false;
  if (a.storage === 'encrypted' && !a.dataLoaded) return false;
  const since = Math.max(startOfDay(a.now, a.tz), a.foregroundAt);
  const fresh = (at: Instant | null) => at != null && at >= since;
  if (!fresh(a.calendarReadAt)) return false;
  if (!a.healthConnected) return true;
  if (!fresh(a.healthReadAt)) return false;
  return a.sleepToday || minuteOfDay(a.now, a.tz) >= ESTIMATE_RECORD_CUTOFF_MIN;
}

/** Whether a night that ended today is among the readings. */
export function hasSleepToday(samples: HealthSample[], now: Instant, tz: string): boolean {
  return dailyValues(samples.filter(x => x.end <= now), 'sleep_duration', tz, now).has(0);
}

const readinessOf = (s: ReturnType<typeof useStore.getState>): RecordReadiness => ({
  demo: s.demo, onboarded: s.onboarded, storage: s.storage, dataLoaded: s.dataLoaded,
  healthConnected: s.healthConsent != null && s.healthConsent.revokedAt == null,
  healthReadAt: s.healthReadAt, calendarReadAt: s.calendarReadAt, foregroundAt: s.foregroundAt,
  now: s.now, tz: s.settings.timeZone,
  // A getter, so the samples are only filtered when the earlier gates have passed.
  get sleepToday() { return hasSleepToday(s.samples, s.now, s.settings.timeZone); },
});

/** Today already has a record, so nothing is waiting to be recorded. */
const hasRecordToday = (s: ReturnType<typeof useStore.getState>): boolean => {
  const date = dateKey(s.now, s.settings.timeZone);
  return s.estimateDays.some(e => e.date === date);
};

/** Saves today's record unless there is one already, once `readyToRecord` allows it. */
export function recordTodaysEstimate(input: EngineInput, plannedCount: number): void {
  const s = useStore.getState();
  if (!readyToRecord(readinessOf(s))) return;
  const rec = estimateDayFor({ input, plannedCount, existing: s.estimateDays });
  if (rec) s.recordEstimateDay(rec);
}

/** Mount once near the root. */
export function useRecordEstimateDay(): void {
  const input = useEngineInput();
  const ready = useStore(s => !hasRecordToday(s) && readyToRecord(readinessOf(s)));
  const plans = usePlans();
  const plannedCount = plannedCountFor(input, plans[0] ?? []);
  useEffect(() => { recordTodaysEstimate(input, plannedCount); }, [input, plannedCount, ready]);
}
