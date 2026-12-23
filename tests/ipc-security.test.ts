import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SqliteClient } from '../electron/database/sqlite-client';
import { Logger } from '../electron/core/logger';
import { VmsEngine } from '../electron/core/vms-engine';
import { ALLOWED_IPC_CHANNELS, IPC_CHANNELS } from '../electron/ipc/channels';
import { createIpcHandlers } from '../electron/ipc/handlers';
import {
  isTrustedAppUrl,
  validateIpcSender,
  type IpcOriginPolicy,
} from '../electron/ipc/origin-validator';
import { createTestSafeStorageCipher } from './helpers/test-cipher';

const silentLogger = new Logger('IpcSecurityTest', () => {});

describe('IPC Security, Strict Origin Validation & Payload Sanitization', () => {
  it('registers only explicitly whitelisted IPC channels', async () => {
    const db = await SqliteClient.open(':memory:');
    const engine = new VmsEngine({
      db,
      cipher: createTestSafeStorageCipher(),
      baseDataDir: '/tmp/nds-ipc',
      logger: silentLogger,
    });

    const handlers = createIpcHandlers(engine, {
      version: '0.1.0',
      platform: 'win32',
      electron: '34.5.8',
    });

    for (const channel of Object.keys(handlers)) {
      expect(ALLOWED_IPC_CHANNELS.has(channel)).toBe(true);
    }

    await engine.shutdown();
  });

  it('strictly validates production file:// path and rejects arbitrary local/UNC/remote URLs', () => {
    const expectedIndex = path.resolve(process.cwd(), 'dist', 'index.html');
    const validFileUrl = pathToFileURL(expectedIndex).href;

    const prodPolicy: IpcOriginPolicy = {
      isDev: false,
      devServerUrl: 'http://127.0.0.1:5173',
      expectedIndexHtmlPath: expectedIndex,
      getMainWebContents: () => ({ id: 1 }),
    };

    // Exact packaged dist/index.html is allowed
    expect(isTrustedAppUrl(validFileUrl, prodPolicy).allowed).toBe(true);

    // Arbitrary local file:// paths MUST be rejected
    const otherLocalFile = pathToFileURL(path.resolve(process.cwd(), 'index.html')).href;
    expect(isTrustedAppUrl(otherLocalFile, prodPolicy).allowed).toBe(false);
    expect(isTrustedAppUrl('file:///C:/Windows/Temp/evil.html', prodPolicy).allowed).toBe(false);

    // Remote UNC file:// host MUST be rejected
    expect(isTrustedAppUrl('file://attacker.example/share/index.html', prodPolicy).allowed).toBe(
      false
    );

    // Remote HTTP/HTTPS, dev server, data:, javascript:, about:blank MUST be rejected in production
    expect(isTrustedAppUrl('http://127.0.0.1:5173/', prodPolicy).allowed).toBe(false);
    expect(isTrustedAppUrl('https://evil.example/', prodPolicy).allowed).toBe(false);
    expect(isTrustedAppUrl('data:text/html,<script>alert(1)</script>', prodPolicy).allowed).toBe(
      false
    );
    expect(isTrustedAppUrl('javascript:alert(1)', prodPolicy).allowed).toBe(false);
    expect(isTrustedAppUrl('about:blank', prodPolicy).allowed).toBe(false);
  });

  it('strictly validates dev origin and rejects lookalike domains, child frames, and foreign windows', () => {
    const expectedIndex = path.resolve(process.cwd(), 'dist', 'index.html');
    const mainFrame = { url: 'http://127.0.0.1:5173/', parent: null };
    const mainWebContents = { id: 42, mainFrame };

    const devPolicy: IpcOriginPolicy = {
      isDev: true,
      devServerUrl: 'http://127.0.0.1:5173',
      expectedIndexHtmlPath: expectedIndex,
      getMainWebContents: () => mainWebContents,
    };

    // Legitimate top-level main window frame passes
    expect(
      validateIpcSender({ sender: mainWebContents, senderFrame: mainFrame }, devPolicy).allowed
    ).toBe(true);

    // Lookalike/evil origins rejected
    expect(
      validateIpcSender(
        {
          sender: mainWebContents,
          senderFrame: { url: 'http://127.0.0.1:5173.attacker.com/', parent: null },
        },
        devPolicy
      ).allowed
    ).toBe(false);

    expect(
      validateIpcSender(
        {
          sender: { id: 42 },
          senderFrame: { url: 'https://127.0.0.1:5173/', parent: null },
        },
        devPolicy
      ).allowed
    ).toBe(false);

    // Child iframe (parent !== null) MUST be rejected even with trusted URL
    const childFrame = { url: 'http://127.0.0.1:5173/iframe.html', parent: mainFrame };
    const childCheck = validateIpcSender(
      { sender: mainWebContents, senderFrame: childFrame },
      devPolicy
    );
    expect(childCheck.allowed).toBe(false);
    expect(childCheck.reason).toMatch(/child frame/i);

    // Secondary/unexpected WebContents MUST be rejected
    const foreignWindowCheck = validateIpcSender(
      { sender: { id: 999, mainFrame }, senderFrame: mainFrame },
      devPolicy
    );
    expect(foreignWindowCheck.allowed).toBe(false);
    expect(foreignWindowCheck.reason).toMatch(/main application window/i);

    // Missing main window MUST be rejected
    const closedWindowPolicy: IpcOriginPolicy = {
      ...devPolicy,
      getMainWebContents: () => null,
    };
    expect(
      validateIpcSender({ sender: mainWebContents, senderFrame: mainFrame }, closedWindowPolicy)
        .allowed
    ).toBe(false);
  });

  it('rejects malformed, out-of-range, and injection-style IPC payloads via Zod', async () => {
    const db = await SqliteClient.open(':memory:');
    const engine = new VmsEngine({
      db,
      cipher: createTestSafeStorageCipher(),
      baseDataDir: '/tmp/nds-ipc',
      logger: silentLogger,
    });

    const handlers = createIpcHandlers(engine, {
      version: '0.1.0',
      platform: 'win32',
      electron: '34.5.8',
    });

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

    const extraFieldRes = await handlers[IPC_CHANNELS.SETTINGS_UPDATE]({
      maxConcurrentStreams: 8,
      arbitraryShellCmd: 'whoami',
    });
    expect(extraFieldRes.ok).toBe(false);

    const badIdRes = await handlers[IPC_CHANNELS.DEVICES_DELETE]('../../etc/passwd');
    expect(badIdRes.ok).toBe(false);

    await engine.shutdown();
  });
});
