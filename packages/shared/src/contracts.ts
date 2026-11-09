/**
 * Integration contracts. Apps depend on these interfaces, never on a concrete
 * SDK, so every integration can be mocked in tests and swapped per platform.
 *
 * Implementations:
 *   - mocks:            @parabolic/fixtures (deterministic demo data)
 *   - Health Connect:   apps/mobile/native/health (Android)      [Sprint 2]
 *   - HealthKit:        apps/mobile/native/health (iOS)          [Sprint 2]
 *   - Expo Calendar:    apps/mobile/native/calendar              [Sprint 1]
 *   - SQLCipher repos:  packages/database                        [Sprint 1]
 */
import type {
  FixedEvent, FocusSession, HealthMetric, HealthSample, Id, Instant, NightRead, Recommendation, SubjectiveReport, Task,
} from './types';

export interface TimeRange {
  start: Instant;
  end: Instant;
}

/* ---------- Health ---------- */

export type ProviderAvailability = 'available' | 'unavailable' | 'needs_install' | 'needs_update';
export type PermissionState = 'granted' | 'denied' | 'not_determined' | 'restricted';

export interface HealthPermission {
  metric: HealthMetric;
  state: PermissionState;
}

/**
 * Read-only by design. Parabolic never writes health data.
 * A metric the user did not grant must come back as an empty array, never as an error,
 * so "unknown" stays distinguishable from "poor".
 */
export interface HealthProvider {
  readonly id: string;
  availability(): Promise<ProviderAvailability>;
  permissions(metrics: HealthMetric[]): Promise<HealthPermission[]>;
  requestPermissions(metrics: HealthMetric[]): Promise<HealthPermission[]>;
  read(metric: HealthMetric, range: TimeRange): Promise<HealthSample[]>;
  /** One night's detail, read live and never stored. Optional, so other providers are unaffected. */
  readNightDetail?(night: TimeRange): Promise<NightRead>;
}

/* ---------- Calendar ---------- */

export interface CalendarInfo {
  id: Id;
  title: string;
  color?: string;
  accountName?: string;
  /** Whether the user chose to treat this calendar's events as protected time. */
  enabled: boolean;
}

/**
 * Read-only in the MVP: there is deliberately no create/update/delete method,
 * so no code path can write to an external calendar.
 */
export interface CalendarProvider {
  readonly id: string;
  permission(): Promise<PermissionState>;
  requestPermission(): Promise<PermissionState>;
  listCalendars(): Promise<CalendarInfo[]>;
  events(range: TimeRange, calendarIds: Id[]): Promise<FixedEvent[]>;
}

/* ---------- Persistence ---------- */

export interface Repository<T extends { id: Id }> {
  list(): Promise<T[]>;
  get(id: Id): Promise<T | undefined>;
  upsert(item: T): Promise<void>;
  remove(id: Id): Promise<void>;
}

export interface Repositories {
  tasks: Repository<Task>;
  sessions: Repository<FocusSession>;
  reports: Repository<SubjectiveReport>;
  recommendations: Repository<Recommendation>;
  healthSamples: {
    query(metric: HealthMetric, range: TimeRange): Promise<HealthSample[]>;
    /** Idempotent on (source, metric, start, end): re-importing never duplicates. */
    upsertMany(samples: HealthSample[]): Promise<number>;
  };
}

/* ---------- Sync (contract only; see docs/decisions/0002-sync.md) ---------- */

export interface Change<T = unknown> {
  entity: 'task' | 'session' | 'report' | 'recommendation';
  id: Id;
  /** Hybrid logical clock string; total order across devices. */
  hlc: string;
  deviceId: string;
  deleted?: boolean;
  data?: T;
}

export interface SyncAdapter {
  push(changes: Change[]): Promise<{ accepted: number }>;
  pull(sinceHlc: string | null): Promise<{ changes: Change[]; cursor: string }>;
}
