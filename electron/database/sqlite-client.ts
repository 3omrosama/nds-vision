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

export interface RollbackErrorDetail {
  operation: string;
  error: unknown;
  loggerError?: unknown;
}

export interface TransactionErrorWithRollback extends Error {
  rollbackErrors?: RollbackErrorDetail[];
  loggerErrors?: Array<{ operation: string; error: unknown }>;
}

/**
 * Thrown when a SQLite connection cannot be guaranteed to be in a clean transaction
 * state (for example, after ROLLBACK fails while SQLite still holds an open transaction).
 */
export class SqliteConnectionPoisonedError extends Error {
  readonly causeError?: unknown;
  readonly hadActiveTransaction: boolean;

  constructor(
    message: string,
    options?: { causeError?: unknown; hadActiveTransaction?: boolean }
  ) {
    super(message);
    this.name = 'SqliteConnectionPoisonedError';
    this.causeError = options?.causeError;
    this.hadActiveTransaction = options?.hadActiveTransaction ?? false;
  }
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
  private poisonedReason: string | null = null;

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

  private safeLogRecoveryError(err: unknown, operation: string): unknown {
    try {
      this.onRollbackError(err, operation);
      return undefined;
    } catch (loggerErr) {
      return loggerErr;
    }
  }

  private attachRollbackError(
    originalErr: unknown,
    rollbackErr: unknown,
    operation: string
  ): void {
    const loggerError = this.safeLogRecoveryError(rollbackErr, operation);

    if (originalErr && typeof originalErr === 'object') {
      const target = originalErr as TransactionErrorWithRollback;
      if (!Array.isArray(target.rollbackErrors)) {
        target.rollbackErrors = [];
      }
      target.rollbackErrors.push({
        operation,
        error: rollbackErr,
        ...(loggerError !== undefined ? { loggerError } : {}),
      });

      if (loggerError !== undefined) {
        if (!Array.isArray(target.loggerErrors)) {
          target.loggerErrors = [];
        }
        target.loggerErrors.push({ operation, error: loggerError });
      }
    }
  }

  private markPoisoned(reason: string): void {
    if (!this.poisonedReason) {
      this.poisonedReason = reason;
    }
  }

  getTransactionDepth(): number {
    return this.transactionDepth;
  }

  isInTransaction(): boolean {
    return this.db.inTransaction;
  }

  isPoisoned(): boolean {
    return this.poisonedReason !== null;
  }

  getPoisonedReason(): string | null {
    return this.poisonedReason;
  }

  /**
   * Explicitly attempts safe recovery of a poisoned connection by rolling back any
   * lingering SQLite transaction. Returns true only when the driver is verified idle.
   */
  attemptRecovery(): boolean {
    if (!this.db.open) {
      return false;
    }

    if (this.db.inTransaction) {
      try {
        this.db.exec('ROLLBACK');
      } catch (err) {
        this.safeLogRecoveryError(err, 'RECOVERY_ROLLBACK');
        const msg = err instanceof Error ? err.message : String(err);
        this.markPoisoned(`Recovery ROLLBACK failed while SQLite transaction remained active: ${msg}`);
        this.transactionDepth = Math.max(1, this.transactionDepth);
        return false;
      }
    }

    if (this.db.inTransaction) {
      this.transactionDepth = Math.max(1, this.transactionDepth);
      return false;
    }

    this.poisonedReason = null;
    this.transactionDepth = 0;
    return true;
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
    if (this.poisonedReason !== null) {
      throw new SqliteConnectionPoisonedError(
        `Cannot start SQLite transaction on a poisoned connection: ${this.poisonedReason}`,
        { hadActiveTransaction: this.db.inTransaction }
      );
    }

    // Re-sync if an external operation closed the underlying SQLite transaction unexpectedly
    if (this.transactionDepth > 0 && !this.db.inTransaction) {
      this.transactionDepth = 0;
    }

    // Guard against starting a new outer transaction while SQLite is already in an active transaction
    if (this.transactionDepth === 0 && this.db.inTransaction) {
      this.markPoisoned(
        'SQLite driver reported an active transaction while SqliteClient tracked depth 0.'
      );
      this.transactionDepth = 1;
      throw new SqliteConnectionPoisonedError(this.poisonedReason!, {
        hadActiveTransaction: true,
      });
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
            if (this.db.inTransaction) {
              const reason =
                rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr);
              this.markPoisoned(
                `ROLLBACK failed and SQLite connection remains in an active transaction (${reason}).`
              );
            }
          }
        }
        throw err;
      } finally {
        if (this.db.inTransaction) {
          // Never represent an active SQLite transaction as an idle connection.
          this.markPoisoned(
            'SQLite connection remained in an active transaction after outer transaction exited.'
          );
          this.transactionDepth = Math.max(1, this.transactionDepth);
        } else {
          this.transactionDepth = 0;
        }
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
        let savepointRolledBack = false;
        try {
          this.db.exec(`ROLLBACK TO SAVEPOINT ${spName}`);
          savepointRolledBack = true;
        } catch (rollbackErr) {
          this.attachRollbackError(err, rollbackErr, `ROLLBACK TO SAVEPOINT ${spName}`);
          const reason =
            rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr);
          this.markPoisoned(
            `Nested ROLLBACK TO SAVEPOINT ${spName} failed; outer transaction state is dirty (${reason}).`
          );
        }

        if (savepointRolledBack && this.db.inTransaction) {
          try {
            this.db.exec(`RELEASE SAVEPOINT ${spName}`);
          } catch (releaseErr) {
            this.attachRollbackError(err, releaseErr, `RELEASE SAVEPOINT ${spName}`);
            const reason =
              releaseErr instanceof Error ? releaseErr.message : String(releaseErr);
            this.markPoisoned(
              `Nested cleanup RELEASE SAVEPOINT ${spName} failed (${reason}).`
            );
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
    if (!this.isFileBacked || !this.db.open || this.poisonedReason !== null) return;
    this.db.pragma('wal_checkpoint(PASSIVE)');
  }

  /**
   * Closes the SQLite connection.
   * If the connection is poisoned or still holds an active uncommitted transaction,
   * refuses to silently report a clean shutdown: logs the condition, releases the
   * handle safely without truncating WAL over an active transaction, and throws
   * SqliteConnectionPoisonedError so callers know uncommitted work may have been aborted.
   */
  close(): void {
    if (!this.db.open) {
      if (this.poisonedReason !== null) {
        throw new SqliteConnectionPoisonedError(
          `SQLite connection closed previously while poisoned: ${this.poisonedReason}`,
          { hadActiveTransaction: false }
        );
      }
      this.transactionDepth = 0;
      return;
    }

    const activeTxn = this.db.inTransaction;
    if (activeTxn || this.poisonedReason !== null) {
      const reason =
        this.poisonedReason ??
        'Shutdown requested while an active uncommitted SQLite transaction was still open.';
      this.markPoisoned(reason);

      const shutdownError = new SqliteConnectionPoisonedError(
        `Unclean SQLite shutdown: ${reason} Potentially uncommitted transaction state could not be safely committed or rolled back.`,
        { hadActiveTransaction: activeTxn }
      );
      this.safeLogRecoveryError(shutdownError, 'SHUTDOWN_WITH_POISONED_CONNECTION');

      try {
        this.db.close();
      } catch (closeErr) {
        this.attachRollbackError(shutdownError, closeErr, 'CLOSE');
      } finally {
        if (!this.db.open) {
          this.transactionDepth = 0;
        }
      }

      throw shutdownError;
    }

    this.transactionDepth = 0;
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
