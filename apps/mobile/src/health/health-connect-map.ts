/**
 * Health Connect records as `HealthSample`s. Pure. Only the fields listed here are read; each sample keeps its
 * source app and unit (ADR 0004). Nothing here leaves the phone.
 */
import { sleepCycles } from '@parabolic/scheduler';
import { WEEKDAY_SHORT, dayDiff, formatHM, toWall, type HealthMetric, type HealthSample, type Instant, type NightDetail, type NightRead, type SleepSegment, type SleepStage, type SleepStageMinutes, type TimeRange } from '@parabolic/shared';

/** The record types Parabolic reads, one per metric. Sleep consistency is not read: unknown stays neutral. */
export const RECORD_TYPE = {
  sleep_duration: 'SleepSession',
  hrv_rmssd: 'HeartRateVariabilityRmssd',
  resting_hr: 'RestingHeartRate',
  steps: 'Steps',
  respiratory_rate: 'RespiratoryRate',
  skin_temp_delta: 'SkinTemperature',
  /** Also yields `sleep_hr_nadir_at`: both come from the same records under one permission. */
  sleep_hr_min: 'HeartRate',
} as const satisfies Partial<Record<HealthMetric, string>>;
export type ReadMetric = keyof typeof RECORD_TYPE;
export const READ_METRICS = Object.keys(RECORD_TYPE) as ReadMetric[];

/** The days read on each refresh, for the 60-day baseline. Health Connect gives about 30 days before the first grant, and everything after it. */
export const READ_DAYS = 60;
const CONSENT_V1_METRICS: ReadMetric[] = ['sleep_duration', 'hrv_rmssd', 'resting_hr', 'steps'];
/** A night with no heart rate is checked again for this long, in case the data arrives late. */
const NIGHT_RETRY_MS = 24 * 3_600_000;
/** Night-time heart rate is reduced to the lowest mean over this many minutes. */
export const SLEEP_HR_WINDOW_MIN = 5;

interface Meta { metadata?: { id?: string; dataOrigin?: string; recordingMethod?: number } }
export interface SleepRecord extends Meta { startTime: string; endTime: string; stages?: { startTime: string; endTime: string; stage: number }[] }
export interface StepsRecord extends Meta { startTime: string; endTime: string; count: number }
export interface HrvRecord extends Meta { time: string; heartRateVariabilityMillis: number }
export interface RestingRecord extends Meta { time: string; beatsPerMinute: number }
export interface RespiratoryRecord extends Meta { time: string; rate: number }
export interface SkinTempRecord extends Meta { startTime: string; endTime: string; deltas: { time: string; delta: { inCelsius: number } }[] }
export interface HeartRateRecord extends Meta { startTime: string; endTime: string; samples: { time: string; beatsPerMinute: number }[] }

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

/** Minutes per stage. Awake counts awake and awake in bed; out of bed and unspecified sleep belong to no stage here. */
function stageMinutes(stages: NonNullable<SleepRecord['stages']>): SleepStageMinutes {
  const of = (...codes: number[]) => Math.round(stages.filter(s => codes.includes(s.stage)).reduce((n, s) => n + Math.max(0, ms(s.endTime) - ms(s.startTime)), 0) / MIN);
  return { deep: of(5), rem: of(6), light: of(4), awake: of(1, 7) };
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
      best.set(key, { id: id('sleep', r, start, end), metric: 'sleep_duration', value, unit: 'min', source: source(r), start, end, quality: quality(r, !!r.stages?.length), ...(r.stages?.length ? { stages: stageMinutes(r.stages), ...cyclesOf(r, start, end) } : {}) });
    }
  }
  return [...best.values()].sort((a, b) => a.end - b.end);
}

/** The cycle count alone: the sequence it came from is not kept. */
function cyclesOf(r: SleepRecord, start: Instant, end: Instant): { cycles?: number } {
  const segments = nightSegments(r.stages, { start, end });
  return segments.length ? { cycles: sleepCycles(segments).length } : {};
}

const STAGE_OF: Partial<Record<number, SleepStage>> = { 1: 'awake', 7: 'awake', 4: 'light', 5: 'deep', 6: 'rem' };

/**
 * A session's stages in order, inside the night, with no overlaps and touching runs of one phase joined. Stages that
 * name no phase (unknown, sleeping, out of bed) leave a gap: unknown is drawn as unknown.
 */
