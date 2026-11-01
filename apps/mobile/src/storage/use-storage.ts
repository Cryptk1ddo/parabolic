/**
 * Opens the database on launch and attaches persistence. Until it has loaded, `storage` is `loading` and the root
 * layout keeps the splash screen up, so a saved state never flashes the first-launch screens.
 */
import { useEffect } from 'react';
import { createRepositories, type SqlDriver } from '@parabolic/database';
import { attachPersistence, type Persistence } from '@/state/persistence';
import { useStore } from '@/state/store';
import { useWeather } from '@/state/weather';
import type { Place } from '@/weather/types';
import { NotEncryptedError, openEncryptedDatabase } from './encrypted-db';

let active: Persistence | null = null;

/** Deletes everything Parabolic keeps: the database (when open), the store and the weather city. */
export async function deleteAllData(): Promise<void> {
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
