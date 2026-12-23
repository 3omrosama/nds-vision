import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SqliteClient } from '../electron/database/sqlite-client';
import {
  CredentialEncryptionMethodMismatchError,
  CredentialEncryptionUnavailableError,
  ElectronSafeStorageCipher,
  UnavailableCredentialCipher,
} from '../electron/core/credential-store';
import { Logger, redactObject, redactString, type LogEntry } from '../electron/core/logger';
import { VmsEngine } from '../electron/core/vms-engine';
import { createMockSafeStorage, createTestSafeStorageCipher } from './helpers/test-cipher';

describe('Credential Encryption, Restart Recovery & Safe Failure Handling', () => {
  it('persists OS-encrypted credentials across simulated application restarts and purges on delete', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nds-vision-cred-'));
    const dbFile = path.join(tmpDir, 'creds.sqlite');
    const osKey = Buffer.alloc(32, 0x99);
    const logs: LogEntry[] = [];
    const logger = new Logger('CredTest', (e) => logs.push(e));
    const secret = 'SuperSecretCameraPwd#99';

    try {
      // Session 1: Create device with password using OS safeStorage cipher
      const db1 = await SqliteClient.open(dbFile);
      const engine1 = new VmsEngine({
        db: db1,
        cipher: createTestSafeStorageCipher({ osKey }),
        baseDataDir: tmpDir,
        logger,
      });

      const dev = engine1.devices.create({
        name: 'Secure NVR',
        vendor: 'hikvision',
        host: '192.168.1.50',
        httpPort: 80,
        httpsPort: 443,
        onvifPort: 80,
        rtspPort: 554,
        useHttps: false,
        username: 'admin',
        password: secret,
      });

      // Returned DTO and logs must never expose plaintext password
      expect(JSON.stringify(dev)).not.toContain(secret);
      expect(JSON.stringify(logs)).not.toContain(secret);
      expect(dev.hasCredentials).toBe(true);

      const rawRows1 = db1.all<{ ref_id: string; encrypted_payload: string; encryption_method: string }>(
        `SELECT ref_id, encrypted_payload, encryption_method FROM device_credentials`
      );
      expect(rawRows1).toHaveLength(1);
      expect(rawRows1[0].encrypted_payload).not.toContain(secret);
      expect(rawRows1[0].encryption_method).toBe('electron-safe-storage');

      await engine1.shutdown();

      // Session 2 (simulated application restart): reopen DB with fresh cipher instance backed by same OS DPAPI key
      const db2 = await SqliteClient.open(dbFile);
      const engine2 = new VmsEngine({
        db: db2,
        cipher: createTestSafeStorageCipher({ osKey }),
        baseDataDir: tmpDir,
        logger,
      });

      expect(engine2.credentials.getSecret(rawRows1[0].ref_id)).toBe(secret);

      // Deleting device purges credential record
      engine2.devices.delete(dev.id);
      expect(db2.all(`SELECT ref_id FROM device_credentials`)).toHaveLength(0);

      await engine2.shutdown();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('refuses persistent credential saving when safeStorage is unavailable and leaves DB consistent (atomic rollback)', async () => {
    const db = await SqliteClient.open(':memory:');
    const logger = new Logger('UnavailableCredTest', () => {});
    const engine = new VmsEngine({
      db,
      cipher: new UnavailableCredentialCipher(),
      baseDataDir: '/tmp/nds-unavail',
      logger,
    });

    expect(engine.credentials.getStatus()).toEqual({
      osEncryptionAvailable: false,
      method: 'unavailable',
    });

    // Attempting to create a device with a password must fail cleanly and roll back the entire transaction
    expect(() =>
      engine.devices.create({
        name: 'Blocked NVR',
        vendor: 'generic-rtsp',
        host: '192.168.1.60',
        httpPort: 80,
        httpsPort: 443,
        onvifPort: 80,
        rtspPort: 554,
        useHttps: false,
        username: 'admin',
        password: 'MustNeverBeSavedWithEphemeralKey',
        manualRtspUrl: 'rtsp://192.168.1.60:554/stream1',
      })
    ).toThrow(CredentialEncryptionUnavailableError);

    // Verify ZERO partial/orphan rows in devices, camera_channels, stream_configs, or device_credentials
    expect(db.all(`SELECT id FROM devices`)).toHaveLength(0);
    expect(db.all(`SELECT ref_id FROM device_credentials`)).toHaveLength(0);
    expect(db.all(`SELECT id FROM camera_channels`)).toHaveLength(0);
    expect(db.all(`SELECT id FROM stream_configs`)).toHaveLength(0);

    // Creating a passwordless device still works without storing any credentials
    const anonDev = engine.devices.create({
      name: 'Anonymous RTSP Feed',
      vendor: 'generic-rtsp',
      host: '192.168.1.61',
      httpPort: 80,
      httpsPort: 443,
      onvifPort: 80,
      rtspPort: 554,
      useHttps: false,
      username: '',
    });
    expect(anonDev.hasCredentials).toBe(false);

    // Attempting to later add a password to that device fails atomically without mutating the device name
    expect(() =>
      engine.devices.update({
        id: anonDev.id,
        name: 'Should Roll Back',
        password: 'CannotSaveThisPassword',
      })
    ).toThrow(CredentialEncryptionUnavailableError);

    expect(engine.devices.get(anonDev.id)!.name).toBe('Anonymous RTSP Feed');
    expect(engine.devices.get(anonDev.id)!.hasCredentials).toBe(false);

    await engine.shutdown();
  });

  it('preserves existing encrypted credentials without deleting or overwriting on method mismatch or temporary unavailability', async () => {
    const db = await SqliteClient.open(':memory:');
    const mockSafe = createMockSafeStorage({ available: true });
    const engine = new VmsEngine({
      db,
      cipher: new ElectronSafeStorageCipher(mockSafe),
      baseDataDir: '/tmp/nds-legacy',
      logger: new Logger('LegacyTest', () => {}),
    });

    // Insert a pre-existing legacy credential row (e.g. from older aes-256-gcm method)
    const now = new Date().toISOString();
    db.run(
      `INSERT INTO device_credentials (ref_id, encrypted_payload, encryption_method, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
      ['cred_legacy_1', 'c29tZS1sZWdhY3ktY2lwaGVydGV4dA==', 'aes-256-gcm', now, now]
    );

    // Attempting to decrypt must throw an actionable mismatch error and preserve the row intact
    expect(() => engine.credentials.getSecret('cred_legacy_1')).toThrow(
      CredentialEncryptionMethodMismatchError
    );

    const preserved = db.get<{ encrypted_payload: string; encryption_method: string }>(
      `SELECT encrypted_payload, encryption_method FROM device_credentials WHERE ref_id = ?`,
      ['cred_legacy_1']
    );
    expect(preserved).toEqual({
      encrypted_payload: 'c29tZS1sZWdhY3ktY2lwaGVydGV4dA==',
      encryption_method: 'aes-256-gcm',
    });

    // If OS safeStorage becomes temporarily unavailable, reading throws unavailable error and preserves row
    mockSafe.setAvailable(false);
    expect(() => engine.credentials.getSecret('cred_legacy_1')).toThrow(
      CredentialEncryptionUnavailableError
    );
    expect(engine.credentials.hasSecret('cred_legacy_1')).toBe(true);

    await engine.shutdown();
  });

  it('redacts password fields and embedded credentials in RTSP/HTTP URLs', () => {
    const redactedUri = redactString('Connecting to rtsp://admin:MyP@ss123@192.168.1.5:554/stream1');
    expect(redactedUri).not.toContain('MyP@ss123');
    expect(redactedUri).toContain('***REDACTED***');

    const redactedObj = redactObject({
      host: '10.0.0.5',
      password: 'top-secret-password',
      nested: {
        authorization: 'Digest response="abc"',
        url: 'http://root:hunter2@10.0.0.5/ISAPI',
      },
    }) as Record<string, unknown>;

    expect(redactedObj.password).toBe('***REDACTED***');
    expect((redactedObj.nested as Record<string, unknown>).authorization).toBe('***REDACTED***');
    expect((redactedObj.nested as Record<string, unknown>).url).not.toContain('hunter2');
  });
});
