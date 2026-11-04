/**
 * Small, deterministic worlds for the scenario suite: a date and clock in a zone, a run of nights with
 * optional HRV and resting HR, a check-in, tasks and events. Pure; no machine clock or zone.
 */
import {
  DEFAULT_SETTINGS, MINUTE, METRIC_UNIT, addDays, fromWall, toWall,
  type Demand, type EngineSettings, type EventKind, type FixedEvent, type HealthMetric, type HealthSample, type Instant,
  type SubjectiveReport, type Task, type TaskStatus, type WorkKind,
} from '@parabolic/shared';

export interface NightSpec { asleep: string; onset?: string; hrv?: number | null; rhr?: number | null; source?: string }
export interface TaskSpec {
  id: string; minutes: number; demand: Demand; kind?: WorkKind; importance?: number; urgency?: number;
  due?: string; dependsOn?: string[]; status?: TaskStatus; snoozedUntil?: string; scheduledAt?: string;
}
export interface EventSpec { id: string; from: string; to: string; kind?: EventKind; title?: string }
export interface WorldSpec {
  date: string; clock: string; timeZone?: string; nights?: NightSpec[];
  checkIn?: { energy?: number; fatigue?: number; at?: string }; tasks?: TaskSpec[]; events?: EventSpec[]; adaptToHealth?: boolean;
}
export interface ScenarioWorld {
  now: Instant; settings: EngineSettings; tasks: Task[]; events: FixedEvent[]; samples: HealthSample[]; reports: SubjectiveReport[];
}

const DEFAULT_ZONE = 'Europe/Rome';

/** '7h30' → 450, '5h' → 300, '45m' → 45. */
export function duration(s: string): number {
  const m = /^(?:(\d+)h(\d{1,2})?|(\d+)m)$/.exec(s.trim());
  if (!m) throw new Error(`Malformed duration "${s}"`);
  return m[3] != null ? Number(m[3]) : Number(m[1]) * 60 + Number(m[2] ?? 0);
}

const asDuration = (min: number) => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`;

function hm(s: string): [number, number] {
  const m = /^(\d{2}):(\d{2})$/.exec(s);
  const h = Number(m?.[1]), min = Number(m?.[2]);
  if (!m || h > 23 || min > 59) throw new Error(`Malformed time "${s}"`);
  return [h, min];
}

function ymd(s: string): [number, number, number] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) throw new Error(`Malformed date "${s}"`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Instant for `clock` on the local day `dayOffset` days after `date`. */
function wallAt(date: string, dayOffset: number, clock: string, tz: string): Instant {
  const [y, mo, d] = ymd(date);
  const [h, mi] = hm(clock);
  const w = toWall(addDays(fromWall(y, mo, d, 12, 0, tz), dayOffset, tz), tz);
  return fromWall(w.year, w.month, w.day, h, mi, tz);
}

/** 'HH:MM' on the scenario date, or 'D+n HH:MM' n days later. */
function relative(s: string, date: string, tz: string): Instant {
  const m = /^(?:D\+(\d+) )?(\d{2}:\d{2})$/.exec(s);
  if (!m?.[2]) throw new Error(`Malformed time "${s}"`);
  return wallAt(date, Number(m[1] ?? 0), m[2], tz);
}

/** The instant of 'HH:MM' (or 'D+n HH:MM') in a scenario's date and zone. */
export const timeAt = (spec: WorldSpec, s: string): Instant => relative(s, spec.date, spec.timeZone ?? DEFAULT_ZONE);

/** Deterministic wobble in [-1, 1], the same shape as the demo data. */
const wobble = (i: number, salt: number) => Math.sin(i * 12.9898 + salt * 78.233) * 0.5 + Math.sin(i * 4.1414 + salt) * 0.5;

/** `n` copies of a night, oldest first; with wobble (default) each varies a little, the same way every time. */
export function nights(n: number, night: NightSpec, opts: { wobble?: boolean } = {}): NightSpec[] {
  if (opts.wobble === false) return Array.from({ length: n }, () => ({ ...night }));
  return Array.from({ length: n }, (_, i) => ({
    ...night,
    asleep: asDuration(Math.round(duration(night.asleep) + wobble(i, 1) * 20)),
    hrv: night.hrv == null ? night.hrv : night.hrv * (1 + wobble(i, 3) * 0.08),
    rhr: night.rhr == null ? night.rhr : night.rhr + wobble(i, 4) * 1.5,
  }));
}

function sample(metric: HealthMetric, value: number, start: Instant, end: Instant, source: string): HealthSample {
  return { id: `${source}:${metric}:${start}`, metric, value, unit: METRIC_UNIT[metric], source, start, end, quality: 'high' };
}

export function buildWorld(spec: WorldSpec): ScenarioWorld {
  const tz = spec.timeZone ?? DEFAULT_ZONE;
  const now = wallAt(spec.date, 0, spec.clock, tz);
  const list = spec.nights ?? [];
  const samples: HealthSample[] = [];
  list.forEach((n, i) => {
    const k = list.length - 1 - i; // nights before the last one
    const onset = n.onset ?? '23:30';
    const afterMidnight = hm(onset)[0] < 12;
    const start = wallAt(spec.date, afterMidnight ? -k : -(k + 1), onset, tz);
    const end = start + duration(n.asleep) * MINUTE;
    const source = n.source ?? 'fixture';
    samples.push(sample('sleep_duration', duration(n.asleep), start, end, source));
    if (n.hrv != null) samples.push(sample('hrv_rmssd', n.hrv, end - 10 * MINUTE, end, source));
    if (n.rhr != null) samples.push(sample('resting_hr', n.rhr, end - 10 * MINUTE, end, source));
  });

  const created = wallAt(spec.date, -3, '00:00', tz);
  const tasks: Task[] = (spec.tasks ?? []).map(t => ({
    id: t.id, title: t.id, projectId: 'scenario', importance: t.importance ?? 50, urgency: t.urgency ?? 20,
    estimateMin: t.minutes, baseEstimateMin: t.minutes, demand: t.demand, kind: t.kind ?? 'admin',
    deadline: t.due ? relative(t.due, spec.date, tz) : undefined, dependsOn: t.dependsOn ?? [], status: t.status ?? 'todo',
    steps: [], skipCount: 0, createdAt: created, updatedAt: created,
    snoozedUntil: t.snoozedUntil ? relative(t.snoozedUntil, spec.date, tz) : undefined,
    scheduledAt: t.scheduledAt ? relative(t.scheduledAt, spec.date, tz) : undefined,
  }));
  const events: FixedEvent[] = (spec.events ?? []).map(e => ({
    id: e.id, title: e.title ?? e.id, start: relative(e.from, spec.date, tz), end: relative(e.to, spec.date, tz),
    source: 'parabolic', kind: e.kind ?? 'meeting',
  }));
  const reports: SubjectiveReport[] = spec.checkIn
    ? [{ id: `checkin:${spec.date}`, recordedAt: relative(spec.checkIn.at ?? '08:30', spec.date, tz), energy: spec.checkIn.energy, fatigue: spec.checkIn.fatigue }]
    : [];
  return {
    now,
    settings: { ...DEFAULT_SETTINGS, timeZone: tz, adaptToHealth: spec.adaptToHealth ?? true },
    tasks, events, samples, reports,
  };
}
