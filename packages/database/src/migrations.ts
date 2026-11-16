/**
 * Schema, one migration per entry. `PRAGMA user_version` records how many have run, so each runs once,
 * in order, inside a transaction. Never edit a shipped migration; add the next one.
 *
 * Documents are stored as JSON with the id as the key: the domain types in `@parabolic/shared` stay the
 * source of truth for field names (docs/architecture/data-model.md). Health samples also keep their
 * identity columns, so re-importing the same reading cannot duplicate it.
 */
import type { SqlDriver } from './driver';

/** The tables the first migration made. Frozen: later tables get their own migration. */
const FIRST_DOC_TABLES = ['tasks', 'sessions', 'reports', 'recommendations', 'projects', 'events'] as const;
export const DOC_TABLES = [...FIRST_DOC_TABLES, 'estimate_days', 'milestones', 'plan_proposals', 'agent_events'] as const;
export type DocTable = (typeof DOC_TABLES)[number];

export const MIGRATIONS: string[] = [
  `
  ${FIRST_DOC_TABLES.map(t => `CREATE TABLE ${t} (id TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL);`).join('\n  ')}
  CREATE TABLE health_samples (
    id TEXT PRIMARY KEY NOT NULL,
    source TEXT NOT NULL,
    metric TEXT NOT NULL,
    start INTEGER NOT NULL,
    "end" INTEGER NOT NULL,
    data TEXT NOT NULL,
    UNIQUE (source, metric, start, "end")
  );
  CREATE INDEX health_samples_metric_start ON health_samples (metric, start);
  CREATE TABLE meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
  `,
  // PAR-120: one derived estimate record per day.
  `CREATE TABLE estimate_days (id TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL);`,
  // PAR-136: goals, plan proposals and the agent audit log.
  `
  CREATE TABLE milestones (id TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL);
  CREATE TABLE plan_proposals (id TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL);
  CREATE TABLE agent_events (id TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL);
  `,
];

export async function schemaVersion(db: SqlDriver): Promise<number> {
  const rows = await db.all<{ user_version: number }>('PRAGMA user_version');
  return rows[0]?.user_version ?? 0;
}

/** Brings the schema up to date. Returns the version it ended on. */
export async function migrate(db: SqlDriver, migrations: string[] = MIGRATIONS): Promise<number> {
  const from = await schemaVersion(db);
  if (from > migrations.length) throw new Error(`Database schema ${from} is newer than this app (${migrations.length}).`);
  for (let v = from; v < migrations.length; v++) {
    await db.transaction(async tx => {
      await tx.exec(migrations[v]!);
      // PRAGMA takes no bound parameters; `v` is a loop index, not input.
      await tx.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
  return migrations.length;
}