export function nightSegments(stages: SleepRecord['stages'], night: TimeRange): SleepSegment[] {
  const parsed = (stages ?? []).flatMap(s => {
    const stage = STAGE_OF[s.stage];
    const start = Math.max(ms(s.startTime), night.start), end = Math.min(ms(s.endTime), night.end);
    return stage && Number.isFinite(start) && Number.isFinite(end) && end > start ? [{ start, end, stage }] : [];
  }).sort((a, b) => a.start - b.start);
  const out: SleepSegment[] = [];
  for (const s of parsed) {
    const prev = out[out.length - 1];
    const start = prev ? Math.max(s.start, prev.end) : s.start;
    if (s.end <= start) continue;
    if (prev && prev.stage === s.stage && prev.end === start) prev.end = s.end;
    else out.push({ start, end: s.end, stage: s.stage });
  }
  return out;
}

const MEAN_MS = SLEEP_HR_WINDOW_MIN * MIN;
/** A five-minute mean needs this many samples, as the night's lowest point does. Fewer leaves a gap, never a value. */
const MIN_MEAN_SAMPLES = 3;

/**
 * Folds heart rate into five-minute means as it is read: each sample is looked at once, adds to its window's running
 * total and is gone. Only the totals are held, one pair per window, however dense the source is, so the raw series
 * never exists in one place.
 */
export function createFiveMinuteMeans(night: TimeRange, dataOrigin: string | undefined) {
  const windows = Math.max(0, Math.ceil((night.end - night.start) / MEAN_MS));
  const sum = new Float64Array(windows);
  const count = new Uint32Array(windows);
  return {
    add(records: HeartRateRecord[]): void {
      for (const r of records) {
        if (r.metadata?.dataOrigin !== dataOrigin) continue;
        for (const s of r.samples ?? []) {
          const t = ms(s.time);
          if (!(t >= night.start && t < night.end) || !(s.beatsPerMinute > 0) || !Number.isFinite(s.beatsPerMinute)) continue;
          const i = Math.floor((t - night.start) / MEAN_MS);
          sum[i] = (sum[i] ?? 0) + s.beatsPerMinute;
          count[i] = (count[i] ?? 0) + 1;
        }
      }
    },
    finish(): NightDetail['heartRate'] {
      const out: NightDetail['heartRate'] = [];
      for (let i = 0; i < windows; i++) {
        const n = count[i] ?? 0;
        if (n >= MIN_MEAN_SAMPLES) out.push({ at: night.start + (i + 0.5) * MEAN_MS, bpm: Math.round(((sum[i] ?? 0) / n) * 10) / 10 });
      }
      return out;
    },
  };
}

export function fiveMinuteMeans(records: HeartRateRecord[], night: TimeRange, dataOrigin: string | undefined): NightDetail['heartRate'] {
  const means = createFiveMinuteMeans(night, dataOrigin);
  means.add(records);
  return means.finish();
}

/** The session that is this night: most overlap with it, then the one with stages. A daytime session the read also returned loses. */
function sessionOf(records: SleepRecord[], night: TimeRange): SleepRecord | null {
  const overlap = (r: SleepRecord) => Math.min(ms(r.endTime), night.end) - Math.max(ms(r.startTime), night.start);
  let best: SleepRecord | null = null;
  for (const r of records) {
    const o = overlap(r);
    if (!(o > 0)) continue;
    if (!best || o > overlap(best) || (o === overlap(best) && (r.stages?.length ?? 0) > (best.stages?.length ?? 0))) best = r;
  }
  return best;
}

/**
 * One night's detail, for the night screen only. Heart rate arrives a page at a time and is reduced as it comes, so a
 * night of about 14,000 samples leaves about 100 numbers. Nothing is kept here. Any failure reads as `unavailable`.
 */
