import { describe, expect, it } from 'vitest';
import { VendorAdapterRegistry } from '../electron/vendors/registry';
import { createBaseCapabilities, type IVendorAdapter } from '../electron/vendors/types';

describe('Vendor Adapter Registry & Extensibility', () => {
  it('registers all core Phase 1 vendor adapters independently', () => {
    const registry = VendorAdapterRegistry.createDefault();
    const ids = registry.listMetadata().map((m) => m.id);
    expect(ids).toEqual(expect.arrayContaining(['onvif', 'hikvision', 'tenda', 'generic-rtsp']));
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
