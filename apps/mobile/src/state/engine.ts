/**
 * Hooks that run the scheduler package over the current state.
 * The UI never computes rankings itself; it only renders what these return.
 */
import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  createCapacityModel, dailyBudget, energyCurve, findDeadlineConflict, lowCapacityAdjustments, planDays, rankNow, recommendNow,
  type DeadlineConflict, type EngineInput, type Ranking,
} from '@parabolic/scheduler';
import { dayDiff, type Id, type Instant } from '@parabolic/shared';
import { timed } from './marks';
import { useStore } from './store';
import { reviewSuggestions } from './review';

type InputSlices = Pick<ReturnType<typeof useStore.getState>, 'now' | 'settings' | 'tasks' | 'events' | 'samples' | 'reports' | 'lastProjectId' | 'projects'>;
let shared: { from: InputSlices; input: EngineInput } | null = null;

/**
 * One engine input for every component while the state it reads is unchanged, so the capacity
 * model is built once and plans can be cached against it (see `cachedPlans`).
 */
function inputFor(s: InputSlices): EngineInput {
  const f = shared?.from;
  if (shared && f && f.now === s.now && f.settings === s.settings && f.tasks === s.tasks && f.events === s.events
    && f.samples === s.samples && f.reports === s.reports && f.lastProjectId === s.lastProjectId && f.projects === s.projects) return shared.input;
  const input: EngineInput = {
    now: s.now,
    settings: s.settings,
    tasks: s.tasks,
    events: s.events,
    lastProjectId: s.lastProjectId,
    capacity: timed('engine.model', () => createCapacityModel({ samples: s.samples, reports: s.reports, events: s.events, settings: s.settings, asOf: s.now })),
    projectName: id => s.projects.find(p => p.id === id)?.name,
  };
  shared = { from: s, input };
  return input;
}

/** The engine input for the store as it is now, for event handlers that should not re-render when it changes. */
export function currentEngineInput(): EngineInput {
  return inputFor(useStore.getState());
}

export function useEngineInput(): EngineInput {
  const s = useStore(useShallow(st => ({
    now: st.now, settings: st.settings, tasks: st.tasks, events: st.events, samples: st.samples,
    reports: st.reports, lastProjectId: st.lastProjectId, projects: st.projects,
  })));
  return useMemo(() => inputFor(s), [s]);
}

/** The planning horizon every view reads from. */
const HORIZON = 8;

/**
 * One result per engine input, however many components ask. Home, the Timeline's three pages, the pager and the FAB
 * all read the same ranking and plans; without this each would run the scheduler again on every change.
 */
function perInput<T>(fn: (input: EngineInput) => T): (input: EngineInput) => T {
  const cache = new WeakMap<EngineInput, T>();
  return input => {
    if (cache.has(input)) return cache.get(input) as T;
    const v = fn(input);
    cache.set(input, v);
    return v;
  };
}

/**
 * Plans for the whole horizon, computed once. `planDays` plans day by day, so the first n days of a longer plan are
 * exactly the plan for n days; every view slices this one.
 * Leave open time: plan only as much flexible work as today's readiness supports.
 */
const cachedPlans = perInput(input => timed('engine.plan', () => planDays(input, HORIZON, { budgetMin: dailyBudget(input.capacity.at(input.now).readiness) })));
const cachedRank = perInput(input => timed('engine.rank', () => rankNow(input)));
const cachedRecommendNow = perInput(input => timed('engine.recommend', () => recommendNow(input)));
const cachedAdjustments = perInput(input => timed('engine.adjustments', () => lowCapacityAdjustments(input)));
const curveCache = new WeakMap<EngineInput, Map<Instant, ReturnType<typeof energyCurve>>>();

const rankedCache = new WeakMap<Ranking, { skipped: Id[]; out: Ranking }>();
/** Ranking with this session's skipped tasks moved to the back. */
function withSkippedLast(r: Ranking, skipped: Id[]): Ranking {
  const hit = rankedCache.get(r);
  if (hit && hit.skipped === skipped) return hit.out;
  const front = r.ranked.filter(x => !skipped.includes(x.task.id));
  const back = r.ranked.filter(x => skipped.includes(x.task.id));
  const out = { ...r, ranked: [...front, ...back] };
  rankedCache.set(r, { skipped, out });
  return out;
}

