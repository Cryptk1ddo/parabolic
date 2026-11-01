/**
 * Health Connect records as `HealthSample`s. Pure. Only the fields listed here are read; each sample keeps its
 * source app and unit (ADR 0004). Nothing here leaves the phone.
 */
import { dayDiff, type HealthMetric, type HealthSample, type Instant } from '@parabolic/shared';

/** The record types Parabolic reads, one per metric. Sleep consistency is not read: unknown stays neutral. */
export const RECORD_TYPE = {
  sleep_duration: 'SleepSession',
  hrv_rmssd: 'HeartRateVariabilityRmssd',
  resting_hr: 'RestingHeartRate',
  steps: 'Steps',
} as const satisfies Partial<Record<HealthMetric, string>>;
export type ReadMetric = keyof typeof RECORD_TYPE;
export const READ_METRICS = Object.keys(RECORD_TYPE) as ReadMetric[];

/** The days read on each refresh: four weeks for the baseline, plus a week for the charts. */
export const READ_DAYS = 35;

interface Meta { metadata?: { id?: string; dataOrigin?: string; recordingMethod?: number } }
export interface SleepRecord extends Meta { startTime: string; endTime: string; stages?: { startTime: string; endTime: string; stage: number }[] }
export interface StepsRecord extends Meta { startTime: string; endTime: string; count: number }
export interface HrvRecord extends Meta { time: string; heartRateVariabilityMillis: number }
export interface RestingRecord extends Meta { time: string; beatsPerMinute: number }

/** Health Connect sleep stages that count as asleep: sleeping, light, deep, REM. Awake and out of bed do not. */
const ASLEEP = new Set([2, 4, 5, 6]);
const MANUAL_ENTRY = 3;
const MIN = 60_000;

const ms = (iso: string) => new Date(iso).getTime();
const source = (r: Meta) => `health_connect:${r.metadata?.dataOrigin ?? 'unknown'}`;
const quality = (r: Meta, detailed = false): HealthSample['quality'] =>
  r.metadata?.recordingMethod === MANUAL_ENTRY ? 'low' : detailed ? 'high' : 'medium';
const id = (metric: string, r: Meta, start: number, end: number) => `hc:${metric}:${r.metadata?.id ?? `${source(r)}:${start}:${end}`}`;

/** Minutes asleep: the asleep stages when the session has them, else the whole session. */
export function minutesAsleep(r: SleepRecord): number {
  if (r.stages?.length) {
    return Math.round(r.stages.filter(s => ASLEEP.has(s.stage)).reduce((n, s) => n + Math.max(0, ms(s.endTime) - ms(s.startTime)), 0) / MIN);
  }
  return Math.round(Math.max(0, ms(r.endTime) - ms(r.startTime)) / MIN);
}

/**
 * One sleep sample per source and wake-up day: the longest session, so a nap never stands in for the night.
 * Sessions under 30 minutes asleep are left out.
 */
export function sleepSamples(records: SleepRecord[], tz: string, ref: Instant): HealthSample[] {
  const best = new Map<string, HealthSample>();
  for (const r of records) {
    const start = ms(r.startTime), end = ms(r.endTime);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const value = minutesAsleep(r);
    if (value < 30) continue;
    const key = `${source(r)}|${dayDiff(ref, end, tz)}`;
    const prev = best.get(key);
    if (!prev || value > prev.value) {
      best.set(key, { id: id('sleep', r, start, end), metric: 'sleep_duration', value, unit: 'min', source: source(r), start, end, quality: quality(r, !!r.stages?.length) });
    }
  }
  return [...best.values()].sort((a, b) => a.end - b.end);
}

export function stepsSamples(records: StepsRecord[]): HealthSample[] {
  return records.flatMap(r => {
    const start = ms(r.startTime), end = ms(r.endTime);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || !(r.count >= 0)) return [];
    return [{ id: id('steps', r, start, end), metric: 'steps' as const, value: r.count, unit: 'count' as const, source: source(r), start, end, quality: quality(r) }];
  });
}

export function hrvSamples(records: HrvRecord[]): HealthSample[] {
  return instant(records, 'hrv_rmssd', 'ms', r => r.heartRateVariabilityMillis, v => v > 0 && v < 300);
}

export function restingSamples(records: RestingRecord[]): HealthSample[] {
  return instant(records, 'resting_hr', 'bpm', r => r.beatsPerMinute, v => v >= 25 && v <= 150);
}

function instant<R extends Meta & { time: string }>(
  records: R[], metric: HealthMetric, unit: HealthSample['unit'], value: (r: R) => number, plausible: (v: number) => boolean,
): HealthSample[] {
  return records.flatMap(r => {
    const t = ms(r.time);
    const v = value(r);
    if (!Number.isFinite(t) || !Number.isFinite(v) || !plausible(v)) return [];
    return [{ id: id(metric, r, t, t), metric, value: v, unit, source: source(r), start: t, end: t, quality: quality(r) }];
  });
}
