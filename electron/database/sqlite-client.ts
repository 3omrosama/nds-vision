import fs from 'node:fs';
import path from 'node:path';
import Database, { type Database as BetterSqliteDatabase } from 'better-sqlite3';
import type { IDatabase, SqlParam } from './types';

/**
 * Native SQLite 3 persistence driver powered by better-sqlite3.
 *
 * Uses WAL journaling for file-backed databases (incremental page writes,
 * crash recovery, concurrent readers, zero full-database export per write),
 * enforces foreign keys, and supports atomic nested savepoint transactions.
 */
export class SqliteClient implements IDatabase {
  private readonly db: BetterSqliteDatabase;
  private readonly isFileBacked: boolean;
  private transactionDepth = 0;

  private constructor(db: BetterSqliteDatabase, isFileBacked: boolean) {
    this.db = db;
    this.isFileBacked = isFileBacked;

    this.db.pragma('foreign_keys = ON');
    this.db.pragma('busy_timeout = 5000');

    if (isFileBacked) {
      this.db.pragma('journal_mode = WAL');
      this.db.pragma('synchronous = NORMAL');
    }
  }

  static async open(filePath: string | ':memory:'): Promise<SqliteClient> {
    if (filePath === ':memory:') {
      return new SqliteClient(new Database(':memory:'), false);
    }

    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const db = new Database(filePath);
    return new SqliteClient(db, true);
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  run(sql: string, params: SqlParam[] = []): { changes: number } {
    const stmt = this.db.prepare(sql);
    const info = stmt.run(...params);
    return { changes: info.changes };
  }

  get<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): T | undefined {
    const stmt = this.db.prepare(sql);
    return stmt.get(...params) as T | undefined;
  }

  all<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): T[] {
    const stmt = this.db.prepare(sql);
    return stmt.all(...params) as T[];
  }

  transaction<T>(fn: () => T): T {
    const depth = this.transactionDepth;
    if (depth === 0) {
      this.transactionDepth = 1;
      this.db.exec('BEGIN IMMEDIATE');
      try {
        const result = fn();
        this.db.exec('COMMIT');
        return result;
      } catch (err) {
        if (this.db.inTransaction) {
          this.db.exec('ROLLBACK');
        }
        throw err;
      } finally {
        this.transactionDepth = 0;
      }
    }

    // Nested transaction uses SQLite SAVEPOINT for atomic partial rollback
    const spName = `nds_sp_${depth}`;
    this.transactionDepth = depth + 1;
    this.db.exec(`SAVEPOINT ${spName}`);
    try {
      const result = fn();
      this.db.exec(`RELEASE SAVEPOINT ${spName}`);
      return result;
    } catch (err) {
      this.db.exec(`ROLLBACK TO SAVEPOINT ${spName}`);
      this.db.exec(`RELEASE SAVEPOINT ${spName}`);
      throw err;
    } finally {
      this.transactionDepth = depth;
    }
  }

  getJournalMode(): string {
    const result = this.db.pragma('journal_mode', { simple: true });
    return String(result ?? '').toLowerCase();
  }

  isForeignKeysEnabled(): boolean {
    const result = this.db.pragma('foreign_keys', { simple: true });
    return Number(result) === 1;
  }

  flush(): void {
    if (!this.isFileBacked || !this.db.open) return;
    this.db.pragma('wal_checkpoint(PASSIVE)');
  }

  close(): void {
    if (!this.db.open) return;
    if (this.isFileBacked) {
      try {
        this.db.pragma('wal_checkpoint(TRUNCATE)');
      } catch {
        // Ignore checkpoint error if another connection holds a lock during shutdown
      }
    }
    this.db.close();
  }
}
