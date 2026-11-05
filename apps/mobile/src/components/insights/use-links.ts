import { useMemo } from 'react';
import { computeLinks, type LinkResult } from '@parabolic/scheduler';
import { useShallow } from 'zustand/react/shallow';
import { calendarKnownFrom } from '@/calendar/map';
import { useStore } from '@/state/store';

/**
 * The five links, worked out on this phone from what the store holds. The calendar counts as read once a connected
 * calendar has finished a read; before that, and with none connected, no day is known to have had no meeting.
 */
export function useLinks(): { results: LinkResult[]; tz: string; adapt: boolean } {
  const s = useStore(useShallow(st => ({ samples: st.samples, sessions: st.sessions, tasks: st.tasks, events: st.events, now: st.now, tz: st.settings.timeZone, adapt: st.settings.adaptToHealth, calendar: st.demo || (st.calendarIds != null && st.calendarIds.length > 0 && st.calendarReadAt != null) })));
  const results = useMemo(
    () => (s.adapt ? computeLinks({ samples: s.samples, sessions: s.sessions, tasks: s.tasks, events: s.events, now: s.now, timeZone: s.tz, calendarKnownFrom: calendarKnownFrom(s.now, s.tz, s.calendar) }) : []),
    [s.adapt, s.samples, s.sessions, s.tasks, s.events, s.now, s.tz, s.calendar],
  );
  return { results, tz: s.tz, adapt: s.adapt };
}
