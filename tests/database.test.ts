import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it, vi } from 'vitest';
import {
  SqliteClient,
  SqliteConnectionPoisonedError,
  type SqliteDriverLike,
  type TransactionErrorWithRollback,
} from '../electron/database/sqlite-client';
import { runMigrations } from '../electron/database/migrator';
import { VmsEngine } from '../electron/core/vms-engine';
import { Logger } from '../electron/core/logger';
import { createTestSafeStorageCipher } from './helpers/test-cipher';

const silentLogger = new Logger('Test', () => {});

function createFaultInjectingDriver(
  shouldFail: (sql: string, callCount: number) => Error | null
) {
  const realDb = new Database(':memory:');
  const executedSql: string[] = [];
  const counts = new Map<string, number>();
  let armed = false;

  const wrapper: SqliteDriverLike = {
    get inTransaction() {
      return realDb.inTransaction;
    },
    get open() {
      return realDb.open;
    },
    exec(sql: string) {
      if (armed) {
        executedSql.push(sql);
        const count = (counts.get(sql) ?? 0) + 1;
        counts.set(sql, count);
        const injected = shouldFail(sql, count);
        if (injected) {
          throw injected;
        }
      }
      return realDb.exec(sql);
    },
    prepare(sql: string) {
      return realDb.prepare(sql);
    },
    pragma(sql: string, options?: { simple?: boolean }) {
      return realDb.pragma(sql, options);
    },
    close() {
      return realDb.close();
    },
  };

  return {
    wrapper,
    realDb,
    executedSql,
    arm() {
      armed = true;
    },
  };
}

