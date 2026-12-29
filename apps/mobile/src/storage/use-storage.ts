/**
 * Opens the database on launch and attaches persistence. Until it has loaded, `storage` is `loading` and the root
 * layout keeps the splash screen up, so a saved state never flashes the first-launch screens. If it cannot be opened,
 * `storage` is `blocked` and the root layout shows only that.
 */
import { useEffect } from 'react';
import { secureVault } from '@/assistant/vault';
import { keepWeatherPlace, openStorage, type Persistence } from '@/state/persistence';
import { disconnectAssistant } from '@/state/plan-connection';
import { useAssistant } from '@/state/assistant';
import { useStore } from '@/state/store';
import { useWeather } from '@/state/weather';
import { openEncryptedDatabase } from './encrypted-db';

let active: Persistence | null = null;
let detach: (() => void) | undefined;
/** Each opening, so one that finishes after the app has moved on is dropped. */
let attempt = 0;

/**
 * Deletes everything Parabolic keeps: the connected assistant's address and key, the database, the store and the
 * weather city. Refuses while the database is not open, rather than say data is gone that is still on disk.
 */
export async function deleteAllData(): Promise<void> {
  if (!active) throw new Error('The database is not open.');
  // The assistant's address and key go first, with any request in flight, so nothing can be sent after this point.
  await disconnectAssistant(secureVault);
  await active.wipe();
  await useWeather.getState().setPlace(null);
}

async function start(): Promise<void> {
  const mine = ++attempt;
  const opened = await openStorage(useStore, openEncryptedDatabase, () => mine === attempt);
  if (!opened) return;
  const weather = keepWeatherPlace(useStore, useWeather);
  const stop = () => { opened.p.stop(); weather(); };
  if (mine !== attempt) { stop(); return; }
  active = opened.p;
  detach = stop;
}

/** "Try again" on the blocked screen: opens the database afresh. */
export function retryStorage(): void {
  if (useStore.getState().storage === 'loading') return; // one opening at a time
  useStore.getState().setStorage('loading');
  void start();
}

export function useStorage(): void {
  // The connected assistant's address and key come from secure storage, not the database.
  useEffect(() => { void useAssistant.getState().load(secureVault); }, []);
  useEffect(() => {
    void start();
    return () => { attempt++; detach?.(); detach = undefined; active = null; };
  }, []);
}
