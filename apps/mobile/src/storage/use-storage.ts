/**
 * Opens the database on launch and attaches persistence. Until it has loaded, `storage` is `loading` and the root
 * layout keeps the splash screen up, so a saved state never flashes the first-launch screens.
 */
import { useEffect } from 'react';
import { attachPersistence } from '@/state/persistence';
import { useStore } from '@/state/store';
import { NotEncryptedError, openEncryptedDatabase } from './encrypted-db';

export function useStorage(): void {
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    openEncryptedDatabase()
      .then(db => attachPersistence(useStore, db))
      .then(p => {
        if (cancelled) { p.stop(); return; }
        stop = p.stop;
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
