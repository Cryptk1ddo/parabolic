/**
 * The daily estimate record (PAR-120). The first time the engine runs each day, the app keeps what it estimated:
 * the readiness then, the capacity model's value at 10:00 that day, and how many tasks the day plan held. A later
 * screen compares these with how the day went. Derived numbers only; no health reading is stored here.
 */
import { useEffect } from 'react';
import { atMinuteOfDay, startOfDay, type EstimateDay } from '@parabolic/shared';
import type { EngineInput, PlanBlock } from '@parabolic/scheduler';
import { usePlans, useEngineInput } from './engine';
import { useStore } from './store';

/** 10:00 local, so every day is compared at the same hour. */
const COMPARE_AT_MIN = 10 * 60;

/** Today's record, or null when today already has one. Pure. */
export function estimateDayFor(a: { input: EngineInput; plannedCount: number; existing: EstimateDay[] }): EstimateDay | null {
  const { input, plannedCount, existing } = a;
  const tz = input.settings.timeZone;
  const day = startOfDay(input.now, tz);
  const id = String(day);
  if (existing.some(e => e.id === id)) return null;
  return {
    id,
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
  const day = startOfDay(input.now, tz);
  const left = todaysPlan.filter(b => b.type === 'task').length;
  const done = input.tasks.filter(t => t.status === 'done' && t.completedAt != null && startOfDay(t.completedAt, tz) === day).length;
  return left + done;
}

export interface RecordReadiness {
  demo: boolean;
  onboarded: boolean;
  storage: 'loading' | 'encrypted' | 'memory';
  /** The person's saved data is in the store (false while demo mode is being turned off). */
  dataLoaded: boolean;
  healthConnected: boolean;
  healthRead: boolean;
  calendarRead: boolean;
}

/**
 * Whether today's record may be written now. It waits for the person's own data and for this launch's first health
 * and calendar reads, so the 10:00 estimate is not frozen from missing inputs. A read that failed counts as finished,
 * and health that is not connected is not waited for: missing data stays neutral and never blocks the record.
 */
export function readyToRecord(a: RecordReadiness): boolean {
  if (a.demo || !a.onboarded || a.storage === 'loading') return false;
  if (a.storage === 'encrypted' && !a.dataLoaded) return false;
  return (!a.healthConnected || a.healthRead) && a.calendarRead;
}

const readinessOf = (s: ReturnType<typeof useStore.getState>): RecordReadiness => ({
  demo: s.demo, onboarded: s.onboarded, storage: s.storage, dataLoaded: s.dataLoaded,
  healthConnected: s.healthConsent != null && s.healthConsent.revokedAt == null, healthRead: s.healthRead, calendarRead: s.calendarRead,
});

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
  const ready = useStore(s => readyToRecord(readinessOf(s)));
  const plans = usePlans();
  const plannedCount = plannedCountFor(input, plans[0] ?? []);
  useEffect(() => { recordTodaysEstimate(input, plannedCount); }, [input, plannedCount, ready]);
}
