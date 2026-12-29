/**
 * Reads the chosen device calendars into the store: once storage has loaded, whenever the app returns to the
 * foreground, every five minutes, and when the chosen calendars change. Without permission it does nothing and the
 * app works as before. Errors are not shown: the last good read stays.
 */
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { MINUTE } from '@parabolic/shared';
import { afterFirstFrame } from '@/state/defer';
import { useStore } from '@/state/store';
import { deviceCalendar } from './device-calendar';
import { readCalendar } from './read-calendar';

const REFRESH_MS = 5 * MINUTE;

export function refreshCalendar(): Promise<void> {
  return readCalendar(deviceCalendar);
}

export function useCalendarSync(): void {
  const ready = useStore(s => s.storage !== 'loading' && s.storage !== 'blocked' && !s.demo);
  const ids = useStore(s => s.calendarIds);
  const onboarded = useStore(s => s.onboarded);
  useEffect(() => {
    if (!ready) return;
    const sync = () => { refreshCalendar().catch(() => undefined); };
    // The first read waits for the screen to be drawn, so it does not compete with the first frame.
    const cancel = afterFirstFrame(sync);
    const iv = setInterval(sync, REFRESH_MS);
    const sub = AppState.addEventListener('change', st => { if (st === 'active') sync(); });
    return () => { cancel(); clearInterval(iv); sub.remove(); };
  }, [ready, ids, onboarded]);
}
