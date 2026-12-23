import { afterEach, describe, expect, it } from 'vitest';
import { SqliteClient } from '../electron/database/sqlite-client';
import { Logger } from '../electron/core/logger';
import { VmsEngine } from '../electron/core/vms-engine';
import { MockRtspServer } from './mocks/mock-rtsp-server';
import { createTestSafeStorageCipher } from './helpers/test-cipher';

const silentLogger = new Logger('ConnTest', () => {});

describe('Device Connectivity & Real RTSP Probes', () => {
  const servers: MockRtspServer[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      await servers.pop()!.stop();
    }
  });

  it('never reports an unreachable endpoint as connected', async () => {
    const db = await SqliteClient.open(':memory:');
    const engine = new VmsEngine({
      db,
      cipher: createTestSafeStorageCipher(),
      baseDataDir: '/tmp/nds-conn',
      logger: silentLogger,
    });

    // Bind and immediately close a port so we know it is closed locally
    const tempSrv = new MockRtspServer();
    const closedPort = await tempSrv.start();
    await tempSrv.stop();

    const dev = engine.devices.create({
      name: 'Unreachable Camera',
      vendor: 'generic-rtsp',
      host: '127.0.0.1',
      httpPort: 80,
      httpsPort: 443,
      onvifPort: 80,
      rtspPort: closedPort,
      useHttps: false,
      username: 'admin',
      manualRtspUrl: `rtsp://127.0.0.1:${closedPort}/stream1`,
    });

    const probe = await engine.devices.testConnection(dev.id, 2000);
    expect(probe.reachable).toBe(false);
    expect(probe.authenticated).toBe(false);
    expect(probe.probeType).toBe('failed');

    const updated = engine.devices.get(dev.id)!;
    expect(updated.status).toBe('offline');
    expect(updated.lastError).toBeTruthy();

    await engine.shutdown();
  });

  it('verifies real RTSP OPTIONS Digest 401 -> authenticated 200 OK recovery', async () => {
    const mockNvr = new MockRtspServer({
      requireDigestAuth: {
        username: 'admin',
        password: 'CorrectNvrPassword!',
        qop: 'auth',
      },
      serverHeader: 'MockHik-RTSP/2.0',
    });
    servers.push(mockNvr);
    const port = await mockNvr.start();

    const db = await SqliteClient.open(':memory:');
    const engine = new VmsEngine({
      db,
      cipher: createTestSafeStorageCipher(),
      baseDataDir: '/tmp/nds-conn',
      logger: silentLogger,
    });

    const dev = engine.devices.create({
      name: 'Auth Protected RTSP NVR',
      vendor: 'generic-rtsp',
      host: '127.0.0.1',
      httpPort: 80,
      httpsPort: 443,
      onvifPort: 80,
      rtspPort: port,
      useHttps: false,
      username: 'admin',
      password: 'WrongPassword',
      manualRtspUrl: `rtsp://127.0.0.1:${port}/live/ch1`,
    });

    // 1. Wrong password -> 401 -> offline
    const failProbe = await engine.devices.testConnection(dev.id, 3000);
    expect(failProbe.reachable).toBe(false);
    expect(failProbe.authenticated).toBe(false);
    expect(failProbe.statusCode).toBe(401);
    expect(failProbe.requiresAuth).toBe(true);
    expect(engine.devices.get(dev.id)!.status).toBe('offline');

    // 2. Fix password -> Digest auth succeeds -> 200 OK -> online
    engine.devices.update({
      id: dev.id,
      password: 'CorrectNvrPassword!',
    });

    const okProbe = await engine.devices.testConnection(dev.id, 3000);
    expect(okProbe.reachable).toBe(true);
    expect(okProbe.authenticated).toBe(true);
    expect(okProbe.probeType).toBe('rtsp_authenticated');
    expect(okProbe.statusCode).toBe(200);
    expect(okProbe.serverHeader).toBe('MockHik-RTSP/2.0');

    const refreshed = engine.devices.get(dev.id)!;
    expect(refreshed.status).toBe('online');
    expect(refreshed.deviceInfo.manufacturer).toBe('MockHik-RTSP/2.0');

    // Verify recovery event was persisted
    const events = engine.events.list(20);
    expect(events.some((e) => e.title.includes('Device recovered'))).toBe(true);

    await engine.shutdown();
  });
});
