import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SqliteClient } from '../electron/database/sqlite-client';
import { runMigrations } from '../electron/database/migrator';
import { VmsEngine } from '../electron/core/vms-engine';
import { Logger } from '../electron/core/logger';
import { createTestSafeStorageCipher } from './helpers/test-cipher';

const silentLogger = new Logger('Test', () => {});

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

    // Inserting a channel referencing a non-existent device MUST fail
    expect(() =>
      db.run(
        `INSERT INTO camera_channels (id, device_id, channel_number, name, enabled, ptz_supported, audio_supported, status, created_at, updated_at)
         VALUES (?, ?, 1, 'Orphan Cam', 1, 0, 0, 'unknown', ?, ?)`,
        ['ch_orphan', 'dev_does_not_exist', now, now]
      )
    ).toThrow(/FOREIGN KEY/i);

    db.close();
  });

  it('rolls back outer transactions and nested savepoints atomically on error', async () => {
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

    expect(db.all(`SELECT id FROM camera_groups`)).toHaveLength(0);

    // Nested savepoint rollback: inner insert rolls back, outer insert commits
    db.transaction(() => {
      db.run(
        `INSERT INTO camera_groups (id, name, location, description, created_at, updated_at)
         VALUES (?, ?, '', '', ?, ?)`,
        ['grp_outer', 'Outer Branch', now, now]
      );

      expect(() =>
        db.transaction(() => {
          db.run(
            `INSERT INTO camera_groups (id, name, location, description, created_at, updated_at)
             VALUES (?, ?, '', '', ?, ?)`,
            ['grp_inner', 'Inner Branch', now, now]
          );
          throw new Error('Inner failure');
        })
      ).toThrow('Inner failure');
    });

    const rows = db.all<{ id: string }>(`SELECT id FROM camera_groups ORDER BY id ASC`);
    expect(rows.map((r) => r.id)).toEqual(['grp_outer']);

    db.close();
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
