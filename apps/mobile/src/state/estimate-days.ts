/**
 * The daily estimate record (PAR-120). The first time the engine runs each day, the app keeps what it estimated:
 * the readiness then, the capacity model's value at 10:00 that day, and how many tasks the day plan held. A later
 * screen compares these with how the day went. Derived numbers only; no health reading is stored here.
 */
import { useEffect } from 'react';
import { atMinuteOfDay, startOfDay, type EstimateDay } from '@parabolic/shared';
import type { EngineInput } from '@parabolic/scheduler';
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
  const plannedCount = plans[0]?.filter(b => b.type === 'task').length ?? 0;
  useEffect(() => { recordTodaysEstimate(input, plannedCount); }, [input, plannedCount]);
}
