import { describe, expect, it } from 'vitest';
import { SqliteClient } from '../electron/database/sqlite-client';
import { AesGcmCipher } from '../electron/core/credential-store';
import { Logger, redactObject, redactString, type LogEntry } from '../electron/core/logger';
import { VmsEngine } from '../electron/core/vms-engine';

describe('Credential Encryption & Log Redaction', () => {
  it('never stores plaintext passwords in SQLite and purges secrets on device delete', async () => {
    const db = await SqliteClient.open(':memory:');
    const logs: LogEntry[] = [];
    const logger = new Logger('CredTest', (e) => logs.push(e));
    const secret = 'SuperSecretCameraPwd#99';

    const engine = new VmsEngine({
      db,
      cipher: new AesGcmCipher(),
      baseDataDir: '/tmp/nds-test',
      logger,
    });

    const dev = engine.devices.create({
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

    // Returned DTO must never include password
    expect(JSON.stringify(dev)).not.toContain(secret);
    expect(dev.hasCredentials).toBe(true);

    // Raw SQLite row must store encrypted ciphertext only
    const credRows = db.all<{ ref_id: string; encrypted_payload: string }>(
      `SELECT ref_id, encrypted_payload FROM device_credentials`
    );
    expect(credRows).toHaveLength(1);
    expect(credRows[0].encrypted_payload).not.toContain(secret);
    expect(engine.credentials.getSecret(credRows[0].ref_id)).toBe(secret);

    // Logs must never contain the secret
    expect(JSON.stringify(logs)).not.toContain(secret);

    // Deleting the device removes the credential row
    engine.devices.delete(dev.id);
    const remaining = db.all(`SELECT ref_id FROM device_credentials`);
    expect(remaining).toHaveLength(0);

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
