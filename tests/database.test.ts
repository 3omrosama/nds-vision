import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SqliteClient } from '../electron/database/sqlite-client';
import { runMigrations } from '../electron/database/migrator';
import { AesGcmCipher } from '../electron/core/credential-store';
import { VmsEngine } from '../electron/core/vms-engine';
import { Logger } from '../electron/core/logger';

const silentLogger = new Logger('Test', () => {});

describe('SQLite Database & Migrations', () => {
  it('applies initial schema migration idempotently and creates all required tables', async () => {
    const db = await SqliteClient.open(':memory:');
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

  it('persists devices, groups, channels, and stream configs across disk close/reopen', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nds-vision-db-'));
    const dbFile = path.join(tmpDir, 'test.sqlite');
    const fixedKey = Buffer.alloc(32, 7);

    try {
      const db1 = await SqliteClient.open(dbFile);
      const engine1 = new VmsEngine({
        db: db1,
        cipher: new AesGcmCipher(fixedKey),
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
      const engine2 = new VmsEngine({
        db: db2,
        cipher: new AesGcmCipher(fixedKey),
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

      await engine2.shutdown();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
