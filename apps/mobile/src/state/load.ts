import { useMemo } from 'react';
import { addDays, monthGrid, type Instant } from '@parabolic/shared';
import { useShallow } from 'zustand/react/shallow';
import { useDayBudget, useRangePlans } from './engine';
import { buildDayItems, dayLoad } from './timeline';
import { useStore } from './store';
import { sameMap, useStable } from './stable';

/** Planned flexible work against the day's budget, for every day in the month around `selected`. ratio > 1 is over capacity. */
export function useDayLoads(selected: Instant, tz: string): Map<Instant, number> {
  const { now, tasks, events, sessions } = useStore(useShallow(s => ({ now: s.now, tasks: s.tasks, events: s.events, sessions: s.sessions })));
  const budgetMin = useDayBudget();
  const days = useMemo(() => monthGrid(selected, tz).weeks.flat().map(c => c.day), [selected, tz]);
  const plans = useRangePlans(days);
  const loads = useMemo(() => new Map(days.map((d, i) => {
    const items = buildDayItems({ plan: plans[i] ?? null, tasks, events, sessions, now, d0: d, d1: addDays(d, 1, tz) });
    return [d, dayLoad(items, budgetMin).ratio] as const;
  })), [days, plans, tasks, events, sessions, now, tz, budgetMin]);
  // Worked out again on every tick, but the bars under the dates rarely move: keep the old map when they did not.
  return useStable(loads, sameMap);
}
