/**
 * Keeps the store's `now` on device time: on launch, whenever the app returns
 * to the foreground, and every five minutes while it runs. The demo clock
 * ignores these ticks (see `syncClock`).
 */
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { MINUTE } from '@parabolic/shared';
import { useStore } from './store';

const REFRESH_MS = 5 * MINUTE;

export function useDeviceClock(): void {
  useEffect(() => {
    const sync = () => useStore.getState().syncClock(Date.now());
    sync();
    const iv = setInterval(sync, REFRESH_MS);
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') sync();
    });
    return () => {
      clearInterval(iv);
      sub.remove();
    };
  }, []);
}

/**
 * Notes each return to the foreground in the store, so reads that began earlier stop counting toward the daily record.
 * Call it before the sync hooks: listeners run in the order they were added, and a read that starts on the same
 * event must begin after the mark.
 */
export function useForegroundMark(): void {
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') useStore.getState().markForeground(Date.now());
    });
    return () => sub.remove();
  }, []);
}
