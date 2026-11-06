import { useMemo } from 'react';
import { computeLinks, type LinkResult } from '@parabolic/scheduler';
import { useShallow } from 'zustand/react/shallow';
import { calendarKnownFrom, readWindow } from '@/calendar/map';
import { useStore } from '@/state/store';

/**
 * The five links, worked out on this phone from what the store holds. The calendar counts as known once a connected
 * calendar has loaded; before that, after a denied or failed read, and with none connected, no day is known to have had no meeting.
 */
export function useLinks(): { results: LinkResult[]; tz: string; adapt: boolean } {
  const s = useStore(useShallow(st => ({ samples: st.samples, sessions: st.sessions, tasks: st.tasks, events: st.events, now: st.now, tz: st.settings.timeZone, adapt: st.settings.adaptToHealth, demo: st.demo, calendarIds: st.calendarIds, calendarLoadedAt: st.calendarLoadedAt })));
  const results = useMemo(
    () => (s.adapt ? computeLinks({ samples: s.samples, sessions: s.sessions, tasks: s.tasks, events: s.events, now: s.now, timeZone: s.tz, calendarKnownFrom: s.demo ? readWindow(s.now, s.tz).start : calendarKnownFrom({ calendarIds: s.calendarIds, calendarLoadedAt: s.calendarLoadedAt, now: s.now, tz: s.tz }) }) : []),
    [s.adapt, s.samples, s.sessions, s.tasks, s.events, s.now, s.tz, s.demo, s.calendarIds, s.calendarLoadedAt],
  );
  return { results, tz: s.tz, adapt: s.adapt };
}
