/**
 * From two states to the writes between them, and those writes as one transaction. Pure apart from `applyChanges`,
 * which only talks to the driver it is given.
 */
import type { Id } from '@parabolic/shared';
import type { SqlDriver } from './driver';
import { DOC_TABLES, type DocTable } from './migrations';
import { createRepositories, docRepository } from './repositories';

export interface CollectionChange<T> { upserts: T[]; removes: Id[] }

export type Changes = {
  docs: Partial<Record<DocTable, CollectionChange<{ id: Id }>>>;
  meta: Record<string, unknown>;
};

/**
 * What changed between two lists of records with ids. A record counts as changed when it is a different object:
 * the store never mutates in place, so an untouched record keeps its identity and is not written again.
 */
export function diffById<T extends { id: Id }>(prev: readonly T[], next: readonly T[]): CollectionChange<T> {
  if (prev === next) return { upserts: [], removes: [] };
  const before = new Map(prev.map(x => [x.id, x]));
  const after = new Set(next.map(x => x.id));
  return {
    upserts: next.filter(x => before.get(x.id) !== x),
    removes: prev.filter(x => !after.has(x.id)).map(x => x.id),
  };
}

export function isEmpty(c: Changes): boolean {
  return Object.keys(c.meta).length === 0 && Object.values(c.docs).every(d => !d || (!d.upserts.length && !d.removes.length));
}

/**
 * A row that could not be read is not the app's to lose: before a write goes over it (an imported record with the
 * same id, a setting saved again), its text is copied into `meta`. Delete everything removes the copies too.
 */
async function keepUnreadable(tx: SqlDriver, table: DocTable | 'meta', idColumn: string, column: string, id: string): Promise<void> {
  // A record that parses but has no id of its own is not readable either (see `listReadable`).
  const unreadable = table === 'meta' ? `NOT json_valid(${column})` : `CASE WHEN json_valid(${column}) THEN coalesce(json_type(${column}, '$.id'), '') <> 'text' ELSE 1 END`;
  await tx.run(
    `INSERT OR IGNORE INTO meta (key, value) SELECT ?, json_quote(CAST(${column} AS TEXT)) FROM ${table} WHERE ${idColumn} = ? AND ${unreadable}`,
    [`unreadable:${table}:${id}`, id],
  );
}

/** Writes every change in one transaction: all of it lands, or none of it does. */
export async function applyChanges(db: SqlDriver, c: Changes): Promise<void> {
  if (isEmpty(c)) return;
  await db.transaction(async tx => {
    const repos = createRepositories(tx);
    for (const table of DOC_TABLES) {
      const d = c.docs[table];
      if (!d) continue;
      const repo = docRepository<{ id: Id }>(tx, table);
      for (const id of d.removes) await repo.remove(id);
      for (const item of d.upserts) {
        await keepUnreadable(tx, table, 'id', 'data', item.id);
        await repo.upsert(item);
      }
    }
    for (const [key, value] of Object.entries(c.meta)) {
      await keepUnreadable(tx, 'meta', 'key', 'value', key);
      await repos.meta.set(key, value);
    }
  });
}

/** Empties every table and keeps the schema. */
export async function clearAll(db: SqlDriver): Promise<void> {
  await db.transaction(async tx => {
    for (const t of [...DOC_TABLES, 'health_samples', 'meta']) await tx.run(`DELETE FROM ${t}`);
  });
}
