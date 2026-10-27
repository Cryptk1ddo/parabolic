/**
 * Hooks that run the scheduler package over the current state.
 * The UI never computes rankings itself; it only renders what these return.
 */
import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  createCapacityModel, dailyBudget, energyCurve, lowCapacityAdjustments, planDays, rankNow, type EngineInput, type Ranking,
} from '@parabolic/scheduler';
import { dayDiff, type Instant } from '@parabolic/shared';
import { useStore } from './store';

export function useEngineInput(): EngineInput {
  const s = useStore(useShallow(st => ({
    now: st.now, settings: st.settings, tasks: st.tasks, events: st.events, samples: st.samples,
    reports: st.reports, lastProjectId: st.lastProjectId, projects: st.projects,
  })));
  return useMemo(() => ({
    now: s.now,
    settings: s.settings,
    tasks: s.tasks,
    events: s.events,
    lastProjectId: s.lastProjectId,
    capacity: createCapacityModel({ samples: s.samples, reports: s.reports, events: s.events, settings: s.settings, asOf: s.now }),
    projectName: id => s.projects.find(p => p.id === id)?.name,
  }), [s]);
}

/** Ranking with this session's skipped tasks moved to the back. */
export function useRanking(): Ranking {
  const input = useEngineInput();
  const skipped = useStore(st => st.skipped);
  return useMemo(() => {
    const r = rankNow(input);
    const front = r.ranked.filter(x => !skipped.includes(x.task.id));
    const back = r.ranked.filter(x => skipped.includes(x.task.id));
    return { ...r, ranked: [...front, ...back] };
  }, [input, skipped]);
}

export function usePlan(days = 2) {
  const input = useEngineInput();
  return useMemo(() => planDays(input, days), [input, days]);
}

export function usePendingAdjustments() {
  const input = useEngineInput();
  const decided = useStore(st => st.recommendations);
  return useMemo(() => lowCapacityAdjustments(input).filter(r => !decided.some(d => d.id === r.id)), [input, decided]);
}

/** The capacity model sampled across one local day, with rise/dip markers. */
export function useEnergyCurve(day: Instant) {
  const input = useEngineInput();
  return useMemo(() => energyCurve(input.capacity, day, input.settings.timeZone), [input, day]);
}

/** One plan per day for a run of days (null outside the 8-day planning horizon). Plans once, not once per day. */
export function useRangePlans(days: Instant[]) {
  const input = useEngineInput();
  const key = days.join(',');
  return useMemo(() => {
    const budgetMin = dailyBudget(input.capacity.at(input.now).readiness);
    const plans = planDays(input, 8, { budgetMin });
    return days.map(d => {
      const n = dayDiff(input.now, d, input.settings.timeZone);
      return n >= 0 && n < 8 ? plans[n] ?? [] : null;
    });
  }, [input, key]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function useDayBudget() {
  const input = useEngineInput();
  return useMemo(() => dailyBudget(input.capacity.at(input.now).readiness), [input]);
}

/** Planned blocks for any day from today up to a week ahead; past days return fixed events only. */
export function useDayPlan(day: Instant) {
  const input = useEngineInput();
  return useMemo(() => {
    const d = dayDiff(input.now, day, input.settings.timeZone);
    if (d < 0 || d > 7) return null;
    // Leave open time: plan only as much flexible work as today's readiness supports.
    const budgetMin = dailyBudget(input.capacity.at(input.now).readiness);
    return planDays(input, d + 1, { budgetMin })[d] ?? [];
  }, [input, day]);
}