export async function readNight(
  night: TimeRange,
  read: { sessions(): Promise<SleepRecord[]>; heartRatePages(onPage: (records: HeartRateRecord[]) => void): Promise<void> },
): Promise<NightRead> {
  try {
    const session = sessionOf(await read.sessions(), night);
    if (!session) return { status: 'unavailable' };
    const start = ms(session.startTime), end = ms(session.endTime);
    const range = { start, end };
    const means = createFiveMinuteMeans(range, session.metadata?.dataOrigin);
    await read.heartRatePages(records => means.add(records));
    return { status: 'ok', detail: { start, end, segments: nightSegments(session.stages, range), heartRate: means.finish() } };
  } catch {
    return { status: 'unavailable' };
  }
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

export function respiratorySamples(records: RespiratoryRecord[]): HealthSample[] {
  return instant(records, 'respiratory_rate', 'brpm', r => r.rate, v => v > 0 && v < 60);
}

/** The mean change across the record, in Celsius. The value is relative to the device's own baseline, measured at the wrist. */
export function skinTempSamples(records: SkinTempRecord[]): HealthSample[] {
  return records.flatMap(r => {
    const start = ms(r.startTime), end = ms(r.endTime);
    const deltas = (r.deltas ?? []).map(d => d.delta?.inCelsius).filter((v): v is number => Number.isFinite(v));
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || !deltas.length) return [];
    const value = Math.round((deltas.reduce((a, b) => a + b, 0) / deltas.length) * 100) / 100;
    return [{ id: id('skin_temp_delta', r, start, end), metric: 'skin_temp_delta' as const, value, unit: 'degC' as const, source: source(r), start, end, quality: quality(r) }];
  });
}

/**
 * One night's heart rate reduced to its lowest 5-minute mean and when that came, as a fraction of the night in epoch
 * time. Uses only the night's own source and only samples inside it; needs 3 samples in a window. The series is dropped.
 */
export function nightHeartRate(night: HealthSample, records: HeartRateRecord[]): HealthSample[] {
  const points = records
    .filter(r => source(r) === night.source)
    .flatMap(r => r.samples ?? [])
    .map(s => ({ t: ms(s.time), bpm: s.beatsPerMinute }))
    .filter(p => p.t >= night.start && p.t < night.end && Number.isFinite(p.bpm) && p.bpm > 0)
    .sort((a, b) => a.t - b.t);
  const width = SLEEP_HR_WINDOW_MIN * MIN;
  let lowest = Infinity;
  let lowestAt = 0;
  let sum = 0;
  let j = 0;
  points.forEach((p, i) => {
    while (j < points.length && (points[j]?.t ?? Infinity) < p.t + width) { sum += points[j]?.bpm ?? 0; j++; }
    const n = j - i;
    if (n >= 3 && sum / n < lowest) { lowest = sum / n; lowestAt = p.t; }
    sum -= p.bpm;
  });
  if (lowest === Infinity) return [];
  const base = { source: night.source, start: night.end, end: night.end, quality: 'medium' as const };
  return [
    { ...base, id: `hc:sleep_hr_min:${night.id}`, metric: 'sleep_hr_min', value: Math.round(lowest * 10) / 10, unit: 'bpm' },
    { ...base, id: `hc:sleep_hr_nadir_at:${night.id}`, metric: 'sleep_hr_nadir_at', value: (lowestAt + width / 2 - night.start) / (night.end - night.start), unit: 'frac' },
  ];
}

/** Nights already reduced are served from `cache`. A failed read is not remembered; nor is a recent night with no data yet. */
export async function readNights(
  nights: HealthSample[], read: (night: HealthSample) => Promise<HeartRateRecord[]>, cache: Map<string, HealthSample[]>, now: Instant,
): Promise<HealthSample[]> {
  const out: HealthSample[] = [];
  for (const night of nights) {
    const key = `${night.id}:${night.end}`;
    let reduced = cache.get(key);
    if (!reduced) {
      try {
        reduced = nightHeartRate(night, await read(night));
      } catch {
        continue;
      }
      if (reduced.length || now - night.end > NIGHT_RETRY_MS) cache.set(key, reduced);
    }
    out.push(...reduced);
  }
  return out;
}

/** The heart-rate scan reads night by night, so the other readings are published without waiting for it. */
export async function readInSteps(
  metrics: readonly ReadMetric[], read: (metric: ReadMetric) => Promise<HealthSample[]>, publish: (samples: HealthSample[]) => void,
): Promise<void> {
  const quick = (await Promise.all(metrics.filter(m => m !== 'sleep_hr_min').map(read))).flat();
  publish(quick);
  if (metrics.includes('sleep_hr_min')) publish([...quick, ...(await read('sleep_hr_min'))]);
}

