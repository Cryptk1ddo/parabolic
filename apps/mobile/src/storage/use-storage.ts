/**
 * Opens the database on launch and attaches persistence. Until it has loaded, `storage` is `loading` and the root
 * layout keeps the splash screen up, so a saved state never flashes the first-launch screens.
 */
import { useEffect } from 'react';
import { createRepositories, type SqlDriver } from '@parabolic/database';
import { secureVault } from '@/assistant/vault';
import { attachPersistence, type Persistence } from '@/state/persistence';
import { disconnectAssistant } from '@/state/plan-connection';
import { useAssistant } from '@/state/assistant';
import { useStore } from '@/state/store';
import { useWeather } from '@/state/weather';
import type { Place } from '@/weather/types';
import { NotEncryptedError, openEncryptedDatabase } from './encrypted-db';

let active: Persistence | null = null;

/** Deletes everything Parabolic keeps: the connected assistant's address and key, the database (when open), the store and the weather city. */
export async function deleteAllData(): Promise<void> {
  // The assistant's address and key go first, with any request in flight, so nothing can be sent after this point.
  await disconnectAssistant(secureVault);
  if (active) await active.wipe();
  else useStore.getState().wipe();
  await useWeather.getState().setPlace(null);
}

/** The weather city lives in its own store; it is saved with the rest so the forecast survives a restart. */
async function keepWeatherPlace(db: SqlDriver): Promise<() => void> {
  const meta = createRepositories(db).meta;
  const saved = await meta.get<Place | null>('weatherPlace').catch(() => undefined);
  if (saved && !useWeather.getState().place) void useWeather.getState().setPlace(saved);
  return useWeather.subscribe((next, prev) => {
    if (next.place !== prev.place) meta.set('weatherPlace', next.place).catch(() => undefined);
  });
}

export function useStorage(): void {
  // The connected assistant's address and key come from secure storage, not the database.
  useEffect(() => { void useAssistant.getState().load(secureVault); }, []);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    openEncryptedDatabase()
      .then(async db => ({ p: await attachPersistence(useStore, db), weather: await keepWeatherPlace(db) }))
      .then(({ p, weather }) => {
        if (cancelled) { p.stop(); weather(); return; }
        stop = () => { p.stop(); weather(); if (active === p) active = null; };
        active = p;
        useStore.getState().setStorage('encrypted');
      })
      .catch((e: unknown) => {
        useStore.getState().setStorage('memory');
        useStore.getState().showToast(e instanceof NotEncryptedError
          ? 'This build can’t encrypt storage, so nothing is saved after you close the app.'
          : 'Couldn’t open your saved data. Changes last until you close the app.');
      });
    return () => { cancelled = true; stop?.(); };
  }, []);
}
