/**
 * The little SQL this package needs. The app adapts `expo-sqlite` (SQLCipher) to it and the tests adapt
 * Node's built-in `node:sqlite`, so nothing here depends on a platform.
 */
export type SqlValue = string | number | null;

export interface SqlDriver {
  /** One or more statements, no parameters (schema changes). */
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqlValue[]): Promise<void>;
  all<T>(sql: string, params?: SqlValue[]): Promise<T[]>;
  /** Runs `work` in one transaction: every write lands, or none does. */
  transaction(work: (tx: SqlDriver) => Promise<void>): Promise<void>;
}
