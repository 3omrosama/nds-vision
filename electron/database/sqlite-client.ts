import fs from 'node:fs';
import path from 'node:path';
import Database, { type Database as BetterSqliteDatabase } from 'better-sqlite3';
import type { IDatabase, SqlParam } from './types';

export interface SqliteStatementLike {
  run(...params: unknown[]): { changes: number };
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
}

export interface SqliteDriverLike {
  readonly inTransaction: boolean;
  readonly open: boolean;
  exec(sql: string): unknown;
  prepare(sql: string): SqliteStatementLike;
  pragma(sql: string, options?: { simple?: boolean }): unknown;
  close(): unknown;
}

export interface SqliteClientOptions {
  isFileBacked?: boolean;
  onRollbackError?: (rollbackErr: unknown, operation: string) => void;
}

export interface TransactionErrorWithRollback extends Error {
  rollbackErrors?: Array<{ operation: string; error: unknown }>;
}

/**
 * Native SQLite 3 persistence driver powered by better-sqlite3.
 *
 * Uses WAL journaling for file-backed databases (incremental page writes,
 * crash recovery, concurrent readers, zero full-database export per write),
 * enforces foreign keys, and supports atomic nested savepoint transactions.
 */
export class SqliteClient implements IDatabase {
  private readonly db: SqliteDriverLike;
  private readonly isFileBacked: boolean;
  private readonly onRollbackError: (rollbackErr: unknown, operation: string) => void;
  private transactionDepth = 0;

  private constructor(db: SqliteDriverLike, options: SqliteClientOptions = {}) {
    this.db = db;
    this.isFileBacked = options.isFileBacked ?? false;
    this.onRollbackError =
      options.onRollbackError ??
      ((rollbackErr, operation) => {
        console.error(
          JSON.stringify({
            timestamp: new Date().toISOString(),
            level: 'error',
            component: 'SqliteClient',
            message: `SQLite ${operation} failed during transaction error recovery`,
            meta: {
              error: rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr),
            },
          })
        );
      });

    this.db.pragma('foreign_keys = ON');
    this.db.pragma('busy_timeout = 5000');

    if (this.isFileBacked) {
      this.db.pragma('journal_mode = WAL');
      this.db.pragma('synchronous = NORMAL');
    }
  }

  static async open(filePath: string | ':memory:'): Promise<SqliteClient> {
    if (filePath === ':memory:') {
      return new SqliteClient(new Database(':memory:') as unknown as SqliteDriverLike, {
        isFileBacked: false,
      });
    }

    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const db: BetterSqliteDatabase = new Database(filePath);
    return new SqliteClient(db as unknown as SqliteDriverLike, { isFileBacked: true });
  }

  /**
   * Internal factory allowing controlled SQLite driver wrappers for failure-injection tests.
   */
  static fromDriver(driver: SqliteDriverLike, options?: SqliteClientOptions): SqliteClient {
    return new SqliteClient(driver, options);
  }

  private attachRollbackError(
    originalErr: unknown,
    rollbackErr: unknown,
    operation: string
  ): void {
    this.onRollbackError(rollbackErr, operation);
    if (originalErr && typeof originalErr === 'object') {
      const target = originalErr as TransactionErrorWithRollback;
      if (!Array.isArray(target.rollbackErrors)) {
        target.rollbackErrors = [];
      }
      target.rollbackErrors.push({ operation, error: rollbackErr });
    }
  }

  getTransactionDepth(): number {
    return this.transactionDepth;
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
    // Re-sync if an external operation closed the underlying SQLite transaction unexpectedly
    if (this.transactionDepth > 0 && !this.db.inTransaction) {
      this.transactionDepth = 0;
    }

    const depth = this.transactionDepth;

    if (depth === 0) {
      let begun = false;
      try {
        this.db.exec('BEGIN IMMEDIATE');
        begun = true;
        this.transactionDepth = 1;

        const result = fn();
        this.db.exec('COMMIT');
        return result;
      } catch (err) {
        if (begun && this.db.inTransaction) {
          try {
            this.db.exec('ROLLBACK');
          } catch (rollbackErr) {
            this.attachRollbackError(err, rollbackErr, 'ROLLBACK');
          }
        }
        throw err;
      } finally {
        this.transactionDepth = 0;
      }
    }

    // Nested transaction uses SQLite SAVEPOINT for atomic partial rollback
    const spName = `nds_sp_${depth}`;
    let savepointCreated = false;
    try {
      this.db.exec(`SAVEPOINT ${spName}`);
      savepointCreated = true;
      this.transactionDepth = depth + 1;

      const result = fn();
      this.db.exec(`RELEASE SAVEPOINT ${spName}`);
      return result;
    } catch (err) {
      if (savepointCreated && this.db.inTransaction) {
        try {
          this.db.exec(`ROLLBACK TO SAVEPOINT ${spName}`);
        } catch (rollbackErr) {
          this.attachRollbackError(err, rollbackErr, `ROLLBACK TO SAVEPOINT ${spName}`);
        }

        if (this.db.inTransaction) {
          try {
            this.db.exec(`RELEASE SAVEPOINT ${spName}`);
          } catch (releaseErr) {
            this.attachRollbackError(err, releaseErr, `RELEASE SAVEPOINT ${spName}`);
          }
        }
      }
      throw err;
    } finally {
      this.transactionDepth = this.db.inTransaction ? depth : 0;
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
    this.transactionDepth = 0;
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
