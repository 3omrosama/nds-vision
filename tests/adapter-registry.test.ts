import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { VendorAdapterRegistry } from '../electron/vendors/registry';
import { createBaseCapabilities, type IVendorAdapter } from '../electron/vendors/types';

describe('Vendor Adapter Registry, Extensibility & Capability Accuracy', () => {
  const servers: net.Server[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const s = servers.pop()!;
      await new Promise<void>((resolve) => s.close(() => resolve()));
    }
  });

  it('registers all core Phase 1 vendor adapters with accurate implemented-only capabilities', () => {
    const registry = VendorAdapterRegistry.createDefault();
    const metas = registry.listMetadata();
    const ids = metas.map((m) => m.id);
    expect(ids).toEqual(expect.arrayContaining(['onvif', 'hikvision', 'tenda', 'generic-rtsp']));

    // In Phase 1, ONVIF/Hikvision/Tenda adapters must NOT claim any unimplemented capability as true
    for (const vendorId of ['onvif', 'hikvision', 'tenda'] as const) {
      const caps = registry.get(vendorId).metadata.capabilities;
      expect(Object.values(caps).every((v) => v === false)).toBe(true);
    }

    // Generic RTSP only claims streamUrls (user-configured RTSP URLs)
    const rtspCaps = registry.get('generic-rtsp').metadata.capabilities;
    expect(rtspCaps.streamUrls).toBe(true);
    expect(rtspCaps.ptz).toBe(false);
    expect(rtspCaps.playback).toBe(false);
    expect(rtspCaps.discovery).toBe(false);
  });

  it('reports TCP reachability for ONVIF/Hikvision/Tenda honestly as unauthenticated (tcp_only)', async () => {
    const tcpServer = net.createServer((socket) => socket.end());
    servers.push(tcpServer);
    const port = await new Promise<number>((resolve, reject) => {
      tcpServer.once('error', reject);
      tcpServer.listen(0, '127.0.0.1', () => {
        const addr = tcpServer.address();
        if (addr && typeof addr === 'object') resolve(addr.port);
        else reject(new Error('bind failed'));
      });
    });

    const registry = VendorAdapterRegistry.createDefault();
    for (const vendorId of ['onvif', 'hikvision', 'tenda'] as const) {
      const res = await registry.get(vendorId).testConnection({
        name: `${vendorId} test`,
        vendor: vendorId,
        host: '127.0.0.1',
        httpPort: port,
        httpsPort: port,
        onvifPort: port,
        rtspPort: port,
        useHttps: false,
        username: 'admin',
        password: 'pwd',
        timeoutMs: 2000,
      });

      expect(res.reachable).toBe(true);
      expect(res.authenticated).toBe(false);
      expect(res.probeType).toBe('tcp_only');
      expect(res.message).toMatch(/NOT verified/i);
    }
  });

  it('supports adding new vendors (e.g. Dahua) without modifying core VMS code', async () => {
    const registry = VendorAdapterRegistry.createDefault();

    const dahuaAdapter: IVendorAdapter = {
      metadata: {
        id: 'dahua',
        displayName: 'Dahua Technology',
        description: 'Custom Dahua adapter registered dynamically',
        defaultHttpPort: 80,
        defaultHttpsPort: 443,
        defaultOnvifPort: 80,
        defaultRtspPort: 554,
        implementationPhase: 'Extension',
        capabilities: createBaseCapabilities({ streamUrls: true }),
      },
      async testConnection() {
        return {
          reachable: false,
          authenticated: false,
          probeType: 'failed',
          protocol: 'DAHUA/TCP',
          latencyMs: null,
          message: 'Not connected',
          checkedAt: new Date().toISOString(),
        };
      },
      async detectCapabilities() {
        return createBaseCapabilities({ streamUrls: true });
      },
      async getDeviceInfo() {
        return {
          manufacturer: 'Dahua',
          model: null,
          firmwareVersion: null,
          serialNumber: null,
          hardwareId: null,
        };
      },
      async discoverChannels() {
        return [];
      },
    };

    registry.register(dahuaAdapter);
    expect(registry.has('dahua')).toBe(true);
    expect(registry.get('dahua').metadata.displayName).toBe('Dahua Technology');
  });
});