describe('Native SQLite Database, WAL Mode, Rollback & Foreign Keys', () => {
  it('applies initial schema migration idempotently, enables foreign keys, and creates all tables', async () => {
    const db = await SqliteClient.open(':memory:');
    expect(db.isForeignKeysEnabled()).toBe(true);

    const firstRun = runMigrations(db);
    expect(firstRun).toEqual([1]);

    const secondRun = runMigrations(db);
    expect(secondRun).toEqual([]);

    const tables = db
      .all<{ name: string }>(
        `SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name ASC`
      )
      .map((r) => r.name);

    expect(tables).toEqual(
      expect.arrayContaining([
        'app_settings',
        'camera_channels',
        'camera_groups',
        'device_credentials',
        'devices',
        'events',
        'favorites',
        'recordings',
        'schema_migrations',
        'stream_configs',
      ])
    );
    db.close();
  });

  it('enforces foreign key constraints strictly', async () => {
    const db = await SqliteClient.open(':memory:');
    runMigrations(db);
    const now = new Date().toISOString();

    expect(() =>
      db.run(
        `INSERT INTO camera_channels (id, device_id, channel_number, name, enabled, ptz_supported, audio_supported, status, created_at, updated_at)
         VALUES (?, ?, 1, 'Orphan Cam', 1, 0, 0, 'unknown', ?, ?)`,
        ['ch_orphan', 'dev_does_not_exist', now, now]
      )
    ).toThrow(/FOREIGN KEY/i);

    db.close();
  });

  it('supports normal nested commit and partial nested savepoint rollback', async () => {
    const db = await SqliteClient.open(':memory:');
    runMigrations(db);
    const now = new Date().toISOString();

    // Outer transaction rollback: no rows committed
    expect(() =>
      db.transaction(() => {
        db.run(
          `INSERT INTO camera_groups (id, name, location, description, created_at, updated_at)
           VALUES (?, ?, '', '', ?, ?)`,
          ['grp_1', 'Rollback Branch', now, now]
        );
        throw new Error('Simulated crash mid-transaction');
      })
    ).toThrow('Simulated crash mid-transaction');

    expect(db.getTransactionDepth()).toBe(0);
    expect(db.all(`SELECT id FROM camera_groups`)).toHaveLength(0);

    // Nested commit + nested savepoint rollback inside the same outer transaction
    db.transaction(() => {
      expect(db.getTransactionDepth()).toBe(1);
      db.run(
        `INSERT INTO camera_groups (id, name, location, description, created_at, updated_at)
         VALUES (?, ?, '', '', ?, ?)`,
        ['grp_outer', 'Outer Branch', now, now]
      );

      // Nested commit succeeds
      db.transaction(() => {
        expect(db.getTransactionDepth()).toBe(2);
        db.run(
          `INSERT INTO camera_groups (id, name, location, description, created_at, updated_at)
           VALUES (?, ?, '', '', ?, ?)`,
          ['grp_nested_ok', 'Nested OK Branch', now, now]
        );
      });
      expect(db.getTransactionDepth()).toBe(1);

      // Nested rollback reverts only inner insert
      expect(() =>
        db.transaction(() => {
          expect(db.getTransactionDepth()).toBe(2);
          db.run(
            `INSERT INTO camera_groups (id, name, location, description, created_at, updated_at)
             VALUES (?, ?, '', '', ?, ?)`,
            ['grp_inner_fail', 'Inner Branch', now, now]
          );
          throw new Error('Inner failure');
        })
      ).toThrow('Inner failure');
      expect(db.getTransactionDepth()).toBe(1);
    });

    expect(db.getTransactionDepth()).toBe(0);
    const rows = db.all<{ id: string }>(`SELECT id FROM camera_groups ORDER BY id ASC`);
    expect(rows.map((r) => r.id)).toEqual(['grp_nested_ok', 'grp_outer']);

    db.close();
  });

  it('restores transactionDepth when BEGIN IMMEDIATE fails and allows subsequent transactions', () => {
    const { wrapper, realDb, executedSql, arm } = createFaultInjectingDriver((sql, count) => {
      if (sql === 'BEGIN IMMEDIATE' && count === 1) {
        return new Error('SQLITE_BUSY: database is locked on BEGIN');
      }
      return null;
    });

    const db = SqliteClient.fromDriver(wrapper);
    runMigrations(db);
    arm();
    const now = new Date().toISOString();

    expect(() =>
      db.transaction(() => {
        db.run(
          `INSERT INTO camera_groups (id, name, location, description, created_at, updated_at)
           VALUES ('grp_never', 'Never', '', '', ?, ?)`,
          [now, now]
        );
      })
    ).toThrow('SQLITE_BUSY: database is locked on BEGIN');

    // Depth must remain 0 and no spurious ROLLBACK should have been issued
    expect(db.getTransactionDepth()).toBe(0);
    expect(realDb.inTransaction).toBe(false);
    expect(executedSql.filter((s) => s === 'ROLLBACK')).toHaveLength(0);

    // Subsequent transaction must succeed cleanly as a real outer transaction
    db.transaction(() => {
      expect(db.getTransactionDepth()).toBe(1);
      db.run(
        `INSERT INTO camera_groups (id, name, location, description, created_at, updated_at)
         VALUES ('grp_after_begin_fail', 'Recovered', '', '', ?, ?)`,
        [now, now]
      );
    });

    expect(db.getTransactionDepth()).toBe(0);
    expect(db.all<{ id: string }>(`SELECT id FROM camera_groups`).map((r) => r.id)).toEqual([
      'grp_after_begin_fail',
    ]);

    db.close();
    expect(realDb.open).toBe(false);
  });

  it('restores nested state when SAVEPOINT creation fails and supports outer rollback after nested failure', () => {
    const { wrapper, realDb, executedSql, arm } = createFaultInjectingDriver((sql, count) => {
      if (sql === 'SAVEPOINT nds_sp_1' && count === 1) {
        return new Error('Simulated SAVEPOINT creation failure');
      }
      return null;
    });

    const db = SqliteClient.fromDriver(wrapper);
    runMigrations(db);
    arm();
    const now = new Date().toISOString();

    // Case 1: Outer catches SAVEPOINT failure, state is restored to depth=1, and outer commits cleanly
    db.transaction(() => {
      db.run(
        `INSERT INTO camera_groups (id, name, location, description, created_at, updated_at)
         VALUES ('grp_survives', 'Survives', '', '', ?, ?)`,
        [now, now]
      );

      expect(() =>
        db.transaction(() => {
          db.run(
            `INSERT INTO camera_groups (id, name, location, description, created_at, updated_at)
             VALUES ('grp_unreached', 'Unreached', '', '', ?, ?)`,
            [now, now]
          );
        })
      ).toThrow('Simulated SAVEPOINT creation failure');

      expect(db.getTransactionDepth()).toBe(1);
      expect(realDb.inTransaction).toBe(true);
    });

    expect(db.getTransactionDepth()).toBe(0);
    expect(executedSql.filter((s) => s === 'ROLLBACK TO SAVEPOINT nds_sp_1')).toHaveLength(0);
    expect(db.all<{ id: string }>(`SELECT id FROM camera_groups`).map((r) => r.id)).toEqual([
      'grp_survives',
    ]);

    // Case 2: Nested transaction fails and propagates -> outer rolls back cleanly
    expect(() =>
      db.transaction(() => {
        db.run(
          `INSERT INTO camera_groups (id, name, location, description, created_at, updated_at)
           VALUES ('grp_outer_aborted', 'Outer Aborted', '', '', ?, ?)`,
          [now, now]
        );
        db.transaction(() => {
          db.run(
            `INSERT INTO camera_groups (id, name, location, description, created_at, updated_at)
             VALUES ('grp_nested_aborted', 'Nested Aborted', '', '', ?, ?)`,
            [now, now]
          );
          throw new Error('Fatal nested error');
        });
      })
    ).toThrow('Fatal nested error');

    expect(db.getTransactionDepth()).toBe(0);
    expect(realDb.inTransaction).toBe(false);
    expect(db.all<{ id: string }>(`SELECT id FROM camera_groups`).map((r) => r.id)).toEqual([
      'grp_survives',
    ]);

    db.close();
    expect(realDb.open).toBe(false);
  });

  it('restores transactionDepth on COMMIT and RELEASE SAVEPOINT failures without corrupting subsequent transactions', () => {
    const { wrapper, realDb, arm } = createFaultInjectingDriver((sql, count) => {
      if (sql === 'COMMIT' && count === 1) {
        return new Error('SQLITE_BUSY: commit failed');
      }
      if (sql === 'RELEASE SAVEPOINT nds_sp_1' && count === 1) {
        return new Error('Simulated RELEASE SAVEPOINT failure');
      }
      return null;
    });

    const db = SqliteClient.fromDriver(wrapper);
    runMigrations(db);
    arm();
    const now = new Date().toISOString();

    // 1. COMMIT failure rolls back open transaction and restores depth=0
    expect(() =>
      db.transaction(() => {
        db.run(
          `INSERT INTO camera_groups (id, name, location, description, created_at, updated_at)
           VALUES ('grp_commit_fail', 'Commit Fail', '', '', ?, ?)`,
          [now, now]
        );
      })
    ).toThrow('SQLITE_BUSY: commit failed');

    expect(db.getTransactionDepth()).toBe(0);
    expect(realDb.inTransaction).toBe(false);
    expect(db.all(`SELECT id FROM camera_groups`)).toHaveLength(0);

    // 2. RELEASE SAVEPOINT failure rolls back savepoint, restores depth=1, and allows outer to commit
    db.transaction(() => {
      db.run(
        `INSERT INTO camera_groups (id, name, location, description, created_at, updated_at)
         VALUES ('grp_outer_ok', 'Outer OK', '', '', ?, ?)`,
        [now, now]
      );

      expect(() =>
        db.transaction(() => {
          db.run(
            `INSERT INTO camera_groups (id, name, location, description, created_at, updated_at)
             VALUES ('grp_release_fail', 'Release Fail', '', '', ?, ?)`,
            [now, now]
          );
        })
      ).toThrow('Simulated RELEASE SAVEPOINT failure');

      expect(db.getTransactionDepth()).toBe(1);
    });

    expect(db.getTransactionDepth()).toBe(0);
    expect(realDb.inTransaction).toBe(false);
    expect(db.all<{ id: string }>(`SELECT id FROM camera_groups`).map((r) => r.id)).toEqual([
      'grp_outer_ok',
    ]);

    db.close();
    expect(realDb.open).toBe(false);
  });

  it('marks connection poisoned when ROLLBACK fails leaving SQLite inTransaction, blocks subsequent transactions, and surfaces unclean shutdown', () => {
    const rollbackLogSpy = vi.fn();
    let failRollback = true;
    const { wrapper, realDb, executedSql, arm } = createFaultInjectingDriver((sql) => {
      if (sql === 'ROLLBACK' && failRollback) {
        return new Error('Simulated catastrophic ROLLBACK error');
      }
      return null;
    });

    const db = SqliteClient.fromDriver(wrapper, { onRollbackError: rollbackLogSpy });
    runMigrations(db);
    arm();
    const now = new Date().toISOString();

    const originalError = new Error('Original business logic error');
    let caught: TransactionErrorWithRollback | undefined;

    try {
      db.transaction(() => {
        db.run(
          `INSERT INTO camera_groups (id, name, location, description, created_at, updated_at)
           VALUES ('grp_uncommitted', 'Uncommitted', '', '', ?, ?)`,
          [now, now]
        );
        throw originalError;
      });
    } catch (err) {
      caught = err as TransactionErrorWithRollback;
    }

    // Original error MUST be preserved (never masked by rollback error)
    expect(caught).toBe(originalError);
    expect(caught?.rollbackErrors).toHaveLength(1);
    expect(caught?.rollbackErrors?.[0].operation).toBe('ROLLBACK');
    expect((caught?.rollbackErrors?.[0].error as Error).message).toBe(
      'Simulated catastrophic ROLLBACK error'
    );
    expect(rollbackLogSpy).toHaveBeenCalledTimes(1);

    // Underlying SQLite transaction is STILL active: connection MUST be poisoned and NEVER report depth 0
    expect(realDb.inTransaction).toBe(true);
    expect(db.isInTransaction()).toBe(true);
    expect(db.isPoisoned()).toBe(true);
    expect(db.getPoisonedReason()).toMatch(/ROLLBACK failed/i);
    expect(db.getTransactionDepth()).toBeGreaterThan(0);

    // Subsequent transactions MUST be rejected with a clear connection-state error without executing callback
    const nextCallback = vi.fn();
    const beginCountBefore = executedSql.filter((s) => s === 'BEGIN IMMEDIATE').length;
    expect(() => db.transaction(nextCallback)).toThrow(SqliteConnectionPoisonedError);
    expect(nextCallback).not.toHaveBeenCalled();
    expect(executedSql.filter((s) => s === 'BEGIN IMMEDIATE')).toHaveLength(beginCountBefore);

    // Recovery attempt fails safely while ROLLBACK still errors
    expect(db.attemptRecovery()).toBe(false);
    expect(db.isPoisoned()).toBe(true);
    expect(db.isInTransaction()).toBe(true);

    // Shutdown on poisoned/active-transaction connection MUST NOT silently claim clean shutdown
    let shutdownErr: unknown;
    try {
      db.close();
    } catch (err) {
      shutdownErr = err;
    }
    expect(shutdownErr).toBeInstanceOf(SqliteConnectionPoisonedError);
    expect((shutdownErr as SqliteConnectionPoisonedError).hadActiveTransaction).toBe(true);
    expect((shutdownErr as Error).message).toMatch(/unclean sqlite shutdown/i);
    // Underlying handle is still released so resources do not leak
    expect(realDb.open).toBe(false);
  });

  it('allows explicit attemptRecovery() to restore a poisoned connection once ROLLBACK succeeds', () => {
    let failRollback = true;
    const { wrapper, realDb, arm } = createFaultInjectingDriver((sql) => {
      if (sql === 'ROLLBACK' && failRollback) {
        return new Error('Transient ROLLBACK I/O failure');
      }
      return null;
    });

    const db = SqliteClient.fromDriver(wrapper, { onRollbackError: () => {} });
    runMigrations(db);
    arm();
    const now = new Date().toISOString();

    expect(() =>
      db.transaction(() => {
        db.run(
          `INSERT INTO camera_groups (id, name, location, description, created_at, updated_at)
           VALUES ('grp_dirty', 'Dirty', '', '', ?, ?)`,
          [now, now]
        );
        throw new Error('Trigger rollback');
      })
    ).toThrow('Trigger rollback');

    expect(db.isPoisoned()).toBe(true);
    expect(db.isInTransaction()).toBe(true);

    // Once transient fault clears, explicit attemptRecovery() rolls back and restores clean state
    failRollback = false;
    expect(db.attemptRecovery()).toBe(true);
    expect(db.isPoisoned()).toBe(false);
    expect(db.isInTransaction()).toBe(false);
    expect(db.getTransactionDepth()).toBe(0);
    expect(db.all(`SELECT id FROM camera_groups`)).toHaveLength(0);

    // Normal transactions and clean shutdown now succeed
    db.transaction(() => {
      db.run(
        `INSERT INTO camera_groups (id, name, location, description, created_at, updated_at)
         VALUES ('grp_recovered', 'Recovered', '', '', ?, ?)`,
        [now, now]
      );
    });
    expect(db.all<{ id: string }>(`SELECT id FROM camera_groups`).map((r) => r.id)).toEqual([
      'grp_recovered',
    ]);
    expect(() => db.close()).not.toThrow();
    expect(realDb.open).toBe(false);
  });

  it('never allows a throwing onRollbackError logger callback to mask the original transaction error', () => {
    const loggerError = new Error('Diagnostic logger sink crashed');
    const throwingLogger = vi.fn(() => {
      throw loggerError;
    });

    const { wrapper, realDb, arm } = createFaultInjectingDriver((sql) => {
      if (sql === 'ROLLBACK') {
        return new Error('Simulated ROLLBACK failure');
      }
      return null;
    });

    const db = SqliteClient.fromDriver(wrapper, { onRollbackError: throwingLogger });
    runMigrations(db);
    arm();

    const originalError = new Error('Primary application failure');
    let caught: TransactionErrorWithRollback | undefined;

    try {
      db.transaction(() => {
        throw originalError;
      });
    } catch (err) {
      caught = err as TransactionErrorWithRollback;
    }

    // Original transaction error MUST remain the primary thrown error
    expect(caught).toBe(originalError);
    expect(throwingLogger).toHaveBeenCalledTimes(1);

    // Both rollback error AND logger error are preserved as diagnostics
    expect(caught?.rollbackErrors).toHaveLength(1);
    expect((caught?.rollbackErrors?.[0].error as Error).message).toBe(
      'Simulated ROLLBACK failure'
    );
    expect(caught?.rollbackErrors?.[0].loggerError).toBe(loggerError);
    expect(caught?.loggerErrors).toHaveLength(1);
    expect(caught?.loggerErrors?.[0].error).toBe(loggerError);

    // Connection remains honestly marked poisoned and throws on unclean shutdown even if logger keeps throwing
    expect(db.isPoisoned()).toBe(true);
    expect(() => db.close()).toThrow(SqliteConnectionPoisonedError);
    expect(realDb.open).toBe(false);
  });

  it('uses WAL journal mode on file-backed DB and persists data reliably across close/reopen', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nds-vision-db-'));
    const dbFile = path.join(tmpDir, 'test.sqlite');
    const fixedKey = Buffer.alloc(32, 7);

    try {
      const db1 = await SqliteClient.open(dbFile);
      expect(db1.getJournalMode()).toBe('wal');
      expect(db1.isForeignKeysEnabled()).toBe(true);

      const engine1 = new VmsEngine({
        db: db1,
        cipher: createTestSafeStorageCipher({ osKey: fixedKey }),
        baseDataDir: tmpDir,
        logger: silentLogger,
      });

      const grp = engine1.groups.create({
        name: 'HQ North',
        location: 'Building 1',
      });

      const dev = engine1.devices.create({
        name: 'Entry NVR',
        vendor: 'generic-rtsp',
        host: '127.0.0.1',
        httpPort: 80,
        httpsPort: 443,
        onvifPort: 80,
        rtspPort: 554,
        useHttps: false,
        username: 'operator',
        password: 'UltraSecretPassword!123',
        manualRtspUrl: 'rtsp://127.0.0.1:554/stream1',
        groupId: grp.id,
      });

      engine1.devices.upsertChannel({
        deviceId: dev.id,
        channelNumber: 1,
        name: 'Gate Cam',
        enabled: true,
        mainStreamUrl: 'rtsp://127.0.0.1:554/stream1',
        subStreamUrl: 'rtsp://127.0.0.1:554/stream2',
      });

      await engine1.shutdown();

      // Reopen from disk
      const db2 = await SqliteClient.open(dbFile);
      expect(db2.getJournalMode()).toBe('wal');

      const engine2 = new VmsEngine({
        db: db2,
        cipher: createTestSafeStorageCipher({ osKey: fixedKey }),
        baseDataDir: tmpDir,
        logger: silentLogger,
      });

      const loaded = engine2.devices.get(dev.id);
      expect(loaded).not.toBeNull();
      expect(loaded!.name).toBe('Entry NVR');
      expect(loaded!.groupId).toBe(grp.id);
      expect(loaded!.hasCredentials).toBe(true);
      expect(loaded!.channels).toHaveLength(1);
      expect(loaded!.channels[0].streams).toHaveLength(2);

      // Deleting group sets device.groupId to null without deleting device
      engine2.groups.delete(grp.id);
      expect(engine2.devices.get(dev.id)!.groupId).toBeNull();

      // Deleting device cascades to channels and stream_configs
      engine2.devices.delete(dev.id);
      expect(db2.all(`SELECT id FROM camera_channels`)).toHaveLength(0);
      expect(db2.all(`SELECT id FROM stream_configs`)).toHaveLength(0);

      await engine2.shutdown();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
