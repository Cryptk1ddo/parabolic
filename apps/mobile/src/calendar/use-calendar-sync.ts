/**
 * Reads the chosen device calendars into the store: once storage has loaded, whenever the app returns to the
 * foreground, every five minutes, and when the chosen calendars change. Without permission it does nothing and the
 * app works as before. Errors are not shown: the last good read stays.
 */
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { MINUTE } from '@parabolic/shared';
import { useStore } from '@/state/store';
import { deviceCalendar } from './device-calendar';
import { readWindow } from './map';

const REFRESH_MS = 5 * MINUTE;

export async function refreshCalendar(): Promise<void> {
  const s = useStore.getState();
  if (s.demo || s.storage === 'loading') return;
  const startedAt = Date.now();
  try {
    if ((await deviceCalendar.permission()) !== 'granted') return;
    let ids = s.calendarIds;
    if (ids == null) {
      // First read after access was given: every visible calendar counts until the person turns some off.
      ids = (await deviceCalendar.listCalendars()).map(c => c.id);
      useStore.getState().setCalendarIds(ids);
    }
    const { events, labels } = await deviceCalendar.read(readWindow(Date.now(), s.settings.timeZone), ids);
    useStore.getState().setCalendarEvents(events, labels);
  } finally {
    // Done whether it worked, failed or there is no permission.
    useStore.getState().markRead('calendar', startedAt, Date.now());
  }
}

export function useCalendarSync(): void {
  const ready = useStore(s => s.storage !== 'loading' && !s.demo);
  const ids = useStore(s => s.calendarIds);
  const onboarded = useStore(s => s.onboarded);
  useEffect(() => {
    if (!ready) return;
    const sync = () => { refreshCalendar().catch(() => undefined); };
    sync();
    const iv = setInterval(sync, REFRESH_MS);
    const sub = AppState.addEventListener('change', st => { if (st === 'active') sync(); });
    return () => { clearInterval(iv); sub.remove(); };
  }, [ready, ids, onboarded]);
}
