import { useCallback, useEffect, useRef, useState } from 'react';
import type { NightDetail, NightRead, TimeRange } from '@parabolic/shared';
import { consentedMetrics } from '@/health/health-connect-map';
import { health } from '@/health/use-health-sync';
import { demoSource } from '@/state/demo';
import { nightReader, type NightDetailState } from '@/state/insights-night';
import { useStore } from '@/state/store';

function readLive(night: TimeRange): Promise<NightRead> {
  const s = useStore.getState();
  const demo = demoSource();
  if (s.demo && demo) {
    const stored = s.samples.find(x => x.metric === 'sleep_duration' && x.start === night.start && x.end === night.end);
    return Promise.resolve({ status: 'ok', detail: demo.night(night, stored?.stages != null) });
  }
  const consent = s.healthConsent;
  const allowed = consent != null && consent.revokedAt == null && consentedMetrics(consent).includes('sleep_hr_min');
  if (!allowed || !health.readNightDetail) return Promise.resolve({ status: 'unavailable' });
  return health.readNightDetail(night);
}

/**
 * One night's detail, read when the screen opens and held in this component's state only: it never reaches the store
 * or the database (rule 7). A read still running when the screen closes or the night changes is ignored.
 */
export function useNightDetail(night: TimeRange | null): NightDetailState & { retry(): void } {
  const [s, setS] = useState<NightDetailState>({ state: night ? 'loading' : 'none', detail: null as NightDetail | null });
  const reader = useRef(nightReader(readLive, setS));
  const start = night?.start ?? null, end = night?.end ?? null;
  const range = useCallback((): TimeRange | null => (start != null && end != null ? { start, end } : null), [start, end]);
  useEffect(() => {
    const r = reader.current;
    r.load(range());
    return () => r.stop();
  }, [range]);
  const retry = useCallback(() => reader.current.load(range()), [range]);
  return { ...s, retry };
}
