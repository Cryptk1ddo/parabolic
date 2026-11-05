/**
 * `HealthProvider` over Health Connect (Android). Read-only: only read permissions are asked for, and no write
 * function of the library is called. A metric without permission reads as an empty list, never an error, so
 * unknown stays distinguishable from poor (ADR 0004). Other platforms report `unavailable`.
 *
 * `read('sleep_hr_min')` also returns that night's `sleep_hr_nadir_at`, because both come from the same heart-rate
 * records under one permission. Heart rate is read one night at a time and only the two reduced values are kept, in
 * memory; the series itself is dropped and nothing is saved.
 */
import { Platform } from 'react-native';
import {
  SdkAvailabilityStatus, getGrantedPermissions, getSdkStatus, initialize, openHealthConnectSettings, readRecords, requestPermission, revokeAllPermissions,
} from 'react-native-health-connect';
import type { HealthMetric, HealthPermission, HealthProvider, HealthSample, ProviderAvailability, TimeRange } from '@parabolic/shared';
import { READ_METRICS, RECORD_TYPE, hrvSamples, nightHeartRate, respiratorySamples, restingSamples, skinTempSamples, sleepSamples, stepsSamples, type ReadMetric } from './health-connect-map';

const isRead = (m: HealthMetric): m is ReadMetric => (READ_METRICS as HealthMetric[]).includes(m);
const PAGE = 1000;

let ready: Promise<boolean> | null = null;
const init = () => (ready ??= initialize().catch(() => { ready = null; return false; }));

/** Reduced night-time heart rate per night, so each night's series is read once. A recent night with no data yet is retried. */
const nightHr = new Map<string, HealthSample[]>();
const RETRY_MS = 24 * 3_600_000;

async function readAll(type: (typeof RECORD_TYPE)[ReadMetric], range: TimeRange): Promise<unknown[]> {
  const out: unknown[] = [];
  let pageToken: string | undefined;
  do {
    const r = await readRecords(type, {
      timeRangeFilter: { operator: 'between', startTime: new Date(range.start).toISOString(), endTime: new Date(range.end).toISOString() },
      pageSize: PAGE, ...(pageToken ? { pageToken } : {}),
    });
    out.push(...r.records);
    pageToken = r.pageToken || undefined;
  } while (pageToken);
  return out;
}

async function readNightHeartRate(range: TimeRange, timeZone: string): Promise<HealthSample[]> {
  const sessions = await readAll(RECORD_TYPE.sleep_duration, range).catch(() => []);
  const out: HealthSample[] = [];
  for (const night of sleepSamples(sessions as never, timeZone, range.end)) {
    const key = `${night.id}:${night.end}`;
    let reduced = nightHr.get(key);
    if (!reduced) {
      const records = await readAll(RECORD_TYPE.sleep_hr_min, { start: night.start, end: night.end }).catch(() => []);
      reduced = nightHeartRate(night, records as never);
      if (reduced.length || range.end - night.end > RETRY_MS) nightHr.set(key, reduced);
    }
    out.push(...reduced);
  }
  return out;
}

export function healthConnect(tz: () => string): HealthProvider & { openSettings(): void; disconnect(): Promise<void> } {
  return {
    id: 'health_connect',
    async availability(): Promise<ProviderAvailability> {
      if (Platform.OS !== 'android') return 'unavailable';
      const s = await getSdkStatus().catch(() => SdkAvailabilityStatus.SDK_UNAVAILABLE);
      if (s === SdkAvailabilityStatus.SDK_AVAILABLE) return 'available';
      if (s === SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) return 'needs_update';
      return 'needs_install';
    },
    async permissions(metrics): Promise<HealthPermission[]> {
      if (!(await init())) return metrics.map(metric => ({ metric, state: 'not_determined' }));
      const granted = await getGrantedPermissions().catch(() => []);
      const has = (m: HealthMetric) => isRead(m) && granted.some(p => 'recordType' in p && p.accessType === 'read' && p.recordType === RECORD_TYPE[m]);
      return metrics.map(metric => ({ metric, state: has(metric) ? 'granted' : 'not_determined' }));
    },
    async requestPermissions(metrics) {
      if (!(await init())) return metrics.map(metric => ({ metric, state: 'not_determined' as const }));
      await requestPermission(metrics.filter(isRead).map(m => ({ accessType: 'read' as const, recordType: RECORD_TYPE[m] })));
      return this.permissions(metrics);
    },
    async read(metric, range): Promise<HealthSample[]> {
      if (!isRead(metric) || !(await init())) return [];
      const granted = (await this.permissions([metric]))[0]?.state === 'granted';
      if (!granted) return [];
      if (metric === 'sleep_hr_min') return readNightHeartRate(range, tz());
      const records = await readAll(RECORD_TYPE[metric], range).catch(() => []);
      switch (metric) {
        case 'sleep_duration': return sleepSamples(records as never, tz(), range.end);
        case 'hrv_rmssd': return hrvSamples(records as never);
        case 'resting_hr': return restingSamples(records as never);
        case 'steps': return stepsSamples(records as never);
        case 'respiratory_rate': return respiratorySamples(records as never);
        case 'skin_temp_delta': return skinTempSamples(records as never);
      }
    },
    openSettings() { openHealthConnectSettings(); },
    async disconnect() {
      nightHr.clear();
      if (await init()) await revokeAllPermissions().catch(() => undefined);
    },
  };
}
