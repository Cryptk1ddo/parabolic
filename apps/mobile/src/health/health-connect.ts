/**
 * `HealthProvider` over Health Connect (Android). Read-only: only read permissions are asked for, and no write
 * function of the library is called. A metric without permission reads as an empty list, never an error, so
 * unknown stays distinguishable from poor (ADR 0004). Other platforms report `unavailable`.
 */
import { Platform } from 'react-native';
import {
  SdkAvailabilityStatus, getGrantedPermissions, getSdkStatus, initialize, openHealthConnectSettings, readRecords, requestPermission, revokeAllPermissions,
} from 'react-native-health-connect';
import type { HealthMetric, HealthPermission, HealthProvider, HealthSample, ProviderAvailability, TimeRange } from '@parabolic/shared';
import { READ_METRICS, RECORD_TYPE, hrvSamples, restingSamples, sleepSamples, stepsSamples, type ReadMetric } from './health-connect-map';

const isRead = (m: HealthMetric): m is ReadMetric => (READ_METRICS as HealthMetric[]).includes(m);
const PAGE = 1000;

let ready: Promise<boolean> | null = null;
const init = () => (ready ??= initialize().catch(() => { ready = null; return false; }));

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
      const records = await readAll(RECORD_TYPE[metric], range).catch(() => []);
      switch (metric) {
        case 'sleep_duration': return sleepSamples(records as never, tz(), range.end);
        case 'hrv_rmssd': return hrvSamples(records as never);
        case 'resting_hr': return restingSamples(records as never);
        case 'steps': return stepsSamples(records as never);
      }
    },
    openSettings() { openHealthConnectSettings(); },
    async disconnect() {
      if (await init()) await revokeAllPermissions().catch(() => undefined);
    },
  };
}
