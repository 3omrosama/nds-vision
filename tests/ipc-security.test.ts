import { describe, expect, it } from 'vitest';
import { SqliteClient } from '../electron/database/sqlite-client';
import { AesGcmCipher } from '../electron/core/credential-store';
import { Logger } from '../electron/core/logger';
import { VmsEngine } from '../electron/core/vms-engine';
import { ALLOWED_IPC_CHANNELS, IPC_CHANNELS } from '../electron/ipc/channels';
import { createIpcHandlers } from '../electron/ipc/handlers';

const silentLogger = new Logger('IpcSecurityTest', () => {});

describe('IPC Security & Validation Layer', () => {
  it('registers only explicitly whitelisted IPC channels', async () => {
    const db = await SqliteClient.open(':memory:');
    const engine = new VmsEngine({
      db,
      cipher: new AesGcmCipher(),
      baseDataDir: '/tmp/nds-ipc',
      logger: silentLogger,
    });

    const handlers = createIpcHandlers(engine, {
      version: '0.1.0',
      platform: 'win32',
      electron: '34.0.0',
    });

    for (const channel of Object.keys(handlers)) {
      expect(ALLOWED_IPC_CHANNELS.has(channel)).toBe(true);
    }

    await engine.shutdown();
  });

  it('rejects malformed, out-of-range, and injection-style IPC payloads via Zod', async () => {
    const db = await SqliteClient.open(':memory:');
    const engine = new VmsEngine({
      db,
      cipher: new AesGcmCipher(),
      baseDataDir: '/tmp/nds-ipc',
      logger: silentLogger,
    });

    const handlers = createIpcHandlers(engine, {
      version: '0.1.0',
      platform: 'win32',
      electron: '34.0.0',
    });

    // Reject shell metacharacters in host
    const injectionRes = await handlers[IPC_CHANNELS.DEVICES_CREATE]({
      name: 'Bad Host',
      vendor: 'generic-rtsp',
      host: '127.0.0.1; calc.exe',
      httpPort: 80,
      httpsPort: 443,
      onvifPort: 80,
      rtspPort: 554,
      useHttps: false,
      username: 'admin',
    });
    expect(injectionRes.ok).toBe(false);
    expect(injectionRes.error).toContain('Validation error');

    // Reject invalid port
    const badPortRes = await handlers[IPC_CHANNELS.DEVICES_CREATE]({
      name: 'Bad Port',
      vendor: 'onvif',
      host: '192.168.1.10',
      httpPort: 99999,
      httpsPort: 443,
      onvifPort: 80,
      rtspPort: 554,
      useHttps: false,
      username: 'admin',
    });
    expect(badPortRes.ok).toBe(false);

    // Reject non-RTSP stream URL (e.g. javascript: or http:)
    const badRtspRes = await handlers[IPC_CHANNELS.DEVICES_CREATE]({
      name: 'Bad RTSP',
      vendor: 'generic-rtsp',
      host: '192.168.1.10',
      httpPort: 80,
      httpsPort: 443,
      onvifPort: 80,
      rtspPort: 554,
      useHttps: false,
      username: 'admin',
      manualRtspUrl: 'javascript:alert(1)',
    });
    expect(badRtspRes.ok).toBe(false);

    // Reject unknown extra properties (.strict())
    const extraFieldRes = await handlers[IPC_CHANNELS.SETTINGS_UPDATE]({
      maxConcurrentStreams: 8,
      arbitraryShellCmd: 'whoami',
    });
    expect(extraFieldRes.ok).toBe(false);

    // Reject malformed IDs
    const badIdRes = await handlers[IPC_CHANNELS.DEVICES_DELETE]('../../etc/passwd');
    expect(badIdRes.ok).toBe(false);

    await engine.shutdown();
  });
});
