/**
 * The app's database: expo-sqlite built with SQLCipher (app.json plugin), keyed with 32 random bytes held in
 * the Keychain / Android Keystore via expo-secure-store. The key never leaves secure storage except to open the file.
 * If the build has no SQLCipher, this refuses to open rather than write health data in the clear.
 */
import { getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import type { SqlDriver } from '@parabolic/database';

const FILE = 'parabolic.db';
const KEY_NAME = 'parabolic.db.key';

export class NotEncryptedError extends Error {
  constructor() { super('This build has no SQLCipher, so nothing is saved.'); }
}

async function databaseKey(): Promise<string> {
  const stored = await SecureStore.getItemAsync(KEY_NAME);
  if (stored) return stored;
  const key = Array.from(getRandomBytes(32), b => b.toString(16).padStart(2, '0')).join('');
  await SecureStore.setItemAsync(KEY_NAME, key, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  return key;
}

function driver(db: SQLiteDatabase): SqlDriver {
  const self: SqlDriver = {
    exec: sql => db.execAsync(sql),
    run: async (sql, params = []) => { await db.runAsync(sql, params); },
    all: <T,>(sql: string, params: (string | number | null)[] = []) => db.getAllAsync<T>(sql, params),
    // Not the exclusive variant: that opens a second connection, which would not carry the key. Writes are already
    // serialised by the persistence queue, so nothing else runs inside the transaction.
    transaction: work => db.withTransactionAsync(() => work(self)),
  };
  return self;
}

export async function openEncryptedDatabase(): Promise<SqlDriver> {
  const key = await databaseKey();
  const db = await openDatabaseAsync(FILE);
  try {
    // The key must be the first statement on the connection. It is hex from our own generator, never input.
    await db.execAsync(`PRAGMA key = "x'${key}'"`);
    const cipher = await db.getAllAsync<{ cipher_version?: string }>('PRAGMA cipher_version');
    if (!cipher[0]?.cipher_version) throw new NotEncryptedError();
    // Fails here, not later, when the key does not match the file.
    await db.getAllAsync('SELECT count(*) FROM sqlite_master');
    return driver(db);
  } catch (e) {
    await db.closeAsync().catch(() => undefined);
    throw e;
  }
}
