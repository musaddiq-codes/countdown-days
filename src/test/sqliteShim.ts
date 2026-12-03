import { DatabaseSync } from "node:sqlite";

/**
 * Test double for expo-sqlite's SQLiteDatabase built on Node's SQLite (the same engine family
 * the phone uses), so repository SQL, constraints and transactions are exercised for real.
 */
type Params = unknown[];
const norm = (args: unknown[]): Params => (args.length === 1 && Array.isArray(args[0]) ? (args[0] as Params) : args);

export interface TestDb {
  raw: DatabaseSync;
  /** Make statements that match throw, to simulate a mid-transaction failure. */
  failWhen(predicate: ((sql: string) => boolean) | null): void;
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, ...args: unknown[]): Promise<{ changes: number; lastInsertRowId: number }>;
  getAllAsync<T>(sql: string, ...args: unknown[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, ...args: unknown[]): Promise<T | null>;
  withExclusiveTransactionAsync(task: (txn: TestDb) => Promise<void>): Promise<void>;
}

export function createTestDb(): TestDb {
  const raw = new DatabaseSync(":memory:");
  let failOn: ((sql: string) => boolean) | null = null;

  const api: TestDb = {
    raw,
    failWhen(predicate: ((sql: string) => boolean) | null) { failOn = predicate; },
    async execAsync(sql: string) { raw.exec(sql); },
    async runAsync(sql: string, ...args: unknown[]) {
      if (failOn?.(sql)) throw new Error("simulated database failure");
      const r = raw.prepare(sql).run(...(norm(args) as never[]));
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    async getAllAsync<T>(sql: string, ...args: unknown[]) {
      return raw.prepare(sql).all(...(norm(args) as never[])) as T[];
    },
    async getFirstAsync<T>(sql: string, ...args: unknown[]) {
      return (raw.prepare(sql).get(...(norm(args) as never[])) ?? null) as T | null;
    },
    async withExclusiveTransactionAsync(task) {
      raw.exec("BEGIN");
      try {
        await task(api);
        raw.exec("COMMIT");
      } catch (error) {
        raw.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return api;
}
