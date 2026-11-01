/** `SqlDriver` over Node's built-in SQLite, for tests (in memory unless given a file). The app uses expo-sqlite with SQLCipher instead. */
import { DatabaseSync } from 'node:sqlite';
import type { SqlDriver, SqlValue } from '../src/driver';

export function nodeDriver(path = ':memory:'): SqlDriver & { close(): void } {
  const db = new DatabaseSync(path);
  const driver: SqlDriver & { close(): void } = {
    async exec(sql) { db.exec(sql); },
    async run(sql, params: SqlValue[] = []) { db.prepare(sql).run(...params); },
    async all<T>(sql: string, params: SqlValue[] = []) { return db.prepare(sql).all(...params) as T[]; },
    async transaction(work) {
      db.exec('BEGIN');
      try {
        await work(driver);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    close() { db.close(); },
  };
  return driver;
}
