import { useMemo } from 'react';
import { addDays, atMinuteOfDay, dayDiff, formatHM, startOfDay, type Instant } from '@parabolic/shared';
import { useShallow } from 'zustand/react/shallow';
import { useDayPlan, useRangePlans } from './engine';
import { buildDayItems } from './timeline';
import { useStore } from './store';

export interface EveningSummary {
  done: number;
  /** Done plus what is still planned today. */
  total: number;
  focusMin: number;
  dayEnds: string;
  tomorrow: Instant;
  tomorrowCount: number;
}

/** What the evening card shows: today's tally, the day's end, and how much tomorrow already holds. */
export function useEveningSummary(): EveningSummary {
  const { now, tz, workdayEnd, tasks, events, sessions } = useStore(useShallow(s => ({
    now: s.now, tz: s.settings.timeZone, workdayEnd: s.settings.workdayEnd, tasks: s.tasks, events: s.events, sessions: s.sessions,
  })));
  const today = startOfDay(now, tz);
  const tomorrow = addDays(today, 1, tz);
  const todayPlan = useDayPlan(today);
  const tomorrowPlans = useRangePlans(useMemo(() => [tomorrow], [tomorrow]));
  return useMemo(() => {
    const done = tasks.filter(t => t.status === 'done' && t.completedAt != null && dayDiff(now, t.completedAt, tz) === 0).length;
    const open = buildDayItems({ plan: todayPlan, tasks, events, sessions, now, d0: today, d1: tomorrow }).filter(i => !i.fixed && !i.past && i.taskId).length;
    const focusMin = sessions.filter(s => dayDiff(now, s.endedAt, tz) === 0).reduce((sum, s) => sum + s.activeMin, 0);
    const items = buildDayItems({ plan: tomorrowPlans[0] ?? null, tasks, events, sessions, now, d0: tomorrow, d1: addDays(tomorrow, 1, tz) });
    return { done, total: done + open, focusMin, dayEnds: formatHM(atMinuteOfDay(today, workdayEnd, tz), tz), tomorrow, tomorrowCount: items.length };
  }, [tasks, events, sessions, now, tz, workdayEnd, today, tomorrow, todayPlan, tomorrowPlans]);
}
