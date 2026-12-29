/**
 * SQLite implementations of the `Repositories` contract, plus the few app records the contract does not cover yet
 * (projects, the person's own time blocks, and settings as key-value). See `migrations.ts` for the schema.
 */
import type {
  AgentEvent, EstimateDay, FixedEvent, FocusSession, HealthMetric, HealthSample, Id, Milestone, PlanProposal, Project, Recommendation, Repositories, Repository, SubjectiveReport, Task, TimeRange,
} from '@parabolic/shared';
import type { SqlDriver } from './driver';
import type { DocTable } from './migrations';

export interface KeyValue {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  /** Every value that reads. A row that is not JSON is skipped, and stays in the table. */
  all(): Promise<Record<string, unknown>>;
}

export interface DocRepository<T extends { id: Id }> extends Repository<T> {
  /** Every record that reads, and how many rows do not. Those are left in the table. */
  listReadable(): Promise<{ items: T[]; unreadable: number }>;
}

export interface LocalRepositories extends Repositories {
  tasks: DocRepository<Task>;
  sessions: DocRepository<FocusSession>;
  reports: DocRepository<SubjectiveReport>;
  recommendations: DocRepository<Recommendation>;
  projects: DocRepository<Project>;
  /** What the app estimated each day (PAR-120). Derived numbers only. */
  estimateDays: DocRepository<EstimateDay>;
  /** Time blocks made in Parabolic (source 'parabolic'). Calendar events are read live and never stored here. */
  events: DocRepository<FixedEvent>;
  /** Goals (PAR-136). */
  milestones: DocRepository<Milestone>;
  planProposals: DocRepository<PlanProposal>;
  /** The agent audit log: ids, counts and field names, never goal text. */
  agentEvents: DocRepository<AgentEvent>;
  meta: KeyValue;
}

function parse(text: string): unknown {
  try { return JSON.parse(text) as unknown; } catch { return undefined; }
}

const hasId = (v: unknown): boolean => typeof v === 'object' && v !== null && typeof (v as { id?: unknown }).id === 'string';

export function docRepository<T extends { id: Id }>(db: SqlDriver, table: DocTable): DocRepository<T> {
  return {
    async list() {
      const rows = await db.all<{ data: string }>(`SELECT data FROM ${table} ORDER BY rowid`);
      return rows.map(r => JSON.parse(r.data) as T);
    },
    async listReadable() {
      const rows = await db.all<{ data: string }>(`SELECT data FROM ${table} ORDER BY rowid`);
      const items = rows.map(r => parse(r.data)).filter(hasId) as T[];
      return { items, unreadable: rows.length - items.length };
    },
    async get(id) {
      const rows = await db.all<{ data: string }>(`SELECT data FROM ${table} WHERE id = ?`, [id]);
      return rows[0] ? (JSON.parse(rows[0].data) as T) : undefined;
    },
    async upsert(item) {
      await db.run(`INSERT INTO ${table} (id, data) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data`, [item.id, JSON.stringify(item)]);
    },
    async remove(id) {
      await db.run(`DELETE FROM ${table} WHERE id = ?`, [id]);
    },
  };
}

function healthSamples(db: SqlDriver): LocalRepositories['healthSamples'] {
  return {
    async query(metric: HealthMetric, range: TimeRange) {
      const rows = await db.all<{ data: string }>(
        'SELECT data FROM health_samples WHERE metric = ? AND start < ? AND "end" > ? ORDER BY start',
        [metric, range.end, range.start],
      );
      return rows.map(r => JSON.parse(r.data) as HealthSample);
    },
    async upsertMany(samples) {
      let added = 0;
      await db.transaction(async tx => {
        for (const s of samples) {
          const same = await tx.all<{ id: string }>(
            'SELECT id FROM health_samples WHERE source = ? AND metric = ? AND start = ? AND "end" = ?',
            [s.source, s.metric, s.start, s.end],
          );
          // The reading's identity is (source, metric, start, end); a re-import keeps the stored id.
          const stored = { ...s, id: same[0]?.id ?? s.id };
          if (!same.length) added++;
          await tx.run(
            `INSERT INTO health_samples (id, source, metric, start, "end", data) VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT (source, metric, start, "end") DO UPDATE SET data = excluded.data`,
            [stored.id, s.source, s.metric, s.start, s.end, JSON.stringify(stored)],
          );
        }
      });
      return added;
    },
  };
}

function keyValue(db: SqlDriver): KeyValue {
  return {
    async get<T>(key: string) {
      const rows = await db.all<{ value: string }>('SELECT value FROM meta WHERE key = ?', [key]);
      return rows[0] ? (JSON.parse(rows[0].value) as T) : undefined;
    },
    async set(key, value) {
      await db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [key, JSON.stringify(value)]);
    },
    async all() {
      const rows = await db.all<{ key: string; value: string }>('SELECT key, value FROM meta');
      return Object.fromEntries(rows.map(r => [r.key, parse(r.value)] as const).filter(([, v]) => v !== undefined));
    },
  };
}

export function createRepositories(db: SqlDriver): LocalRepositories {
  return {
    tasks: docRepository<Task>(db, 'tasks'),
    sessions: docRepository<FocusSession>(db, 'sessions'),
    reports: docRepository<SubjectiveReport>(db, 'reports'),
    recommendations: docRepository<Recommendation>(db, 'recommendations'),
    projects: docRepository<Project>(db, 'projects'),
    events: docRepository<FixedEvent>(db, 'events'),
    estimateDays: docRepository<EstimateDay>(db, 'estimate_days'),
    milestones: docRepository<Milestone>(db, 'milestones'),
    planProposals: docRepository<PlanProposal>(db, 'plan_proposals'),
    agentEvents: docRepository<AgentEvent>(db, 'agent_events'),
    healthSamples: healthSamples(db),
    meta: keyValue(db),
  };
}
