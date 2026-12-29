/**
 * Reads the last 60 days from Health Connect into memory: after storage loads, on returning to the foreground,
 * and every 30 minutes, while consent is given. Readings are never saved by Parabolic and never leave the phone;
 * Health Connect stays the place they live.
 */
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { addDays, MINUTE } from '@parabolic/shared';
import { afterFirstFrame } from '@/state/defer';
import { timedAsync } from '@/state/marks';
import { useStore } from '@/state/store';
import { healthConnect } from './health-connect';
import { READ_DAYS, consentedMetrics, readInSteps, singleFlight } from './health-connect-map';

const REFRESH_MS = 30 * MINUTE;
export const health = healthConnect(() => useStore.getState().settings.timeZone);

const refreshOnce = singleFlight(async () => {
  const s = useStore.getState();
  if (s.demo || s.storage === 'loading' || s.storage === 'blocked' || !s.healthConsent || s.healthConsent.revokedAt != null) return;
  const startedAt = Date.now();
  try {
    if ((await health.availability()) !== 'available') return;
    const now = startedAt;
    const range = { start: addDays(now, -READ_DAYS, s.settings.timeZone), end: now };
    const consent = s.healthConsent;
    // The mark is the duration of the whole 60-day read, nothing about what was read.
    await timedAsync('health.read', () => readInSteps(consentedMetrics(consent), m => health.read(m, range).catch(() => []), samples => useStore.getState().setHealthSamples(samples)));
  } finally {
    // Done however it ended; a failed read must not keep the daily estimate from being recorded.
    useStore.getState().markRead('health', startedAt, Date.now());
  }
});

export function refreshHealth(): Promise<void> {
  return refreshOnce();
}

export function useHealthSync(): void {
  const active = useStore(s => s.storage !== 'loading' && s.storage !== 'blocked' && !s.demo && s.healthConsent != null && s.healthConsent.revokedAt == null);
  useEffect(() => {
    if (!active) return;
    const sync = () => { refreshHealth().catch(() => undefined); };
    // The first read waits for the screen to be drawn, so it does not compete with the first frame.
    const cancel = afterFirstFrame(sync);
    const iv = setInterval(sync, REFRESH_MS);
    const sub = AppState.addEventListener('change', st => { if (st === 'active') sync(); });
    return () => { cancel(); clearInterval(iv); sub.remove(); };
  }, [active]);
}