/** One run at a time. A call during a run waits for it and asks for one more, so nothing asked for is lost. */
export function singleFlight(run: () => Promise<void>): () => Promise<void> {
  let current: Promise<void> | null = null;
  let again = false;
  return () => {
    if (current) { again = true; return current; }
    current = (async () => {
      try {
        do { again = false; await run(); } while (again);
      } finally {
        current = null;
      }
    })();
    return current;
  };
}

/** What a consent record covers. Version 1 named the four original readings; later versions name everything read. */
export function consentedMetrics(consent: { version: string }): ReadMetric[] {
  return consent.version === '1' ? CONSENT_V1_METRICS : READ_METRICS;
}

/** A live consent from before the current readings: ask again rather than read beyond what it names. */
export function consentOutdated(consent: { version: string; revokedAt?: number } | null): boolean {
  return consent != null && consent.revokedAt == null && consent.version === '1';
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

/**
 * What one record type delivered, for the "What arrived" check on the Health Connect screen: how many records, from
 * which apps, the latest time, whether sleep came with stages, and how often heart rate was sampled. It keeps no
 * reading values, and the screen only shows it; nothing is saved or sent.
 */
export interface Arrival {
  count: number;
  sources: string[];
  latest: Instant | null;
  nights?: { total: number; staged: number; stages: (keyof SleepStageMinutes)[] };
  everySec?: number | null;
}

const STAGE_NAME: Record<number, keyof SleepStageMinutes> = { 4: 'light', 5: 'deep', 6: 'rem', 1: 'awake', 7: 'awake' };
const STAGE_ORDER: (keyof SleepStageMinutes)[] = ['light', 'deep', 'rem', 'awake'];

export function arrival(metric: ReadMetric, records: unknown[]): Arrival {
  const rs = records as (Meta & { time?: string; startTime?: string; endTime?: string; stages?: SleepRecord['stages']; samples?: HeartRateRecord['samples'] })[];
  const sources = [...new Set(rs.map(r => r.metadata?.dataOrigin ?? 'unknown'))].sort();
  const times = rs.map(r => ms(r.time ?? r.endTime ?? '')).filter(Number.isFinite);
  const base: Arrival = { count: rs.length, sources, latest: times.length ? Math.max(...times) : null };
  if (metric === 'sleep_duration') {
    const seen = new Set(rs.flatMap(r => (r.stages ?? []).map(s => STAGE_NAME[s.stage]).filter(n => n != null)));
    return { ...base, nights: { total: rs.length, staged: rs.filter(r => r.stages?.length).length, stages: STAGE_ORDER.filter(s => seen.has(s)) } };
  }
  if (metric === 'sleep_hr_min') {
    // Gaps only inside a record, so the time between two records (or two nights) never counts as a gap.
    const gaps = rs.flatMap(r => {
      const t = (r.samples ?? []).map(s => ms(s.time)).filter(Number.isFinite).sort((a, b) => a - b);
      return t.slice(1).map((v, i) => v - (t[i] as number)).filter(g => g > 0);
    }).sort((a, b) => a - b);
    const mid = gaps[Math.floor(gaps.length / 2)];
    const samples = rs.reduce((n, r) => n + (r.samples?.length ?? 0), 0);
    return { ...base, count: samples, everySec: mid == null ? null : Math.round(mid / 1000) };
  }
  return base;
}

const STAGE_LABEL: Record<keyof SleepStageMinutes, string> = { light: 'light', deep: 'deep', rem: 'REM', awake: 'awake' };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One line per fact, for a row on the Health Connect screen. `days` is how far back the check looked. */
export function arrivalLines(a: Arrival, days: number, tz: string): string[] {
  if (a.count === 0) return [`Nothing in the last ${plural(days, 'day')}`];
  const when = a.latest == null ? '' : ` · latest ${WEEKDAY_SHORT[toWall(a.latest, tz).weekday]} ${formatHM(a.latest, tz)}`;
  const lines = [`${plural(a.count, 'reading')} in ${plural(days, 'day')}${when}`, `From ${a.sources.join(', ')}`];
  if (a.nights) {
    lines.push(a.nights.staged === 0
      ? 'No sleep stages'
      : `${a.nights.staged} of ${plural(a.nights.total, 'night')} with stages: ${a.nights.stages.map(s => STAGE_LABEL[s]).join(', ')}`);
  }
  if (a.everySec != null) lines.push(a.everySec < 90 ? `About every ${plural(a.everySec, 'second')}` : `About every ${plural(Math.round(a.everySec / 60), 'minute')}`);
  return lines;
}
