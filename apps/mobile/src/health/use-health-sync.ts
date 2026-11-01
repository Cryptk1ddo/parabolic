/**
 * Reads the last five weeks from Health Connect into memory: after storage loads, on returning to the foreground,
 * and every 30 minutes, while consent is given. Readings are never saved by Parabolic and never leave the phone;
 * Health Connect stays the place they live.
 */
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { addDays, MINUTE } from '@parabolic/shared';
import { useStore } from '@/state/store';
import { healthConnect } from './health-connect';
import { READ_DAYS, READ_METRICS } from './health-connect-map';

const REFRESH_MS = 30 * MINUTE;
export const health = healthConnect(() => useStore.getState().settings.timeZone);

export async function refreshHealth(): Promise<void> {
  const s = useStore.getState();
  if (s.demo || s.storage === 'loading' || !s.healthConsent || s.healthConsent.revokedAt != null) return;
  if ((await health.availability()) !== 'available') return;
  const now = Date.now();
  const range = { start: addDays(now, -READ_DAYS, s.settings.timeZone), end: now };
  const read = await Promise.all(READ_METRICS.map(m => health.read(m, range).catch(() => [])));
  useStore.getState().setHealthSamples(read.flat());
}

export function useHealthSync(): void {
  const active = useStore(s => s.storage !== 'loading' && !s.demo && s.healthConsent != null && s.healthConsent.revokedAt == null);
  useEffect(() => {
    if (!active) return;
    const sync = () => { refreshHealth().catch(() => undefined); };
    sync();
    const iv = setInterval(sync, REFRESH_MS);
    const sub = AppState.addEventListener('change', st => { if (st === 'active') sync(); });
    return () => { clearInterval(iv); sub.remove(); };
  }, [active]);
}
