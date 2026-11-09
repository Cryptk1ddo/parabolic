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
import type { HealthMetric, HealthPermission, HealthProvider, HealthSample, NightRead, ProviderAvailability, TimeRange } from '@parabolic/shared';
import { READ_METRICS, RECORD_TYPE, arrival, hrvSamples, readNight, readNights, respiratorySamples, restingSamples, skinTempSamples, sleepSamples, stepsSamples, type Arrival, type ReadMetric } from './health-connect-map';

const isRead = (m: HealthMetric): m is ReadMetric => (READ_METRICS as HealthMetric[]).includes(m);
const PAGE = 1000;
const DAY = 86_400_000;
/** How far back the "What arrived" check looks. Heart rate is dense, so it looks back less far. */
export const ARRIVAL_DAYS = 14;
export const ARRIVAL_HR_DAYS = 2;

let ready: Promise<boolean> | null = null;
const init = () => (ready ??= initialize().catch(() => { ready = null; return false; }));

/** Reduced night-time heart rate per night, so each night's series is read once per app run. */
const nightHr = new Map<string, HealthSample[]>();

/** Reads a range one page at a time. A page is handed over and not kept here. */
async function eachPage(type: (typeof RECORD_TYPE)[ReadMetric], range: TimeRange, onPage: (records: unknown[]) => void): Promise<void> {
  let pageToken: string | undefined;
  do {
    const r = await readRecords(type, {
      timeRangeFilter: { operator: 'between', startTime: new Date(range.start).toISOString(), endTime: new Date(range.end).toISOString() },
      pageSize: PAGE, ...(pageToken ? { pageToken } : {}),
    });
    onPage(r.records);
    pageToken = r.pageToken || undefined;
  } while (pageToken);
}

async function readAll(type: (typeof RECORD_TYPE)[ReadMetric], range: TimeRange): Promise<unknown[]> {
  const out: unknown[] = [];
  await eachPage(type, range, records => { out.push(...records); });
  return out;
}

async function readNightHeartRate(range: TimeRange, timeZone: string): Promise<HealthSample[]> {
  const sessions = await readAll(RECORD_TYPE.sleep_duration, range).catch(() => []);
  const nights = sleepSamples(sessions as never, timeZone, range.end);
  return readNights(nights, night => readAll(RECORD_TYPE.sleep_hr_min, { start: night.start, end: night.end }) as never, nightHr, range.end);
}

export function healthConnect(tz: () => string): HealthProvider & { openSettings(): void; disconnect(): Promise<void>; arrivals(now: number): Promise<Partial<Record<ReadMetric, Arrival>>> } {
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
    /** One night's phases and five-minute heart rate means, read live. Held by the screen only; never stored, logged or sent. */
    async readNightDetail(night): Promise<NightRead> {
      if (!(await init())) return { status: 'unavailable' };
      const perms = await this.permissions(['sleep_duration', 'sleep_hr_min']);
      if (perms.some(p => p.state !== 'granted')) return { status: 'unavailable' };
      return readNight(night, {
        sessions: () => readAll(RECORD_TYPE.sleep_duration, night) as never,
        heartRatePages: onPage => eachPage(RECORD_TYPE.sleep_hr_min, night, records => onPage(records as never)),
      });
    },
    /** What each allowed record type delivered lately. Shown once on screen, never stored; a failed read is left out. */
    async arrivals(now) {
      if (!(await init())) return {};
      const perms = await this.permissions(READ_METRICS);
      const out: Partial<Record<ReadMetric, Arrival>> = {};
      for (const m of READ_METRICS) {
        if (perms.find(p => p.metric === m)?.state !== 'granted') continue;
        const days = m === 'sleep_hr_min' ? ARRIVAL_HR_DAYS : ARRIVAL_DAYS;
        const records = await readAll(RECORD_TYPE[m], { start: now - days * DAY, end: now }).catch(() => null);
        if (records) out[m] = arrival(m, records);
      }
      return out;
    },
    openSettings() { openHealthConnectSettings(); },
    async disconnect() {
      nightHr.clear();
      if (await init()) await revokeAllPermissions().catch(() => undefined);
    },
  };
}