/** Ranking with this session's skipped tasks moved to the back. */
export function useRanking(): Ranking {
  const input = useEngineInput();
  const skipped = useStore(st => st.skipped);
  return useMemo(() => withSkippedLast(cachedRank(input), skipped), [input, skipped]);
}

export function usePlan(days = 2) {
  const input = useEngineInput();
  return useMemo(() => timed('engine.plan_unbudgeted', () => planDays(input, days)), [input, days]);
}

export function usePendingAdjustments() {
  const input = useEngineInput();
  const decided = useStore(st => st.recommendations);
  return useMemo(() => cachedAdjustments(input).filter(r => !decided.some(d => d.id === r.id)), [input, decided]);
}

/** Everything the review row on Home holds: adjustments waiting for approval, then "start now" for the top task. */
export function useReviewSuggestions() {
  const input = useEngineInput();
  const pending = usePendingAdjustments();
  const decided = useStore(st => st.recommendations);
  return useMemo(() => reviewSuggestions(pending, cachedRecommendNow(input), decided, input.now, input.settings.timeZone), [pending, input, decided]);
}

/** The capacity model sampled across one local day, with rise/dip markers. */
export function useEnergyCurve(day: Instant) {
  const input = useEngineInput();
  return useMemo(() => {
    let byDay = curveCache.get(input);
    if (!byDay) { byDay = new Map(); curveCache.set(input, byDay); }
    let curve = byDay.get(day);
    if (!curve) { const c = input.capacity; curve = timed('engine.curve', () => energyCurve(c, day, input.settings.timeZone)); byDay.set(day, curve); }
    return curve;
  }, [input, day]);
}

const conflictCache = new WeakMap<EngineInput, { accepted: Id[]; out: DeadlineConflict | null }>();
/** The conflict for an engine input, worked out once per input and per list of accepted tasks. */
export function deadlineConflictFor(input: EngineInput, accepted: Id[]): DeadlineConflict | null {
  const hit = conflictCache.get(input);
  if (hit && hit.accepted === accepted) return hit.out;
  const budgetMin = dailyBudget(input.capacity.at(input.now).readiness);
  const out = timed('engine.deadlines', () => findDeadlineConflict(input, HORIZON, { budgetMin }, accepted, cachedPlans(input)));
  conflictCache.set(input, { accepted, out });
  return out;
}

/**
 * Tasks that cannot all be done by their deadlines, with a suggestion of what to let slip, or null. It is a
 * question for the person: nothing in the plan changes until they answer (PAR-153). A conflict they set aside
 * with "Not now" stays quiet until the tasks involved change.
 */
export function useDeadlineConflict(): DeadlineConflict | null {
  const input = useEngineInput();
  const accepted = useStore(st => st.lateAccepted);
  const dismissed = useStore(st => st.dismissedConflicts);
  return useMemo(() => {
    const c = deadlineConflictFor(input, accepted);
    return c && !dismissed.includes(c.id) ? c : null;
  }, [input, accepted, dismissed]);
}

/** One plan per day for a run of days (null outside the planning horizon). Plans once, not once per day. */
export function useRangePlans(days: Instant[]) {
  const input = useEngineInput();
  const key = days.join(',');
  return useMemo(() => {
    const plans = cachedPlans(input);
    return days.map(d => {
      const n = dayDiff(input.now, d, input.settings.timeZone);
      return n >= 0 && n < HORIZON ? plans[n] ?? [] : null;
    });
  }, [input, key]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** The whole planning horizon, today first: the plan the Timeline draws, shared rather than run again. */
export function usePlans() {
  const input = useEngineInput();
  return useMemo(() => cachedPlans(input), [input]);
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
    if (d < 0 || d >= HORIZON) return null;
    return cachedPlans(input)[d] ?? [];
  }, [input, day]);
}
