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

/** Saves today's record unless there is one already. Does nothing in demo mode or before saved data has loaded. */
export function recordTodaysEstimate(input: EngineInput, plannedCount: number): void {
  const s = useStore.getState();
  if (s.demo || s.storage === 'loading') return;
  const rec = estimateDayFor({ input, plannedCount, existing: s.estimateDays });
  if (rec) s.recordEstimateDay(rec);
}

/** Mount once near the root. */
export function useRecordEstimateDay(): void {
  const input = useEngineInput();
  const plans = usePlans();
  const plannedCount = plannedCountFor(input, plans[0] ?? []);
  useEffect(() => { recordTodaysEstimate(input, plannedCount); }, [input, plannedCount]);
}
