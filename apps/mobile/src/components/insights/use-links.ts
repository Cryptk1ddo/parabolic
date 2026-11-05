import { useMemo } from 'react';
import { computeLinks, type LinkResult } from '@parabolic/scheduler';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '@/state/store';

/** The five links, worked out on this phone from what the store holds. */
export function useLinks(): { results: LinkResult[]; tz: string; adapt: boolean } {
  const s = useStore(useShallow(st => ({ samples: st.samples, sessions: st.sessions, tasks: st.tasks, events: st.events, now: st.now, tz: st.settings.timeZone, adapt: st.settings.adaptToHealth })));
  const results = useMemo(
    () => (s.adapt ? computeLinks({ samples: s.samples, sessions: s.sessions, tasks: s.tasks, events: s.events, now: s.now, timeZone: s.tz }) : []),
    [s.adapt, s.samples, s.sessions, s.tasks, s.events, s.now, s.tz],
  );
  return { results, tz: s.tz, adapt: s.adapt };
}
