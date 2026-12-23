import { describe, expect, it, vi } from 'vitest';
import { Logger } from '../electron/core/logger';
import { StreamManager } from '../electron/streaming/stream-manager';
import { SqliteClient } from '../electron/database/sqlite-client';
import { VmsEngine } from '../electron/core/vms-engine';
import { createIpcHandlers } from '../electron/ipc/handlers';
import { IPC_CHANNELS } from '../electron/ipc/channels';
import { createTestSafeStorageCipher } from './helpers/test-cipher';

const silentLogger = new Logger('StreamManagerTest', () => {});

describe('StreamManager Reliability & Lifecycle Safety', () => {
  it('prevents duplicate stream IDs from silently overwriting active handles', async () => {
    const manager = new StreamManager(silentLogger, 4);
    const stopA = vi.fn(async () => {});
    const stopB = vi.fn(async () => {});

    manager.registerSession({
      streamId: 'cam-1',
      deviceId: 'dev-1',
      channelId: 'ch-1',
      startedAt: new Date().toISOString(),
      stop: stopA,
    });

    expect(() =>
      manager.registerSession({
        streamId: 'cam-1',
        deviceId: 'dev-1',
        channelId: 'ch-1',
        startedAt: new Date().toISOString(),
        stop: stopB,
      })
    ).toThrow(/already active/i);

    expect(manager.getActiveCount()).toBe(1);
    await manager.stopSession('cam-1');
    expect(stopA).toHaveBeenCalledTimes(1);
    expect(stopB).not.toHaveBeenCalled();
  });

  it('rejects lowering concurrency limit below current active stream count (including via IPC)', async () => {
    const db = await SqliteClient.open(':memory:');
    const engine = new VmsEngine({
      db,
      cipher: createTestSafeStorageCipher(),
      baseDataDir: '/tmp/nds-stream',
      logger: silentLogger,
    });

    engine.streams.registerSession({
      streamId: 's1',
      deviceId: 'd1',
      channelId: 'c1',
      startedAt: new Date().toISOString(),
      stop: async () => {},
    });
    engine.streams.registerSession({
      streamId: 's2',
      deviceId: 'd1',
      channelId: 'c2',
      startedAt: new Date().toISOString(),
      stop: async () => {},
    });

    const handlers = createIpcHandlers(engine, {
      version: '0.1.0',
      platform: 'win32',
      electron: '34.5.8',
    });

    // Lowering to 1 while 2 streams are active must fail and leave persisted setting unchanged
    const res = await handlers[IPC_CHANNELS.SETTINGS_UPDATE]({ maxConcurrentStreams: 1 });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/cannot lower stream concurrency limit/i);
    expect(engine.streams.getMaxConcurrentStreams()).toBe(16);
    expect(engine.settings.getAll().maxConcurrentStreams).toBe(16);

    // Stopping one stream allows lowering limit to 1? Still 1 active -> lowering to 1 succeeds!
    await engine.streams.stopSession('s1');
    const okRes = await handlers[IPC_CHANNELS.SETTINGS_UPDATE]({ maxConcurrentStreams: 1 });
    expect(okRes.ok).toBe(true);
    expect(engine.streams.getMaxConcurrentStreams()).toBe(1);

    // Registering another stream now exceeds limit 1
    expect(() =>
      engine.streams.registerSession({
        streamId: 's3',
        deviceId: 'd1',
        channelId: 'c3',
        startedAt: new Date().toISOString(),
        stop: async () => {},
      })
    ).toThrow(/concurrency limit/i);

    await engine.shutdown();
  });

  it('handles repeated and concurrent stopSession/stopAll calls idempotently and survives failed stop callbacks', async () => {
    const manager = new StreamManager(silentLogger, 4);

    let resolveSlowStop!: () => void;
    const slowStop = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSlowStop = resolve;
        })
    );
    const failingStop = vi.fn(async () => {
      throw new Error('FFmpeg process already terminated with ESRCH');
    });
    const cleanStop = vi.fn(async () => {});

    manager.registerSession({
      streamId: 'slow',
      deviceId: 'd1',
      channelId: 'c1',
      startedAt: new Date().toISOString(),
      stop: slowStop,
    });
    manager.registerSession({
      streamId: 'failing',
      deviceId: 'd1',
      channelId: 'c2',
      startedAt: new Date().toISOString(),
      stop: failingStop,
    });
    manager.registerSession({
      streamId: 'clean',
      deviceId: 'd1',
      channelId: 'c3',
      startedAt: new Date().toISOString(),
      stop: cleanStop,
    });

    // Fire repeated concurrent stopSession calls for 'slow'
    const p1 = manager.stopSession('slow');
    const p2 = manager.stopSession('slow');
    const all1 = manager.stopAll({ markDisposed: true });
    const all2 = manager.stopAll();

    // New registrations must be blocked once shutdown/disposed starts
    expect(() =>
      manager.registerSession({
        streamId: 'late',
        deviceId: 'd1',
        channelId: 'c4',
        startedAt: new Date().toISOString(),
        stop: async () => {},
      })
    ).toThrow(/shutting down/i);

    resolveSlowStop();
    await Promise.all([p1, p2, all1, all2]);

    // Every callback invoked strictly once despite concurrent stopSession + stopAll
    expect(slowStop).toHaveBeenCalledTimes(1);
    expect(failingStop).toHaveBeenCalledTimes(1);
    expect(cleanStop).toHaveBeenCalledTimes(1);
    expect(manager.getActiveCount()).toBe(0);

    // Repeating stopSession on already-stopped ID is a safe no-op
    await expect(manager.stopSession('failing')).resolves.toBeUndefined();
  });
});
